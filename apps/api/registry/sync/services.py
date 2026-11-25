from collections import Counter
from uuid import UUID

from django.core.cache import caches
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_date

from core.caching.services import scope
from realtime.events import programme_event, publish
from registry.models import (
    Farmer,
    FarmerIdHistory,
    Offtake,
    Programme,
    Registration,
    SyncReceipt,
)
from .resolvers import national_id, resolve_farmer, serialize_identity


def event_fields(payload, user):
    programme_id = payload.get("programme_id")
    if type(programme_id) is not int or programme_id <= 0:
        raise ValueError("A valid programme_id is required.")
    allowed = scope(user)
    if (
        allowed is not None and programme_id not in allowed
    ) or not Programme.objects.filter(pk=programme_id).exists():
        raise ValueError("Programme is unavailable.")
    supplied_date = payload.get("date", payload.get("registered_on"))
    date = parse_date(supplied_date) if isinstance(supplied_date, str) else None
    if supplied_date is not None and date is None:
        raise ValueError("Use YYYY-MM-DD for dates.")
    fields = {"programme_id": programme_id, "date": date or timezone.localdate()}
    for field, limit in (("county", 120), ("location", 150)):
        value = payload.get(field, "")
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError(f"Invalid {field}.")
        fields[field] = value.strip()
    return fields


def apply_operation(operation, user, resolved):
    payload = operation["payload"]
    client_id = operation["client_id"]
    op_type = operation["type"]
    matched = None
    if op_type == "farmer.upsert":
        registration = payload.get("registration")
        if not isinstance(registration, dict):
            raise ValueError("A registration with programme_id is required.")
        fields = event_fields(registration, user)
        farmer, created, matched, _ = resolve_farmer(payload)
        _, added = register(farmer, fields, client_id)
        if added:
            programme_event(
                fields["programme_id"],
                "farmer.created" if created else "farmer.updated",
                farmer.pk,
            )
        status = "created" if created else "matched_existing"
    elif op_type == "offtake.create":
        fields = event_fields(payload, user)
        reference = payload.get("farmer_ref")
        if not isinstance(reference, dict) or len(reference) != 1:
            raise ValueError(
                "Supply a national_id or an earlier farmer operation client_id."
            )
        if "client_id" in reference:
            farmer = Farmer.objects.filter(
                pk=resolved.get(str(UUID(str(reference["client_id"]))))
            ).first()
        elif "national_id" in reference:
            value = str(reference["national_id"]).strip().upper()
            farmer = Farmer.objects.filter(
                national_id=national_id(value) or value
            ).first()
            if farmer is None:
                alias = (
                    FarmerIdHistory.objects.select_related("farmer")
                    .filter(old_id=value)
                    .first()
                )
                farmer = alias.farmer if alias else None
            matched = "national_id"
        else:
            farmer = None
        if (
            farmer is None
            or not farmer.registrations.filter(
                programme_id=fields["programme_id"]
            ).exists()
        ):
            raise ValueError("Farmer is unavailable in this programme.")
        goats = payload.get("goats", [])
        if not isinstance(goats, list) or any(
            not isinstance(goat, dict) for goat in goats
        ):
            raise ValueError("Goats must be a list of objects.")
        Offtake.objects.create(
            farmer=farmer, client_id=client_id, goats=goats, **fields
        )
        status = "created"
    else:
        raise ValueError("Unsupported operation type.")
    return {
        "status": status,
        "farmer_id": farmer.pk,
        "national_id": farmer.national_id,
        "matched_by": matched,
    }


def register(farmer, fields, client_id):
    return Registration.objects.get_or_create(
        farmer=farmer,
        programme_id=fields["programme_id"],
        date=fields["date"],
        defaults={
            "county": fields["county"],
            "location": fields["location"],
            "client_id": client_id,
        },
    )


def replay(record, user, device_id):
    if record["user"] != user.pk or record["device"] != str(device_id):
        return {"status": "rejected", "errors": ["Client ID already in use."]}
    return {**record["response"], "status": "duplicate_replay"}


def process_operation(operation, user, device_id, resolved):
    client_id = operation["client_id"]
    backend = caches["security"]
    key = f"receipt:{client_id}"
    if record := backend.get(key):
        return replay(record, user, device_id)

    with transaction.atomic():
        serialize_identity(f"receipt:{client_id}")
        receipt = SyncReceipt.objects.filter(client_id=client_id).first()
        if receipt:
            record = {
                "user": receipt.user_id,
                "device": str(receipt.device_id),
                "response": receipt.response_json,
            }
            transaction.on_commit(lambda: backend.set(key, record, 300))
            return replay(record, user, device_id)
        try:
            with transaction.atomic():
                result = apply_operation(operation, user, resolved)
        except (ValueError, TypeError, IntegrityError) as error:
            result = {
                "status": "rejected",
                "errors": [
                    str(error)
                    if isinstance(error, ValueError)
                    else "Invalid operation data."
                ],
            }
        SyncReceipt.objects.create(
            client_id=client_id, user=user, device_id=device_id, response_json=result
        )
        record = {"user": user.pk, "device": str(device_id), "response": result}
        transaction.on_commit(lambda: backend.set(key, record, 300))
    return result


def process_batch(user, device_id, operations):
    resolved = {}
    results = []
    for op in operations:
        if "errors" in op:
            results.append(
                {
                    "client_id": str(op["client_id"]) if op["client_id"] else None,
                    "status": "rejected",
                    "errors": op["errors"],
                }
            )
            continue
        result = process_operation(op, user, device_id, resolved)
        client_id = str(op["client_id"])
        if op["type"] == "farmer.upsert" and result.get("farmer_id"):
            resolved[client_id] = result["farmer_id"]
        results.append({"client_id": client_id, **result})
    publish(
        f"user.{user.pk}",
        "sync.completed",
        counts=dict(Counter(row["status"] for row in results)),
    )
    return results
