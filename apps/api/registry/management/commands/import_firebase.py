import json
import re
from collections import Counter
from datetime import date, datetime
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from registry.models import (
    AnimalHealthActivity,
    Attendance,
    FodderGroup,
    ImportedFarmer,
    Offtake,
    Programme,
    Reference,
    Registration,
)
from registry.sync.resolvers import resolve_farmer


def clean(value):
    return str(value or "").strip()


def event_date(value):
    value = re.sub(r"\bSept\b", "Sep", clean(value), flags=re.IGNORECASE)
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        pass
    for pattern in (
        "%d/%m/%Y",
        "%a %b %d %Y",
        "%d %b %Y",
        "%d %B %Y",
        "%d-%b-%y",
        "%b %d, %Y",
        "%B %d, %Y",
        "%m/%d/%Y",
    ):
        try:
            return datetime.strptime(value.split(" GMT")[0], pattern).date()
        except ValueError:
            continue
    raise ValueError("Unrecognised date format.")


def identity(row):
    return {
        "name": row.get("name"),
        "gender": row.get("gender"),
        "national_id": row.get("idNumber") or row.get("nationalId") or row.get("idNo"),
        "phone": row.get("phone") or row.get("phoneNo"),
    }


def details(row, excluded=()):
    omitted = {
        "name",
        "gender",
        "phone",
        "phoneNo",
        "idNumber",
        "nationalId",
        "idNo",
        "county",
        "location",
        "programme",
        "date",
        *excluded,
    }
    return {key: value for key, value in row.items() if key not in omitted}


class Command(BaseCommand):
    help = "Validate or import supported Firebase registry collections. Reports counts only."

    def add_arguments(self, parser):
        parser.add_argument("file", type=Path)
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, **options):
        try:
            with options["file"].open(encoding="utf-8-sig") as source:
                data = json.load(source)
        except (OSError, ValueError) as exc:
            raise CommandError("Could not read the Firebase JSON file.") from exc
        if not isinstance(data, dict) or not isinstance(data.get("farmers"), dict):
            raise CommandError(
                "Expected a Realtime Database export with a farmers collection."
            )
        totals = Counter()
        skipped = Counter()
        for collection, import_row in (
            ("farmers", self.registration),
            ("offtakes", self.offtake),
            ("AnimalHealthActivities", self.activity),
            ("fodderFarmers", self.fodder),
            ("Onboarding", self.attendance),
        ):
            for key, row in data.get(collection, {}).items():
                try:
                    if not isinstance(row, dict):
                        raise ValueError("Record must be an object.")
                    date_field = (
                        "registrationDate" if collection == "farmers" else "date"
                    )
                    value = event_date(row.get(date_field))
                    if not clean(row.get("programme")):
                        raise ValueError("Programme required.")
                    if not options["dry_run"]:
                        with transaction.atomic():
                            import_row(key, row, value)
                    totals[collection] += 1
                except ValueError:
                    skipped[collection] += 1
            self.stdout.write(
                f"{collection}: {totals[collection]} processed, {skipped[collection]} skipped"
            )
        if not options["dry_run"]:
            for item in data.get("hrStaffDirectory", {}).values():
                name = clean(item.get("staffName"))
                if name and clean(item.get("programme")):
                    programme = self.programme(item)
                    Reference.objects.get_or_create(
                        kind="staff",
                        name=name,
                        parent=programme.name,
                        defaults={"programme": programme},
                    )
        self.stdout.write(
            "Dry run inspected dates and programme presence only."
            if options["dry_run"]
            else "Import finished."
        )

    def programme(self, row):
        name = " ".join(clean(row.get("programme")).upper().split())
        programme, _ = Programme.objects.get_or_create(name=name)
        return programme

    def event(self, row, date_value):
        programme = self.programme(row)
        for vaccine in row.get("vaccines") or ():
            label = clean(vaccine.get("type") if isinstance(vaccine, dict) else vaccine)
            if label:
                Reference.objects.get_or_create(kind="vaccine", name=label, parent="")
        county, subcounty, location = (
            clean(row.get(field)) for field in ("county", "subcounty", "location")
        )
        for kind, label, parent in (
            ("county", county, ""),
            ("subcounty", subcounty, county),
            ("location", location, " / ".join(filter(None, (county, subcounty)))),
        ):
            if label:
                Reference.objects.get_or_create(kind=kind, name=label, parent=parent)
        return {
            "programme": programme,
            "county": county,
            "location": location,
            "date": date_value,
        }

    def registration(self, key, row, date_value):
        if ImportedFarmer.objects.filter(firebase_key=key).exists():
            return
        event = self.event(row, date_value)
        farmer, *_ = resolve_farmer(identity(row))
        registration, created = Registration.objects.get_or_create(
            farmer=farmer,
            programme=event["programme"],
            date=date_value,
            defaults={
                "county": event["county"],
                "location": event["location"],
                "firebase_key": key,
                "details": details(row, ("registrationDate",)),
            },
        )
        if not created:
            metadata = {**registration.details}
            metadata.setdefault("firebase_duplicates", {})[key] = {
                "county": event["county"],
                "location": event["location"],
                **details(row, ("registrationDate",)),
            }
            registration.details = metadata
            registration.save(update_fields=["details", "updated_at"])
        ImportedFarmer.objects.create(firebase_key=key, farmer=farmer)

    def offtake(self, key, row, date_value):
        if Offtake.objects.filter(firebase_key=key).exists():
            return
        farmer, *_ = resolve_farmer(identity(row), legacy_id=row.get("idNumber"))
        event = self.event(row, date_value)
        if not farmer.registrations.filter(programme=event["programme"]).exists():
            Registration.objects.get_or_create(farmer=farmer, **event)
        Offtake.objects.create(
            firebase_key=key,
            farmer=farmer,
            goats=row.get("goats", []),
            details=details(row, ("goats",)),
            **event,
        )

    def members(self, model, key, row, date_value, field):
        if model.objects.filter(firebase_key=key).exists():
            return
        group = model.objects.create(
            firebase_key=key,
            details=details(row, (field,)),
            **self.event(row, date_value),
        )
        member_details = []
        for item in row.get(field, []):
            if isinstance(item, dict) and clean(item.get("name")):
                farmer, *_ = resolve_farmer(identity(item))
                group.farmers.add(farmer)
                member_details.append({"farmer_id": farmer.pk, **details(item)})
        if member_details:
            group.details["members"] = member_details
            group.save(update_fields=["details", "updated_at"])

    def activity(self, key, row, date_value):
        self.members(AnimalHealthActivity, key, row, date_value, "beneficiaries")

    def fodder(self, key, row, date_value):
        self.members(FodderGroup, key, row, date_value, "farmers")

    def attendance(self, key, row, date_value):
        event = self.event(row, date_value)
        for index, item in enumerate(row.get("farmers", [])):
            member_key = f"{key}:{index}"
            if (
                isinstance(item, dict)
                and clean(item.get("name"))
                and not Attendance.objects.filter(firebase_key=member_key).exists()
            ):
                farmer, *_ = resolve_farmer(identity(item))
                Attendance.objects.create(
                    firebase_key=member_key,
                    farmer=farmer,
                    details=details({**row, **item}, ("farmers",)),
                    **event,
                )
