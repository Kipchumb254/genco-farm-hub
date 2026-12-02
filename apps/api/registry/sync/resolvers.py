import re
import secrets

from django.core.cache import caches
from django.db import IntegrityError, connection, transaction
from django.db.models import F
from django.utils.dateparse import parse_datetime
from django.utils.timezone import is_aware

from registry.models import (
    AnimalHealthActivity,
    Attendance,
    Farmer,
    FarmerIdHistory,
    FarmerIdSequence,
    FodderGroup,
    ImportedFarmer,
    Offtake,
    SyncReceipt,
)

ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def national_id(value):
    normalized = "".join(str(value or "").split())
    return normalized if re.fullmatch(r"[0-9]{4,10}", normalized) else None


def phone_number(value):
    digits = re.sub(r"\D", "", str(value or ""))
    if digits.startswith("254"):
        digits = "0" + digits[3:]
    return digits if re.fullmatch(r"0[17][0-9]{8}", digits) else ""


def tokens(name):
    return {
        token for token in re.findall(r"[^\W_]+", name.casefold()) if len(token) >= 3
    }


def serialize_identity(key):
    if connection.vendor == "postgresql":
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", [key]
            )


def generated_farmer(fields):
    for _ in range(20):
        candidate = "GEN-" + "".join(secrets.choice(ALPHABET) for _ in range(6))
        try:
            with transaction.atomic():
                return Farmer.objects.create(
                    national_id=candidate, id_is_generated=True, **fields
                )
        except IntegrityError:
            if not Farmer.objects.filter(national_id=candidate).exists():
                raise
    raise RuntimeError("Could not allocate a farmer ID.")


@transaction.atomic
def reserve_farmer_ids(count):
    if count < 1:
        return []
    sequence, _ = FarmerIdSequence.objects.get_or_create(pk=1)
    sequence = FarmerIdSequence.objects.select_for_update().get(pk=sequence.pk)
    FarmerIdSequence.objects.filter(pk=sequence.pk).update(
        last_number=F("last_number") + count
    )
    sequence.refresh_from_db(fields=["last_number"])
    first = sequence.last_number - count + 1
    ids = [f"GENC{number:04d}" for number in range(first, sequence.last_number + 1)]
    if len(ids[-1]) > Farmer._meta.get_field("national_id").max_length:
        raise ValueError("Generated farmer ID exceeds the permitted length.")
    return ids


@transaction.atomic
def sequential_farmer(fields):
    return Farmer.objects.create(
        national_id=reserve_farmer_ids(1)[0], id_is_generated=True, **fields
    )


@transaction.atomic
def resolve_farmer(payload, legacy_id=None, *, sequential=False, enrollment=False):
    identity = national_id(payload.get("national_id"))
    raw_legacy = str(legacy_id or "").strip().upper()
    legacy = (
        raw_legacy if re.fullmatch(r"GEN-FARM-[A-Z0-9]{1,11}", raw_legacy) else None
    )
    fields = {
        field: str(payload.get(field) or "").strip() for field in ("name", "gender")
    }
    fields["phone"] = phone_number(payload.get("phone"))
    if len(fields["name"]) > 200 or len(fields["gender"]) > 20:
        raise ValueError("Name or gender exceeds the allowed length.")
    if enrollment:
        # Lock both identifiers in a stable order across concurrent enrollments.
        for key in sorted({identity, fields["phone"]} - {None, ""}):
            serialize_identity(key)
        fodder_only = Farmer.objects.filter(
            national_id=identity, foddergroup__isnull=False
        ).exclude(registrations__is_legacy_fodder=False)
        matched_fodder = fodder_only.first() if identity else None
        if matched_fodder and matched_fodder.name.casefold().split() != fields["name"].casefold().split():
            raise ValueError("The farmer ID and name do not match the existing fodder member.")
        existing = Farmer.objects.exclude(pk=matched_fodder.pk) if matched_fodder else Farmer.objects.all()
        if (
            identity and (
                existing.filter(national_id=identity).exists()
                or FarmerIdHistory.objects.filter(old_id=identity).exists()
            )
        ) or (fields["phone"] and existing.filter(phone=fields["phone"]).exists()):
            raise ValueError("A farmer with these details has already been enrolled.")
    elif identity or fields["phone"] or legacy:
        serialize_identity(identity or fields["phone"] or legacy)
    farmers = Farmer.objects.select_for_update()
    if identity:
        farmer = farmers.filter(national_id=identity).first()
        matched = "national_id"
    else:
        supplied = tokens(fields["name"])
        candidates = (
            [
                row
                for row in farmers.filter(phone=fields["phone"]).order_by("pk")
                if supplied & tokens(row.name)
            ]
            if fields["phone"] and supplied
            else []
        )
        farmer = candidates[0] if len(candidates) == 1 else None
        matched = "phone_name"
        if farmer is None and legacy:
            farmer = farmers.filter(national_id=legacy).first()
            matched = "national_id"
    if farmer is None and legacy:
        alias = (
            FarmerIdHistory.objects.select_related("farmer")
            .filter(old_id=legacy)
            .first()
        )
        if alias:
            farmer = farmers.get(pk=alias.farmer_id)
            matched = "national_id"
    if farmer is None:
        if not fields["name"]:
            raise ValueError("A farmer name is required.")
        if identity or legacy:
            farmer, created = farmers.get_or_create(
                national_id=identity or legacy,
                defaults={**fields, "id_is_generated": not identity},
            )
            return farmer, created, None if created else "national_id", created
        allocate = sequential_farmer if sequential else generated_farmer
        return allocate(fields), True, None, True
    if legacy and farmer.national_id != legacy:
        FarmerIdHistory.objects.get_or_create(farmer=farmer, old_id=legacy)
    timestamp = payload.get("updated_at")
    incoming = parse_datetime(timestamp) if isinstance(timestamp, str) else None
    changed = []
    for field, value in fields.items():
        if (
            value
            and value != getattr(farmer, field)
            and (
                not getattr(farmer, field)
                or (incoming and is_aware(incoming) and incoming > farmer.updated_at)
            )
        ):
            setattr(farmer, field, value)
            changed.append(field)
    if changed:
        farmer.save(update_fields=[*changed, "updated_at"])
    return farmer, False, matched, bool(changed)


