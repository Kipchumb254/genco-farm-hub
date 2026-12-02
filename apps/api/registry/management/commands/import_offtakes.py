import csv
import json
import re
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from itertools import batched
from pathlib import Path
from tempfile import mkdtemp
from zoneinfo import ZoneInfo

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from core.caching.services import bump
from realtime.events import programme_event
from registry.management.commands.import_firebase import event_date
from registry.models import (
    Farmer,
    FarmerIdHistory,
    ImportedFarmer,
    Offtake,
    Programme,
    Registration,
)
from registry.sync.resolvers import phone_number, reserve_farmer_ids, serialize_identity


BATCH_SIZE = 500
PROGRAMMES = {"KPMD", "KPMD 2", "RANGE"}
NAIROBI = ZoneInfo("Africa/Nairobi")
EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
MAPPED_FIELDS = {
    "county",
    "location",
    "programme",
    "Programme",
    "name",
    "gender",
    "phone",
    "idNumber",
    "date",
    "goats",
    "createdAt",
}
REPORT_FIELDS = ("firebase_key", "programme", "county", "location", "name")


def clean(value):
    return "" if value is None else str(value).strip()


def name_key(value):
    return " ".join(clean(value).split()).casefold()


def source_id(value):
    raw = clean(value)
    if re.fullmatch(r"[0-9]{1,20}", raw):
        return raw, ""
    if raw.upper().startswith("GEN-"):
        if len(raw) > 20:
            raise ValueError("invalid_id")
        return None, raw.upper()
    if raw.upper() not in ("", "N/A"):
        raise ValueError("invalid_id")
    return None, ""


def source_phone(value):
    raw = clean(value)
    if re.fullmatch(r"[+-]?\d+(?:\.\d+)?e[+-]?\d+", raw, re.IGNORECASE):
        return "", "scientific_phone"
    if re.fullmatch(r"[17][0-9]{8}", raw):
        raw = "0" + raw
    normalized = phone_number(raw) if re.fullmatch(r"\+?[0-9 ()-]+", raw) else ""
    return normalized, "invalid_phone" if raw and not normalized else ""


def timestamp(value):
    if not re.fullmatch(r"-?[0-9]+", clean(value)):
        return None
    try:
        return EPOCH + timedelta(milliseconds=int(value))
    except (ValueError, OverflowError):
        return None


def source_date(value, created):
    if clean(value).upper() == "N/A" and created is not None:
        return created.astimezone(NAIROBI).date(), True
    try:
        return event_date(value), False
    except ValueError as exc:
        raise ValueError("invalid_date") from exc


def number(value):
    try:
        result = Decimal(clean(value))
    except InvalidOperation as exc:
        raise ValueError("invalid_goat_number") from exc
    if not result.is_finite() or not -Decimal("1e100") <= result <= Decimal("1e100"):
        raise ValueError("invalid_goat_number")
    return result


def source_goats(value):
    if not isinstance(value, list) or any(not isinstance(goat, dict) for goat in value):
        raise ValueError("invalid_goats")
    normalized = []
    total = Decimal(0)
    for goat in value:
        record = {
            key: value
            for key, value in goat.items()
            if value is not None and (not isinstance(value, str) or value.strip())
        }
        for field in ("live", "carcass", "price", "previewPrice"):
            if field == "previewPrice" and field not in record:
                continue
            numeric = number(record.get(field))
            record[field] = (
                int(numeric)
                if numeric == numeric.to_integral_value()
                else float(numeric)
            )
            if field == "price":
                total += numeric
        normalized.append(record)
    return normalized, total


def signature(goats):
    return tuple(sorted(json.dumps(goat, sort_keys=True) for goat in goats))


