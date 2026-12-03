import base64
import binascii
import json
import re
from collections import Counter
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from uuid import UUID

from django.core.cache import caches
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from core.caching.services import scope
from realtime.events import programme_event, publish
from registry.models import (
    Farmer,
    FarmerIdHistory,
    FarmerUpdateRequest,
    FodderGroup,
    FuelRequisition,
    Offtake,
    OfftakePricing,
    PerDiemRequisition,
    Programme,
    Registration,
    SyncReceipt,
    Training,
)
from .resolvers import (
    national_id,
    phone_number,
    resolve_farmer,
    serialize_identity,
    update_receipts,
)


REGISTRATION_EDIT_FIELDS = frozenset(
    {
        "aggregationGroup",
        "goats",
        "sheep",
        "cattle",
        "ageDistribution",
        "bucksServed",
        "maleBreeds",
        "femaleBreeds",
        "newBreedsMale",
        "newBreedsFemale",
        "vaccinated",
        "vaccinationDate",
        "vaccines",
        "dewormed",
        "dewormingDate",
        "traceability",
        "tugNumber",
        "tugNumberMale",
        "tugNumberFemale",
        "age",
        "registeringAs",
        "groupName",
        "householdRole",
        "animalManager",
        "livestockOwnership",
        "saleDecision",
        "offtakerNegotiator",
        "incomeControl",
        "livestockInsurance",
        "marketInformation",
        "trainingInterest",
    }
)
FARMER_COUNTY_DENIED = (
    "You cannot update a farmer from a region you are not assigned to. "
    "Contact the administration."
)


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
    if op_type == "fuel.create":
        return create_fuel_requisition(payload, user, client_id)
    if op_type == "per_diem.create":
        return create_per_diem(payload, user, client_id)
    if op_type == "training.create":
        return create_training(payload, user, client_id)
    if op_type == "fodder.enroll":
        return enroll_fodder(payload, user, client_id)
    if op_type == "farmer.update":
        return update_farmer(payload, user, submit=True)
    if op_type == "fodder.update":
        return update_fodder_farmer(payload, user, submit=True)
    if op_type == "farmer.upsert":
        registration = payload.get("registration")
        if not isinstance(registration, dict):
            raise ValueError("A registration with programme_id is required.")
        fields = event_fields(registration, user)
        details = registration_details(registration, fields)
        validate_goat_distribution(details)
        if "registeredAt" in details:
            raw_timestamp = details["registeredAt"]
            timestamp = (
                parse_datetime(raw_timestamp)
                if isinstance(raw_timestamp, str)
                else None
            )
            if (
                timestamp is None
                or not timezone.is_aware(timestamp)
                or timezone.localdate(timestamp) != fields["date"]
            ):
                raise ValueError(
                    "The registration time must match the Nairobi registration date."
                )
        farmer, created, matched, _ = resolve_farmer(
            payload, sequential=True, enrollment="subcounty" in details
        )
        _, added = register(
            farmer,
            fields,
            client_id,
            details,
            initial_details={
                "bucksServed": 0,
                "maleBreeds": "0",
                "femaleBreeds": "0",
                "newBreedsMale": "0",
                "newBreedsFemale": "0",
                "tugNumber": "0",
            },
        )
        if added:
            programme_event(
                fields["programme_id"],
                "farmer.created" if created else "farmer.updated",
                farmer.pk,
            )
        status = "created" if created else "matched_existing"
    elif op_type == "offtake.create":
        animal_type = payload.get("animal_type")
        geography = {}
        if "animal_type" in payload:
            if animal_type not in ("Goats", "Sheep", "Cattle"):
                raise ValueError("Select Goats, Sheep, or Cattle.")
            if "pricing_updated_at" not in payload:
                raise ValueError("Load current prices before submitting this offtake.")
            fields, geography = field_context(payload, user)
        else:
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
                programme_id=fields["programme_id"], is_legacy_fodder=False
            ).exists()
        ):
            raise ValueError("Farmer is unavailable in this programme.")
        if "farmer_name" in payload and not farmer_names_match(
            farmer.name, payload["farmer_name"]
        ):
            raise ValueError("The farmer ID and name do not match. Search for the farmer again.")
        goats = payload.get("goats", [])
        if not isinstance(goats, list) or any(
            not isinstance(goat, dict) for goat in goats
        ):
            raise ValueError("Goats must be a list of objects.")
        details = {}
        if "pricing_updated_at" in payload:
            goats, details = priced_offtake(goats, payload["pricing_updated_at"])
        if animal_type:
            details.update(
                geography,
                animal_type=animal_type,
                created_by=user.get_full_name().strip() or user.username,
                created_by_id=user.pk,
                submitted_at=timezone.now().isoformat(),
            )
        Offtake.objects.create(
            farmer=farmer, client_id=client_id, goats=goats, details=details, **fields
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


def priced_offtake(goats, version):
    pricing = OfftakePricing.objects.filter(pk=1).first()
    if pricing is None:
        raise ValueError("Offtake pricing has not been configured.")
    if not isinstance(version, str) or parse_datetime(version) != pricing.updated_at:
        raise ValueError("Offtake pricing changed. Reopen Offtake to review current prices.")
    if not goats:
        raise ValueError("Enter at least one animal weight.")
    cents = Decimal("0.01")
    animals = []
    total = Decimal("0")
    for goat in goats:
        weight = str(goat.get("live", ""))
        if not re.fullmatch(r"[0-9]{1,6}(?:\.[0-9]{1,2})?", weight) or Decimal(weight) <= 0:
            raise ValueError("Enter a positive live weight with up to two decimal places.")
        live = Decimal(weight)
        carcass = (live * pricing.carcass_ratio / 100).quantize(cents, rounding=ROUND_HALF_UP)
        price = (carcass * pricing.price_per_kg).quantize(cents, rounding=ROUND_HALF_UP)
        animals.append({"live": float(live), "carcass": float(carcass), "price": float(price)})
        total += price
    return animals, {
        "totalGoats": len(animals),
        "totalPrice": float(total),
        "pricePerKg": float(pricing.price_per_kg),
        "carcassRatio": float(pricing.carcass_ratio),
        "pricing_updated_at": pricing.updated_at.isoformat(),
    }


def field_context(payload, user):
    if not isinstance(payload, dict):
        raise ValueError("Set your field profile first.")
    fields = event_fields(payload, user)
    context = registration_details({**payload, "details": {}}, fields)
    return fields, context


def create_fuel_requisition(payload, user, client_id):
    fields, geography = field_context(payload.get("field_context"), user)
    phone = phone_number(user.phone)
    if not phone:
        raise ValueError(
            "Ask your administrator to set a valid official transaction phone number."
        )
    last = payload.get("last_reading")
    current = payload.get("current_reading")
    if (
        type(last) is not int
        or type(current) is not int
        or not 0 <= last <= current <= 999999999
    ):
        raise ValueError(
            "Enter whole speedometer readings. The current reading must be at least the last reading."
        )
    amount = payload.get("amount")
    if (
        not isinstance(amount, str)
        or not re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,2})?", amount)
        or Decimal(amount) <= 0
    ):
        raise ValueError("Enter a valid amount above zero in KES.")
    purpose = payload.get("purpose")
    if (
        not isinstance(purpose, str)
        or not purpose.strip()
        or len(purpose.strip()) > 1000
    ):
        raise ValueError("Enter a purpose of up to 1,000 characters.")
    encoded = payload.get("receipt")
    limit = 1024 * 1024
    if (
        not isinstance(encoded, str)
        or not encoded
        or len(encoded) > 4 * ((limit + 2) // 3)
    ):
        raise ValueError("Attach a receipt up to 1 MB.")
    try:
        receipt = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as error:
        raise ValueError("The receipt could not be read.") from error
    if len(receipt) > limit:
        raise ValueError("Attach a receipt up to 1 MB.")
    signatures = (
        (b"%PDF-", "application/pdf"),
        (bytes.fromhex("89504e470d0a1a0a"), "image/png"),
        (bytes.fromhex("ffd8ff"), "image/jpeg"),
    )
    receipt_type = next(
        (mime for signature, mime in signatures if receipt.startswith(signature)), None
    )
    if receipt_type is None:
        raise ValueError("Attach a PDF, JPEG, or PNG receipt.")
    entry = FuelRequisition.objects.create(
        employee=user,
        official_phone=phone,
        last_reading=last,
        current_reading=current,
        amount=Decimal(amount),
        purpose=purpose.strip(),
        receipt=receipt,
        receipt_type=receipt_type,
        client_id=client_id,
        details=geography,
        **fields,
    )
    return {"status": "created", "requisition_id": entry.pk}


def create_per_diem(payload, user, client_id):
    context = payload.get("field_context")
    fields, geography = field_context(context, user)
    if not context.get("date"):
        raise ValueError("Select the trip start date.")
    end_value = payload.get("end_date")
    end_date = parse_date(end_value) if isinstance(end_value, str) else None
    duration = (end_date - fields["date"]).days + 1 if end_date else 0
    if duration < 1:
        raise ValueError("The end date must be on or after the start date.")
    official_phone = phone_number(user.phone)
    if not official_phone:
        raise ValueError(
            "Ask your administrator to set a valid official transaction phone number."
        )

    trip = {}
    for key, limit in (("origin", 150), ("destination", 150), ("purpose", 1000)):
        value = payload.get(key)
        if (
            not isinstance(value, str)
            or not value.strip()
            or len(value.strip()) > limit
        ):
            raise ValueError(f"Enter a valid trip {key}.")
        trip[key] = value.strip()

    items = payload.get("items")
    if not isinstance(items, list) or not items:
        raise ValueError("Enter at least one cost item for the trip.")
    total = Decimal("0.00")
    breakdown = []
    for item in items:
        value = item.get("date") if isinstance(item, dict) else None
        day = parse_date(value) if isinstance(value, str) else None
        if day is None or not fields["date"] <= day <= end_date:
            raise ValueError("Each cost date must be within the trip dates.")
        date = day.isoformat()
        label, price = item.get("item"), item.get("price")
        if not isinstance(label, str) or not label.strip() or len(label.strip()) > 200:
            raise ValueError(f"Enter a cost item for {date}.")
        if not isinstance(price, str) or not re.fullmatch(
            r"[0-9]{1,9}(?:\.[0-9]{1,2})?", price
        ):
            raise ValueError(f"Enter a valid price in KES for {date}.")
        amount = Decimal(price)
        if amount <= 0:
            raise ValueError(f"Enter a price above zero for {date}.")
        total += amount
        breakdown.append(
            {"date": date, "item": label.strip(), "price": f"{amount:.2f}"}
        )

    requisition = PerDiemRequisition.objects.create(
        employee=user,
        employee_name=user.get_full_name() or user.username,
        official_phone=official_phone,
        end_date=end_date,
        items=sorted(breakdown, key=lambda item: item["date"]),
        total=total,
        client_id=client_id,
        details=geography,
        **trip,
        **fields,
    )
    return {"status": "created", "requisition_id": requisition.pk}


def create_training(payload, user, client_id):
    fields, geography = field_context(payload.get("field_context"), user)
    if not payload["field_context"].get("date"):
        raise ValueError("Select the training start date.")
    end_value = payload.get("end_date")
    end_date = parse_date(end_value) if isinstance(end_value, str) else None
    if end_date is None or end_date < fields["date"]:
        raise ValueError("The training end date must be on or after the start date.")
    topic = payload.get("topic")
    if not isinstance(topic, str) or not topic.strip() or len(topic.strip()) > 250:
        raise ValueError("Enter a training topic of up to 250 characters.")
    count_fields = ("male_farmers", "female_farmers", "youth_farmers", "adult_farmers")
    counts = {key: payload.get(key) for key in count_fields}
    if any(
        type(value) is not int or not 0 <= value <= 999999 for value in counts.values()
    ):
        raise ValueError("Enter whole attendance counts between 0 and 999999.")
    total = counts["male_farmers"] + counts["female_farmers"]
    if not total or total != counts["youth_farmers"] + counts["adult_farmers"]:
        raise ValueError(
            "Both attendance breakdowns must add up to the same positive total."
        )
    training = Training.objects.create(
        client_id=client_id,
        officer=user,
        topic=topic.strip(),
        end_date=end_date,
        details=geography,
        **counts,
        **fields,
    )
    return {"status": "created", "training_id": training.pk}


def person_fields(payload, *, partial=False):
    person = {}
    if not partial or "name" in payload:
        name = payload.get("name")
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 200:
            raise ValueError("Enter a valid farmer name.")
        person["name"] = name.strip()
    if not partial or "gender" in payload:
        gender = payload.get("gender")
        if gender not in ("Male", "Female", "Other"):
            raise ValueError("Select a farmer's gender.")
        person["gender"] = gender
    if not partial or "phone" in payload:
        phone = payload.get("phone", "")
        if not isinstance(phone, str) or (phone.strip() and not phone_number(phone)):
            raise ValueError("Enter a phone number in 07XXXXXXXX format.")
        person["phone"] = phone_number(phone)
    return person


def fodder_acres(value):
    try:
        acres = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError("Enter a valid acreage.") from exc
    if (
        not acres.is_finite()
        or not 0 < acres <= 1_000_000
        or acres.as_tuple().exponent < -2
    ):
        raise ValueError("Enter a positive acreage with up to two decimal places.")
    return str(acres)


def enroll_fodder(payload, user, client_id):
    fields, context = field_context(payload.get("field_context"), user)
    name = payload.get("name", "")
    if not isinstance(name, str) or len(name.strip()) > 200:
        raise ValueError("Enter a valid fodder group name.")
    model = payload.get("model")
    if "model" in payload and model not in ("Leased land", "Sharing model", "Community owned"):
        raise ValueError("Select a valid fodder model.")
    acres = fodder_acres(payload.get("total_acres"))
    members = payload.get("members")
    if not isinstance(members, list) or not 1 <= len(members) <= 100:
        raise ValueError("A fodder group needs between 1 and 100 members.")

    candidates = []
    supplied_ids = set()
    for member in members:
        if not isinstance(member, dict):
            raise ValueError("Invalid fodder group member.")
        person = person_fields({
            **member, "phone": "" if member.get("phone") == "0" else member.get("phone", "")
        })
        age = member.get("age")
        if type(age) is not int or not 0 <= age <= 130:
            raise ValueError("Enter a valid age for each fodder farmer.")
        value = str(member.get("national_id") or "").strip().upper()
        identity = national_id(value)
        generated_id = value if re.fullmatch(
            r"GENC[0-9]{4,}|GEN-[A-Z0-9]{6}|GEN-FARM-[A-Z0-9]{1,11}", value
        ) else None
        member_id = identity or generated_id
        if value not in ("", "0") and (not member_id or member_id in supplied_ids):
            raise ValueError("Member IDs must be valid and unique within the group.")
        if member_id:
            supplied_ids.add(member_id)
        candidates.append((person, identity, generated_id, age))

    for identity_key in sorted({
        key for person, identity, generated_id, _ in candidates
        for key in (identity, generated_id, person["phone"]) if key
    }):
        serialize_identity(identity_key)

    farmers = set()
    member_details = []
    for person, identity, generated_id, age in candidates:
        if generated_id:
            farmer = Farmer.objects.select_for_update().filter(national_id=generated_id).first()
            if farmer is None:
                alias = FarmerIdHistory.objects.filter(old_id=generated_id).first()
                if alias:
                    farmer = Farmer.objects.select_for_update().get(pk=alias.farmer_id)
            if farmer is None:
                raise ValueError("That Genco ID was not found. Check the ID or enter 0.")
        else:
            farmer, _, _, _ = resolve_farmer(
                {**person, "national_id": identity}, sequential=True
            )
        if not farmer_names_match(farmer.name, person["name"]):
            raise ValueError("The farmer ID and name do not match. Check the fodder member's details.")
        if farmer.pk in farmers:
            raise ValueError("The same farmer cannot be enrolled twice in one group.")
        farmers.add(farmer.pk)
        member_details.append({"farmer_id": farmer.pk, "age": age})

    group = FodderGroup.objects.create(
        **fields,
        client_id=client_id,
        details={
            **context,
            "name": name.strip(),
            "total_acres": acres,
            **({"model": model} if model else {}),
            "members": member_details,
            "growing_cycles": [FodderGroup.new_growing_cycle()],
        },
    )
    group.farmers.add(*farmers)
    return {"status": "created", "group_id": group.pk}


def requested_national_id(payload):
    value = payload.get("national_id")
    identity = national_id(value)
    if value and not identity:
        raise ValueError("Enter a valid national ID.")
    if identity:
        serialize_identity(identity)
    return identity


def farmer_names_match(current, entered):
    return isinstance(entered, str) and current.casefold().split() == entered.casefold().split()


def national_id_changed(farmer, identity, name, *, submit=False):
    changed = bool(identity and identity != farmer.national_id)
    if changed:
        other = Farmer.objects.filter(national_id=identity).exclude(pk=farmer.pk).first()
        if other and not submit:
            if not farmer_names_match(other.name, name):
                raise ValueError("The proposed ID and farmer name do not match. Verify both records before approval.")
            raise ValueError("The proposed ID is already assigned to another farmer record.")
        if FarmerIdHistory.objects.filter(old_id__iexact=identity).exclude(farmer=farmer).exists():
            raise ValueError("The proposed ID belongs to another farmer's ID history.")
    return changed


def save_farmer_identity(farmer, person, identity, identity_changed):
    if identity_changed:
        FarmerIdHistory.objects.create(farmer=farmer, old_id=farmer.national_id)
        farmer.national_id = identity
        farmer.id_is_generated = False
    for field, field_value in person.items():
        setattr(farmer, field, field_value)
    if person or identity_changed:
        farmer.save()
    if identity_changed:
        update_receipts(farmer.pk, farmer)


def update_farmer(payload, user, *, submit=False, submitted_by=None):
    context_fields, context = field_context(payload.get("field_context"), user)
    farmer_id = payload.get("farmer_id")
    registration_id = payload.get("registration_id")
    if type(farmer_id) is not int or type(registration_id) is not int:
        raise ValueError("Select a registered farmer.")
    person = person_fields(payload, partial=True)
    identity = requested_national_id(payload)
    farmer = Farmer.objects.select_for_update().filter(pk=farmer_id).first()
    registration = (
        Registration.objects.select_for_update()
        .filter(
            pk=registration_id,
            farmer_id=farmer_id,
            programme_id=context_fields["programme_id"],
            is_legacy_fodder=False,
        )
        .first()
    )
    if not farmer or not registration:
        raise ValueError("Farmer is unavailable in this programme.")
    county_user = user if submit else submitted_by
    if county_user and not county_user.can_update_farmer_in(registration.county):
        raise ValueError(FARMER_COUNTY_DENIED)

    farmer_version = payload.get("farmer_updated_at")
    registration_version = payload.get("registration_updated_at")
    if (
        not isinstance(farmer_version, str)
        or parse_datetime(farmer_version) != farmer.updated_at
        or not isinstance(registration_version, str)
        or parse_datetime(registration_version) != registration.updated_at
    ):
        raise ValueError(
            "This farmer changed after you opened the form. Search again before updating."
        )

    identity_changed = national_id_changed(
        farmer, identity, person.get("name", farmer.name), submit=submit
    )

    submitted = payload.get("registration")
    if not isinstance(submitted, dict):
        raise ValueError("Invalid registration changes.")
    details = submitted.get("details")
    if (
        not isinstance(details, dict)
        or len(json.dumps(details, ensure_ascii=False)) > 12_000
    ):
        raise ValueError("Invalid registration details.")
    if details.keys() - REGISTRATION_EDIT_FIELDS:
        raise ValueError("Registration changes contain an unsupported field.")
    updated_details = registration.details.copy()
    for key, value in details.items():
        if value is None:
            updated_details.pop(key, None)
        else:
            updated_details[key] = value
    for sex, count_key, tag_key in (
        ("male", "maleBreeds", "tugNumberMale"),
        ("female", "femaleBreeds", "tugNumberFemale"),
    ):
        if not {count_key, tag_key} & details.keys():
            continue
        count = str(updated_details.get(count_key, 0))
        if count_key in details and not re.fullmatch(r"[0-9]{1,7}", count):
            raise ValueError(f"Enter a valid whole number for {sex} breeds received.")
        if count.isdecimal() and int(count) > 0:
            raw_tags = updated_details.get(tag_key, "")
            if isinstance(raw_tags, str):
                raw_tags = raw_tags.split(",")
            tags = [
                str(tag).strip().casefold()
                for tag in (raw_tags if isinstance(raw_tags, list) else [])
                if type(tag) in (str, int) and str(tag).strip() not in ("", "0")
            ]
            if len(tags) != int(count) or len(set(tags)) != len(tags):
                raise ValueError(f"Enter one distinct tag number for each {sex} breed received.")
    if "geography" in submitted:
        geo = submitted["geography"]
        if not isinstance(geo, dict):
            raise ValueError("Invalid farmer location.")
        fields, address = field_context(
            {**geo, "programme_id": context_fields["programme_id"]}, user
        )
        if county_user and not county_user.can_update_farmer_in(fields["county"]):
            raise ValueError(FARMER_COUNTY_DENIED)
        registration.county = fields["county"]
        registration.location = fields["location"]
        updated_details.update(address)
    if submit:
        proposal = FarmerUpdateRequest.objects.create(
            registration=registration, submitted_by=user, payload=payload
        )
        return {
            "status": "created",
            "farmer_id": farmer.pk,
            "national_id": farmer.national_id,
            "update_request_id": proposal.pk,
        }
    save_farmer_identity(farmer, person, identity, identity_changed)
    updated_details["updated_from"] = {
        "county": context_fields["county"],
        "location": context_fields["location"],
        **context,
    }
    registration.details = updated_details
    registration.save()
    programme_event(registration.programme_id, "farmer.updated", farmer.pk)


def update_fodder_farmer(payload, user, *, submit=False, submitted_by=None):
    if payload.keys() - {
        "field_context", "farmer_id", "fodder_group_id", "farmer_updated_at",
        "fodder_updated_at", "name", "gender", "national_id", "phone", "age", "geography",
    }:
        raise ValueError("Fodder updates are limited to farmer details. Group land size cannot be changed here.")
    fields, _ = field_context(payload.get("field_context"), user)
    farmer_id, group_id = payload.get("farmer_id"), payload.get("fodder_group_id")
    if type(farmer_id) is not int or type(group_id) is not int:
        raise ValueError("Select a fodder farmer and group.")
    person = person_fields(payload, partial=True)
    identity = requested_national_id(payload)
    farmer = Farmer.objects.select_for_update().filter(pk=farmer_id).first()
    group = FodderGroup.objects.select_for_update().filter(
        pk=group_id, programme_id=fields["programme_id"]
    ).first()
    if not farmer or not group or not group.farmers.filter(pk=farmer_id).exists():
        raise ValueError("Fodder farmer is unavailable in this programme.")
    county_user = user if submit else submitted_by
    if county_user and not county_user.can_update_farmer_in(group.county):
        raise ValueError(FARMER_COUNTY_DENIED)

    for key, record in (("farmer_updated_at", farmer), ("fodder_updated_at", group)):
        version = payload.get(key)
        if not isinstance(version, str) or parse_datetime(version) != record.updated_at:
            raise ValueError("This fodder record changed. Search again before updating.")
    identity_changed = national_id_changed(
        farmer, identity, person.get("name", farmer.name), submit=submit
    )
    has_age = "age" in payload
    age = payload.get("age")
    if has_age and (type(age) is not int or not 0 <= age <= 130):
        raise ValueError("Enter a valid age for the fodder farmer.")
    address = {}
    if "geography" in payload:
        address = payload["geography"]
        if not isinstance(address, dict) or address.keys() != {"subcounty", "ward", "location"}:
            raise ValueError("Select a subcounty, ward, and location for the farmer.")
        address_fields, normalized = field_context(
            {**address, "county": group.county, "programme_id": group.programme_id}, user
        )
        address = {**normalized, "location": address_fields["location"].strip()}
    if not (person or identity_changed or has_age or address):
        raise ValueError("Change a farmer detail before submitting.")
    if submit:
        proposal = FarmerUpdateRequest.objects.create(
            fodder_group=group, fodder_farmer=farmer, submitted_by=user, payload=payload,
        )
        return {
            "status": "created", "farmer_id": farmer.pk, "update_request_id": proposal.pk,
        }

    save_farmer_identity(farmer, person, identity, identity_changed)
    if has_age or address:
        members = group.details.setdefault("members", [])
        member = group.member_details(farmer_id)
        if not member:
            member = {"farmer_id": farmer_id}
            members.append(member)
        if has_age:
            member["age"] = age
        if address:
            member["geography"] = address
        group.save(update_fields=["details", "updated_at"])
    programme_event(group.programme_id, "farmer.updated", farmer.pk)


@transaction.atomic
def review_farmer_update(request_id, reviewer, *, approve):
    if not reviewer.is_staff or not reviewer.has_perm("registry.change_farmerupdaterequest"):
        raise ValueError("Administrator permission is required.")
    proposal = FarmerUpdateRequest.objects.select_for_update().get(pk=request_id)
    allowed = scope(reviewer)
    target = proposal.registration or proposal.fodder_group
    if allowed is not None and target.programme_id not in allowed:
        raise ValueError("This update belongs to another programme.")
    if proposal.status != FarmerUpdateRequest.Status.PENDING:
        raise ValueError("This update has already been reviewed.")
    if approve:
        apply_update = update_fodder_farmer if proposal.fodder_group_id else update_farmer
        apply_update(proposal.payload, reviewer, submitted_by=proposal.submitted_by)
    proposal.status = (
        FarmerUpdateRequest.Status.APPROVED if approve else FarmerUpdateRequest.Status.REJECTED
    )
    proposal.reviewed_by = reviewer
    proposal.reviewed_at = timezone.now()
    proposal.save(update_fields=["status", "reviewed_by", "reviewed_at"])


def validate_goat_distribution(details):
    if "ageDistribution" not in details:
        return
    ages = details["ageDistribution"]
    goats = details.get("goats", {})
    if not isinstance(ages, dict) or not isinstance(goats, dict):
        raise ValueError("Invalid goat census or age distribution.")
    census = [goats.get("male", 0), goats.get("female", 0)]
    if ages.keys() - {"1-4", "5-8", "8+"} or any(
        type(value) is not int or value < 0 for value in [*census, *ages.values()]
    ):
        raise ValueError(
            "Enter whole numbers for the goat census and age distribution."
        )
    if sum(census) != sum(ages.values()):
        raise ValueError("Age distribution must match the total animal census.")


def registration_details(registration, fields):
    context_fields = ("subcounty", "ward")
    if not any(key in registration for key in (*context_fields, "details")):
        return {}
    details = registration.get("details", {})
    if (
        not isinstance(details, dict)
        or len(json.dumps(details, ensure_ascii=False)) > 12_000
    ):
        raise ValueError("Invalid registration details.")
    if not fields["county"] or not fields["location"]:
        raise ValueError("County and location are required in field settings.")
    details = dict(details)
    for key in context_fields:
        value = registration.get(key)
        if not isinstance(value, str) or not value.strip() or len(value.strip()) > 120:
            raise ValueError(f"A valid {key} is required in field settings.")
        details[key] = value.strip()
    return details


def register(farmer, fields, client_id, details, *, initial_details=None):
    registration, created = Registration.objects.get_or_create(
        farmer=farmer,
        programme_id=fields["programme_id"],
        date=fields["date"],
        defaults={
            "county": fields["county"],
            "location": fields["location"],
            "client_id": client_id,
            "details": {**(initial_details or {}), **details},
        },
    )
    promoted = registration.is_legacy_fodder and initial_details is not None
    if (details or promoted) and not created:
        updated_details = (
            {**(initial_details or {}), **details}
            if registration.is_legacy_fodder
            else {**registration.details, **details}
        )
        if "registeredAt" in registration.details:
            updated_details["registeredAt"] = registration.details["registeredAt"]
        changes = {
            "county": fields["county"],
            "location": fields["location"],
            "details": updated_details,
        }
        if promoted:
            changes.update(is_legacy_fodder=False, client_id=client_id)
        changed = [
            field
            for field, value in changes.items()
            if getattr(registration, field) != value
        ]
        if changed:
            for field in changed:
                setattr(registration, field, changes[field])
            registration.save(update_fields=[*changed, "updated_at"])
    return registration, created or promoted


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