def update_receipts(old_farmer_id, target):
    receipts = list(SyncReceipt.objects.filter(response_json__farmer_id=old_farmer_id))
    for receipt in receipts:
        receipt.response_json.update(
            farmer_id=target.pk, national_id=target.national_id
        )
    if receipts:
        SyncReceipt.objects.bulk_update(receipts, ["response_json"])
        keys = [f"receipt:{receipt.client_id}" for receipt in receipts]
        transaction.on_commit(lambda: caches["security"].delete_many(keys))


@transaction.atomic
def merge_farmers(source, target):
    farmers = {
        row.pk: row
        for row in Farmer.objects.select_for_update()
        .filter(pk__in=[source.pk, target.pk])
        .order_by("pk")
    }
    source, target = farmers[source.pk], farmers[target.pk]
    if source.pk == target.pk:
        return target
    # Preserve duplicate registration metadata while retaining the uniqueness constraint.
    for row in source.registrations.select_related(None):
        duplicate = target.registrations.filter(
            programme_id=row.programme_id, date=row.date
        ).first()
        if duplicate:
            duplicate.details = {**duplicate.details}
            duplicate.details.setdefault("merged_registrations", []).append(
                {
                    "id": row.pk,
                    "county": row.county,
                    "location": row.location,
                    "client_id": str(row.client_id) if row.client_id else None,
                    "firebase_key": row.firebase_key,
                    "details": row.details,
                }
            )
            duplicate.save(update_fields=["details", "updated_at"])
            row.delete()
        else:
            row.farmer = target
            row.save(update_fields=["farmer", "updated_at"])
    for model in (Offtake, Attendance, ImportedFarmer, FarmerIdHistory):
        model.objects.filter(farmer=source).update(farmer=target)
    for model in (AnimalHealthActivity, FodderGroup):
        for group in model.objects.filter(farmers=source):
            group.farmers.add(target)
            group.farmers.remove(source)
            if "members" in group.details:
                for member in group.details["members"]:
                    if member.get("farmer_id") == source.pk:
                        member["farmer_id"] = target.pk
                group.save(update_fields=["details", "updated_at"])
    FarmerIdHistory.objects.create(farmer=target, old_id=source.national_id)
    for field in ("name", "phone", "gender"):
        if not getattr(target, field):
            setattr(target, field, getattr(source, field))
    target.save()
    update_receipts(source.pk, target)
    source.delete()
    return target


@transaction.atomic
def promote_national_id(farmer, real_id):
    identity = national_id(real_id)
    if identity is None:
        raise ValueError("Invalid national ID.")
    serialize_identity(identity)
    farmer = Farmer.objects.select_for_update().get(pk=farmer.pk)
    if not farmer.id_is_generated:
        if farmer.national_id == identity:
            return farmer
        raise ValueError("Only generated IDs can be promoted.")
    target = Farmer.objects.filter(national_id=identity).first()
    if target:
        return merge_farmers(farmer, target)
    FarmerIdHistory.objects.create(farmer=farmer, old_id=farmer.national_id)
    farmer.national_id = identity
    farmer.id_is_generated = False
    farmer.save(update_fields=["national_id", "id_is_generated", "updated_at"])
    update_receipts(farmer.pk, farmer)
    return farmer