class ImportReport:
    def __init__(self):
        self.imported = []
        self.skipped = []
        self.review = []
        self.generated = []
        self.totals = Counter()
        self.skip_counts = Counter()
        self.review_counts = Counter()

    def skip(self, row, reason, *, review=False):
        self.skipped.append({**row, "reason": reason})
        self.skip_counts[reason] += 1
        if review:
            self.flag(row, reason)

    def flag(self, row, reason):
        self.review.append({**row, "reason": reason})
        self.review_counts[reason] += 1

    def output(self, directory, *, dry_run, read, selected, missing_programmes):
        directory.mkdir(parents=True, exist_ok=True)
        for filename, rows, fields in (
            (
                "imported.csv",
                self.imported,
                (*REPORT_FIELDS, "date", "farmer_id", "goats"),
            ),
            ("skipped.csv", self.skipped, (*REPORT_FIELDS, "reason")),
            ("needs_review.csv", self.review, (*REPORT_FIELDS, "reason")),
            (
                "generated_ids.csv",
                self.generated,
                ("firebase_key", "original_id_number", "farmer_id", "name", "phone"),
            ),
        ):
            with (directory / filename).open(
                "w", newline="", encoding="utf-8-sig"
            ) as target:
                writer = csv.DictWriter(target, fieldnames=fields)
                writer.writeheader()
                writer.writerows(rows)
        lines = [
            "Dry run rolled back." if dry_run else "Import committed.",
            f"Records read: {read}; selected: {selected}; imported: {len(self.imported)}; skipped: {len(self.skipped)}",
            f"Farmers created: {self.totals['farmers_created']}; matched: {self.totals['farmers_matched']}; "
            f"IDs generated: {len(self.generated)}; goats imported: {self.totals['goats']}",
            f"Missing programmes: {', '.join(missing_programmes) or 'none'}",
            "Programme skips: "
            + (
                ", ".join(
                    f"{key}={value}"
                    for key, value in sorted(self.totals.items())
                    if ":" in key
                )
                or "none"
            ),
            "Skipped by reason: "
            + (
                ", ".join(
                    f"{key}={value}" for key, value in sorted(self.skip_counts.items())
                )
                or "none"
            ),
            f"Needs review: {len(self.review)} flags across {len({row['firebase_key'] for row in self.review})} records",
            "Review by reason: "
            + (
                ", ".join(
                    f"{key}={value}"
                    for key, value in sorted(self.review_counts.items())
                )
                or "none"
            ),
            f"Reports: {directory.resolve()}",
        ]
        summary = "\n".join(lines)
        (directory / "report.txt").write_text(summary + "\n", encoding="utf-8")
        return summary


class Farmers:
    def __init__(self):
        self.national = {}
        self.saved = {}
        self.names = defaultdict(list)
        self.phones = defaultdict(list)
        self.aliases = defaultdict(list)
        self.new = []
        for farmer in Farmer.objects.order_by("pk"):
            self.index(farmer)
        for old_id, farmer_id in FarmerIdHistory.objects.filter(
            old_id__istartswith="GEN-"
        ).values_list("old_id", "farmer_id"):
            if farmer := self.saved.get(farmer_id):
                self.add_alias(old_id.upper(), farmer)

    def index(self, farmer):
        name = name_key(farmer.name)
        if farmer.national_id:
            self.national[farmer.national_id] = farmer
        if farmer.pk:
            self.saved[farmer.pk] = farmer
        self.names[name].append(farmer)
        if phone := source_phone(farmer.phone)[0]:
            self.phones[name, phone].append(farmer)
        if farmer.national_id.upper().startswith("GEN-"):
            self.add_alias(farmer.national_id.upper(), farmer)

    def add_alias(self, old_id, farmer):
        matches = self.aliases[old_id, name_key(farmer.name)]
        if not any(candidate is farmer for candidate in matches):
            matches.append(farmer)

    def match(self, national, old_id, fields, row, report):
        name = name_key(fields["name"])
        if national:
            farmer = self.national.get(national)
            if farmer is None:
                serialize_identity(national)
                farmer, created = Farmer.objects.get_or_create(
                    national_id=national, defaults=fields
                )
                self.index(farmer)
                return farmer, created
            return farmer, False
        aliases = self.aliases[old_id, name] if old_id else []
        phones = self.phones[name, fields["phone"]] if fields["phone"] else []
        if len(aliases) == 1:
            if phones and not any(candidate is aliases[0] for candidate in phones):
                report.flag(row, "conflicting_identity_evidence")
            return aliases[0], False
        if len(aliases) > 1 or len(phones) > 1:
            report.flag(row, "ambiguous_identity")
            return None, False
        if len(phones) == 1:
            return phones[0], False
        if self.names[name]:
            report.flag(row, "possible_same_name_duplicate")
        farmer = Farmer(id_is_generated=True, **fields)
        self.index(farmer)
        self.new.append((farmer, row))
        return farmer, True

    def fill(self, farmer, fields):
        changed = [
            field
            for field in ("gender", "phone")
            if not getattr(farmer, field) and fields[field]
        ]
        if changed and farmer.pk:
            farmer.refresh_from_db(
                fields=["gender", "phone"],
                from_queryset=Farmer.objects.select_for_update(),
            )
            changed = [field for field in changed if not getattr(farmer, field)]
        for field in changed:
            setattr(farmer, field, fields[field])
        if "phone" in changed:
            self.phones[name_key(farmer.name), farmer.phone].append(farmer)
        if changed and farmer.pk:
            farmer.save(update_fields=[*changed, "updated_at"])


class Command(BaseCommand):
    help = "Import Firebase purchases into Offtake with a rollback-capable preview."

    def add_arguments(self, parser):
        parser.add_argument("--file", required=True, type=Path)
        parser.add_argument("--dry-run", action="store_true")
        parser.add_argument("--limit", type=int)
        parser.add_argument("--report-dir", type=Path)

    def handle(self, *args, **options):
        try:
            with Path(options["file"]).open(encoding="utf-8-sig") as source:
                data = json.load(source)
        except (OSError, ValueError) as exc:
            raise CommandError("Could not read the Firebase JSON file.") from exc
        if not isinstance(data, dict):
            raise CommandError("Expected a Firebase collection keyed by push ID.")
        if isinstance(data.get("offtakes"), dict):
            data = data["offtakes"]
        if options["limit"] is not None and options["limit"] < 0:
            raise CommandError("--limit must be non-negative.")
        entries = sorted(
            (
                (
                    key,
                    row,
                    timestamp(row.get("createdAt")) if isinstance(row, dict) else None,
                )
                for key, row in data.items()
            ),
            key=lambda item: (item[2] is None, item[2] or EPOCH, item[0]),
        )[: options["limit"]]
        directory = (
            Path(options["report_dir"])
            if options["report_dir"]
            else Path(mkdtemp(prefix="genco-offtake-report-"))
        )
        try:
            directory.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise CommandError("Could not create the report directory.") from exc
        programmes = defaultdict(list)
        for programme in Programme.objects.all():
            programmes[programme.name.strip().upper()].append(programme.pk)
        missing = sorted(PROGRAMMES - programmes.keys())
        report = ImportReport()
        if options["dry_run"]:
            with transaction.atomic():
                for batch in batched(entries, BATCH_SIZE):
                    self.import_batch(batch, programmes, report)
                transaction.set_rollback(True)
        else:
            for batch in batched(entries, BATCH_SIZE):
                self.import_batch(batch, programmes, report)
        self.stdout.write(
            report.output(
                directory,
                dry_run=options["dry_run"],
                read=len(data),
                selected=len(entries),
                missing_programmes=missing,
            )
        )

    @transaction.atomic
    def import_batch(self, batch, programmes, report):
        serialize_identity("firebase-offtake-import")
        existing = set(
            Offtake.objects.filter(
                firebase_key__in=[key for key, _, _ in batch]
            ).values_list("firebase_key", flat=True)
        )
        farmers = Farmers()
        staged = []
        signatures = {}
        aliases = {}
        for key, raw, created in batch:
            row = raw if isinstance(raw, dict) else {}
            programme = clean(row.get("programme")) or clean(row.get("Programme"))
            context = {
                "firebase_key": key,
                "programme": programme,
                "county": clean(row.get("county")),
                "location": clean(row.get("location")),
                "name": " ".join(clean(row.get("name")).split()),
            }
            if key in existing:
                report.skip(context, "firebase_key_exists")
                continue
            if not isinstance(raw, dict) or not key or len(key) > 255:
                report.skip(context, "invalid_record", review=True)
                continue
            code = programme.upper()
            ids = programmes.get(code, ())
            programme_issue = ""
            if code not in PROGRAMMES or len(ids) != 1:
                programme_issue = (
                    "invalid_programme"
                    if code not in PROGRAMMES
                    else ("programme_missing" if not ids else "ambiguous_programme")
                )
                report.flag(context, programme_issue)
                report.totals[f"{programme_issue}:{code or '(blank)'}"] += 1
            if any(
                re.search(r"\b(?:test|testing)\b", context[field], re.IGNORECASE)
                for field in ("name", "location")
            ):
                report.skip(context, "test_record")
                continue
            phone, phone_issue = source_phone(row.get("phone"))
            if phone_issue:
                report.flag(context, phone_issue)
            if (
                not context["name"]
                or len(context["name"]) > 200
                or len(context["county"]) > 120
                or len(context["location"]) > 150
            ):
                report.flag(context, "invalid_name_or_location")
                report.skip(context, programme_issue or "invalid_name_or_location")
                continue
            try:
                date, used_fallback = source_date(row.get("date"), created)
                national, legacy = source_id(row.get("idNumber"))
                goats, price = source_goats(row.get("goats"))
            except ValueError as exc:
                report.flag(context, str(exc))
                report.skip(context, programme_issue or str(exc))
                continue
            if national and not 6 <= len(national) <= 9:
                report.flag(context, "suspicious_id_length")
            if used_fallback:
                report.flag(context, "date_from_created_at")
            if created is None:
                report.flag(context, "invalid_created_at")
            try:
                count_matches = number(row.get("totalGoats")) == len(goats)
            except ValueError:
                count_matches = False
            if not count_matches:
                report.flag(context, "goat_count_mismatch")
            try:
                price_matches = abs(number(row.get("totalPrice")) - price) <= 1
            except ValueError:
                price_matches = False
            if not price_matches:
                report.flag(context, "total_price_mismatch")
            if programme_issue:
                report.skip(context, programme_issue)
                continue
            fields = {
                "name": context["name"],
                "phone": phone,
                "gender": {"male": "Male", "female": "Female"}.get(
                    clean(row.get("gender")).casefold(), ""
                ),
            }
            farmer, created_farmer = farmers.match(
                national, legacy, fields, context, report
            )
            if farmer is None:
                report.skip(context, "ambiguous_identity")
                continue
            identity = ids[0], farmer.pk or id(farmer), date
            if identity not in signatures:
                previous = (
                    Offtake.objects.filter(
                        programme_id=ids[0], farmer_id=farmer.pk, date=date
                    ).values_list("goats", flat=True)
                    if farmer.pk
                    else ()
                )
                signatures[identity] = {
                    signature(normalized_goats)
                    for goat_rows in previous
                    if (normalized_goats := self.existing_goats(goat_rows)) is not None
                }
            prior = signatures[identity]
            fingerprint = signature(goats)
            if fingerprint in prior:
                report.skip(context, "duplicate_submission")
                continue
            if prior:
                report.flag(context, "same_day_different_goats")
            prior.add(fingerprint)
            if national and name_key(farmer.name) != name_key(fields["name"]):
                report.flag(context, "national_id_name_mismatch")
            farmers.fill(farmer, fields)
            if legacy:
                farmers.add_alias(legacy, farmer)
                aliases[id(farmer), legacy] = farmer
            metadata = {
                field: value.strip() if isinstance(value, str) else value
                for field, value in row.items()
                if field not in MAPPED_FIELDS
                and value is not None
                and (not isinstance(value, str) or value.strip())
            }
            metadata["source"] = "firebase_import"
            if created is not None:
                metadata["createdAt"] = created.isoformat()
            if original_id := clean(row.get("idNumber")):
                metadata["original_id_number"] = original_id
            offtake = Offtake(
                firebase_key=key,
                programme_id=ids[0],
                date=date,
                county=context["county"],
                location=context["location"],
                goats=goats,
                details=metadata,
            )
            staged.append((offtake, farmer, context))
            report.totals[
                "farmers_created" if created_farmer else "farmers_matched"
            ] += 1

        for (farmer, row), identifier in zip(
            farmers.new, reserve_farmer_ids(len(farmers.new)), strict=True
        ):
            farmer.national_id = identifier
        Farmer.objects.bulk_create([farmer for farmer, _ in farmers.new])
        originals = {
            row.firebase_key: row.details.get("original_id_number", "")
            for row, _, _ in staged
        }
        for farmer, row in farmers.new:
            ImportedFarmer.objects.get_or_create(
                firebase_key=row["firebase_key"], defaults={"farmer": farmer}
            )
            report.generated.append(
                {
                    "firebase_key": row["firebase_key"],
                    "original_id_number": originals[row["firebase_key"]],
                    "farmer_id": farmer.national_id,
                    "name": farmer.name,
                    "phone": farmer.phone,
                }
            )
        for (_, old_id), farmer in aliases.items():
            if not FarmerIdHistory.objects.filter(
                farmer=farmer, old_id=old_id
            ).exists():
                FarmerIdHistory.objects.create(farmer=farmer, old_id=old_id)
        self.save_events(staged, report)

    @staticmethod
    def existing_goats(goats):
        try:
            return source_goats(goats)[0]
        except ValueError:
            return None

    @staticmethod
    def save_events(staged, report):
        if not staged:
            return
        programme_ids = {row.programme_id for row, _, _ in staged}
        existing_scopes = set(
            Registration.objects.filter(
                programme_id__in=programme_ids,
                farmer_id__in={farmer.pk for _, farmer, _ in staged},
            ).values_list("programme_id", "farmer_id")
        )
        registrations = []
        for row, farmer, context in staged:
            row.farmer_id = farmer.pk
            scope = (row.programme_id, farmer.pk)
            if scope not in existing_scopes:
                registrations.append(
                    Registration(
                        programme_id=row.programme_id,
                        farmer_id=farmer.pk,
                        date=row.date,
                        county=row.county,
                        location=row.location,
                        details={
                            key: row.details[key]
                            for key in ("subcounty", "ward")
                            if key in row.details
                        },
                    )
                )
                existing_scopes.add(scope)
            report.imported.append(
                {
                    **context,
                    "date": row.date,
                    "farmer_id": farmer.national_id,
                    "goats": len(row.goats),
                }
            )
            report.totals["goats"] += len(row.goats)
        Registration.objects.bulk_create(registrations)
        if registrations:
            Farmer.objects.filter(
                pk__in={row.farmer_id for row in registrations}
            ).update(updated_at=timezone.now())
            bump("farmers", [row.programme_id for row in registrations])
        Offtake.objects.bulk_create([row for row, _, _ in staged])
        for row, _, _ in staged:
            programme_event(row.programme_id, "offtake.created", row.pk)
