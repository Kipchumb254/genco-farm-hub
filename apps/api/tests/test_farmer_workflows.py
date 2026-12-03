from importlib import import_module
from uuid import uuid4

import pytest
from django.apps import apps
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.db import connection
from django.test import Client
from django.urls import reverse
from rest_framework.test import APIClient

from registry.models import (
    Farmer,
    FarmerIdHistory,
    FarmerUpdateRequest,
    FodderGroup,
    Offtake,
    Programme,
    Registration,
    Training,
)
from registry.sync.services import process_batch, review_farmer_update

pytestmark = pytest.mark.django_db(transaction=True)


def field_context(programme):
    return {
        "programme_id": programme.pk,
        "county": "Samburu",
        "subcounty": "Samburu East",
        "ward": "Waso",
        "location": "Lerata",
    }


def account(programme, name):
    user = get_user_model().objects.create_user(name)
    user.programmes.add(programme)
    return user


def test_fodder_enrollment_is_atomic_and_idempotent():
    programme = Programme.objects.create(name="TEST")
    user = account(programme, "fake-fodder-officer")
    members = [
        {
            "name": "Fictional One",
            "national_id": "00001111",
            "phone": "0700000001",
            "gender": "Female",
            "age": 31,
        },
        {
            "name": "Fictional Two",
            "national_id": None,
            "phone": "0700000002",
            "gender": "Male",
            "age": 45,
        },
    ]
    payload = {
        "name": "Example Fodder Group",
        "total_acres": "200.25",
        "model": "Sharing model",
        "field_context": field_context(programme),
        "members": members,
    }
    device_id = uuid4()
    duplicate = {
        "client_id": uuid4(),
        "type": "fodder.enroll",
        "payload": {**payload, "members": [members[1], members[1]]},
    }
    assert process_batch(user, device_id, [duplicate])[0]["status"] == "rejected"
    assert not Farmer.objects.exists()
    operation = {"client_id": uuid4(), "type": "fodder.enroll", "payload": payload}
    result = process_batch(user, device_id, [operation])[0]
    assert result["status"] == "created"
    group = FodderGroup.objects.get(pk=result["group_id"])
    assert group.farmers.count() == 2
    assert not Registration.objects.exists()
    assert group.details["total_acres"] == "200.25"
    assert group.details["model"] == "Sharing model"
    assert group.details["ward"] == "Waso"
    assert [member["age"] for member in group.details["members"]] == [31, 45]
    assert (
        process_batch(user, device_id, [operation])[0]["status"] == "duplicate_replay"
    )
    assert FodderGroup.objects.count() == 1

    dual_farmer = group.farmers.get(national_id="00001111")
    placeholder = Registration.objects.create(
        farmer=dual_farmer, programme=programme, date=group.date,
        county=group.county, location=group.location,
        details={"age": 31, "subcounty": "Samburu East", "ward": "Waso"},
    )
    migration = import_module("registry.migrations.0011_registration_legacy_fodder")
    with connection.schema_editor() as editor:
        migration.mark_fodder_placeholders(apps, editor)
    placeholder.refresh_from_db()
    assert placeholder.is_legacy_fodder

    livestock = Farmer.objects.create(name="Fictional Livestock", national_id="00002222")
    Registration.objects.create(farmer=livestock, programme=programme, date="2024-01-02")
    client = APIClient()
    client.force_authenticate(user)
    for farmer_type, expected in (
        ("fodder", {"Fictional One", "Fictional Two"}),
        ("livestock", {"Fictional Livestock"}),
    ):
        response = client.post(
            "/api/v1/farmers/search/",
            {"programme": programme.pk, "q": "Fictional", "farmer_type": farmer_type},
            format="json",
        )
        assert response.status_code == 200
        assert {
            row["farmer"]["name"] if farmer_type == "fodder" else row["name"]
            for row in response.json()
        } == expected

    dual = {
        "client_id": uuid4(),
        "type": "farmer.upsert",
        "payload": {
            "name": dual_farmer.name,
            "national_id": dual_farmer.national_id,
            "phone": dual_farmer.phone,
            "registration": {
                **field_context(programme), "date": group.date.isoformat(),
                "details": {"sheep": 2},
            },
        },
    }
    assert process_batch(user, device_id, [dual])[0]["status"] == "matched_existing"
    assert dual_farmer.registrations.get().details["sheep"] == 2
    placeholder.refresh_from_db()
    assert not placeholder.is_legacy_fodder
    assert placeholder.client_id == dual["client_id"]
    assert group.farmers.filter(pk=dual_farmer.pk).exists()
    [match] = client.post(
        "/api/v1/farmers/search/",
        {"programme": programme.pk, "q": dual_farmer.national_id, "exact_id": True},
        format="json",
    ).json()
    assert match["id"] == dual_farmer.pk


def test_imported_fodder_member_update_only_applies_after_admin_approval():
    programme = Programme.objects.create(name="Fodder")
    officer = account(programme, "fodder-officer")
    officer.assigned_counties = ["Samburu"]
    officer.save(update_fields=["assigned_counties"])
    farmer = Farmer.objects.create(
        name="Fictional Fodder Member", national_id="00003333", gender="Female"
    )
    group = FodderGroup.objects.create(
        programme=programme,
        county="Samburu",
        location="Lerata",
        date="2024-06-01",
        details={
            "landSize": "8.5",
            "totalAcresPasture": "4",
            "members": [{"farmer_id": farmer.pk, "age": 34}],
        },
    )
    group.farmers.add(farmer)
    client = APIClient()
    client.force_authenticate(officer)
    search = {"programme": programme.pk, "q": "00003333"}
    url = "/api/v1/farmers/fodder-search/"
    [match] = client.post(url, search, format="json").json()
    assert match["can_update"] is True
    assert match["fodder"]["total_acres"] == "8.5"
    assert match["fodder"]["age"] == "34"
    operation = {
        "client_id": uuid4(),
        "type": "fodder.update",
        "payload": {
            "farmer_id": farmer.pk,
            "fodder_group_id": match["fodder"]["id"],
            "farmer_updated_at": match["farmer"]["updated_at"],
            "fodder_updated_at": match["fodder"]["updated_at"],
            "field_context": field_context(programme),
            "name": "Fictional Revised Fodder Member",
            "age": 35,
            "geography": {"subcounty": "Samburu East", "ward": "Waso", "location": "Laresoro"},
        },
    }
    device = uuid4()
    land_size_update = {
        **operation, "client_id": uuid4(),
        "payload": {**operation["payload"], "total_acres": "10.25"},
    }
    assert process_batch(officer, device, [land_size_update])[0]["status"] == "rejected"
    rejected_officer = account(programme, "other-fodder-officer")
    assert process_batch(rejected_officer, device, [{**operation, "client_id": uuid4()}])[0]["status"] == "rejected"
    result = process_batch(officer, device, [operation])[0]
    assert result["status"] == "created"
    assert process_batch(officer, device, [operation])[0]["status"] == "duplicate_replay"
    farmer.refresh_from_db()
    group.refresh_from_db()
    assert group.land_size == "8.5"
    assert farmer.name == "Fictional Fodder Member"
    assert client.post(url, search, format="json").json()[0]["update_status"] == "pending"

    reviewer = get_user_model().objects.create_superuser("fodder-reviewer")
    admin_client = Client()
    admin_client.force_login(reviewer)
    count_url = reverse("admin:registry_farmerupdaterequest_pending_count")
    assert admin_client.get(count_url).json() == {"pending": 1}
    review_page = admin_client.get(reverse(
        "admin:registry_farmerupdaterequest_change", args=[result["update_request_id"]]
    ))
    assert b"Group land size (acres)" not in review_page.content
    approval = admin_client.post(
        reverse("admin:registry_farmerupdaterequest_changelist"),
        {"action": "approve_updates", "_selected_action": [result["update_request_id"]], "index": "0"},
    )
    assert approval.status_code == 302
    assert admin_client.get(count_url).json() == {"pending": 0}
    [approved] = client.post(url, search, format="json").json()
    assert approved["farmer"]["name"] == "Fictional Revised Fodder Member"
    assert approved["fodder"]["total_acres"] == "8.5"
    assert approved["fodder"]["age"] == "35"
    assert approved["fodder"]["subcounty"] == "Samburu East"
    assert approved["fodder"]["ward"] == "Waso"
    assert approved["fodder"]["location"] == "Laresoro"
    assert approved["update_status"] == "approved"
    group.refresh_from_db()
    assert group.details["landSize"] == "8.5"
    assert group.details["totalAcresPasture"] == "4"
    assert group.location == "Lerata"
    request_id = result["update_request_id"]
    request_delete = reverse("admin:registry_farmerupdaterequest_delete", args=[request_id])
    assert admin_client.get(request_delete).status_code == 403
    group_delete = reverse("admin:registry_foddergroup_delete", args=[group.pk])
    assert b'Yes, I' in admin_client.get(group_delete).content
    assert admin_client.post(group_delete, {"post": "yes"}).status_code == 302
    assert not FodderGroup.objects.filter(pk=group.pk).exists()
    assert not FarmerUpdateRequest.objects.filter(pk=request_id).exists()
    assert Farmer.objects.filter(pk=farmer.pk).exists()
    assert not Registration.objects.filter(farmer=farmer).exists()


def test_search_and_update_are_scoped_and_prevent_stale_edits():
    first = Programme.objects.create(name="TEST A")
    second = Programme.objects.create(name="TEST B")
    user = account(first, "fake-search-officer")
    other = account(second, "fake-other-officer")
    user.assigned_counties = ["samburu"]
    user.save(update_fields=["assigned_counties"])
    unassigned = account(first, "fake-isiolo-officer")
    unassigned.assigned_counties = ["Isiolo"]
    unassigned.save(update_fields=["assigned_counties"])
    farmer = Farmer.objects.create(
        name="Fictional Farmer", national_id="00001234", gender="F"
    )
    registration = Registration.objects.create(
        farmer=farmer,
        programme=first,
        county="Samburu",
        location="Lerata",
        date="2024-01-02",
        details={"ward": "Waso", "subcounty": "Samburu East", "sheep": 6},
    )
    client = APIClient()
    client.force_authenticate(user)
    for term in ("Fictional", "00001234"):
        response = client.post(
            "/api/v1/farmers/search/", {"programme": first.pk, "q": term}, format="json"
        )
        assert response.status_code == 200
        [row] = response.json()
        assert row["registration"]["id"] == registration.pk
        assert row["can_update"] is True
    payload = {
        "farmer_id": row["id"],
        "registration_id": registration.pk,
        "farmer_updated_at": row["updated_at"],
        "registration_updated_at": row["registration"]["updated_at"],
        "name": "Fictional Revised",
        "national_id": "00004321",
        "gender": "Female",
        "phone": "0700000001",
        "field_context": field_context(first),
        "registration": {
            "date": "2024-11-30",
            "details": {"sheep": 10},
            "geography": {
                "county": "Samburu",
                "subcounty": "Samburu East",
                "ward": "Waso",
                "location": "Laresoro",
            },
        },
    }
    operation = {"client_id": uuid4(), "type": "farmer.update", "payload": payload}
    client.force_authenticate(unassigned)
    response = client.post(
        "/api/v1/farmers/search/", {"programme": first.pk, "q": "Fictional"}, format="json"
    )
    assert response.json()[0]["can_update"] is False
    spoofed = {
        **operation,
        "client_id": uuid4(),
        "payload": {
            **payload,
            "field_context": {**payload["field_context"], "county": "Isiolo"},
        },
    }
    denied = process_batch(unassigned, uuid4(), [spoofed])[0]
    assert denied["status"] == "rejected"
    assert "Contact the administration" in denied["errors"][0]
    assert not FarmerUpdateRequest.objects.exists()
    assert (
        process_batch(other, uuid4(), [{**operation, "client_id": uuid4()}])[0][
            "status"
        ]
        == "rejected"
    )
    client.force_authenticate(other)
    assert (
        client.post(
            "/api/v1/farmers/search/",
            {"programme": first.pk, "q": "Fictional"},
            format="json",
        ).json()
        == []
    )
    device = uuid4()
    result = process_batch(user, device, [operation])[0]
    assert result["status"] == "created"
    proposal = FarmerUpdateRequest.objects.get(pk=result["update_request_id"])
    assert proposal.status == FarmerUpdateRequest.Status.PENDING
    assert process_batch(user, device, [operation])[0]["status"] == "duplicate_replay"
    farmer.refresh_from_db()
    registration.refresh_from_db()
    assert farmer.name == "Fictional Farmer"
    assert registration.details["sheep"] == 6
    client.force_authenticate(user)
    search = {"programme": first.pk, "q": "00001234"}
    response = client.post("/api/v1/farmers/search/", search, format="json")
    assert response.json()[0]["update_status"] == "pending"
    with pytest.raises(ValueError, match="Administrator permission"):
        review_farmer_update(proposal.pk, user, approve=True)
    reviewer = get_user_model().objects.create_superuser("farmer-reviewer")
    admin_client = Client()
    admin_client.force_login(reviewer)
    count_url = reverse("admin:registry_farmerupdaterequest_pending_count")
    assert admin_client.get(count_url).json() == {"pending": 1}
    dashboard = admin_client.get(reverse("admin:index"))
    assert b"farmer-update-notification" in dashboard.content
    review_page = admin_client.get(
        reverse("admin:registry_farmerupdaterequest_change", args=[proposal.pk])
    )
    assert b"<th>Current</th><th>Proposed</th>" in review_page.content
    assert b"Fictional Revised" in review_page.content
    sale = Offtake.objects.create(
        farmer=farmer, programme=first, date="2024-01-02",
        goats=[{"price": "810.50"}],
    )
    conflicting_farmer = Farmer.objects.create(
        name="Different Farmer", national_id="00004321",
    )
    conflicting_sale = Offtake.objects.create(
        farmer=conflicting_farmer, programme=first, date="2024-01-03",
        goats=[{"price": "950.25"}],
    )
    page = admin_client.get(
        reverse("admin:registry_farmerupdaterequest_change", args=[proposal.pk])
    )
    assert b"proposed ID and farmer name do not match" in page.content
    assert b"810.50" in page.content
    assert b"950.25" in page.content
    with pytest.raises(ValueError, match="proposed ID and farmer name do not match"):
        review_farmer_update(proposal.pk, reviewer, approve=True)
    proposal.refresh_from_db()
    assert proposal.status == FarmerUpdateRequest.Status.PENDING
    conflicting_sale.refresh_from_db()
    assert conflicting_sale.farmer_id == conflicting_farmer.pk
    conflicting_farmer.national_id = "00009999"
    conflicting_farmer.save(update_fields=["national_id"])
    other.is_staff = True
    other.save(update_fields=["is_staff"])
    scoped_admin = Client()
    scoped_admin.force_login(other)
    assert scoped_admin.get(count_url).status_code == 403
    other.user_permissions.add(Permission.objects.get(
        content_type__app_label="registry", codename="change_farmerupdaterequest"
    ))
    assert scoped_admin.get(count_url).json() == {"pending": 0}
    competing = process_batch(user, device, [{**operation, "client_id": uuid4()}])[0]
    assert admin_client.get(count_url).json() == {"pending": 2}
    response = admin_client.post(
        reverse("admin:registry_farmerupdaterequest_changelist"),
        {"action": "approve_updates", "_selected_action": [proposal.pk], "index": "0"},
    )
    assert response.status_code == 302
    assert admin_client.get(count_url).json() == {"pending": 1}
    proposal.refresh_from_db()
    assert proposal.status == FarmerUpdateRequest.Status.APPROVED
    assert proposal.reviewed_by == reviewer
    response = client.post(
        "/api/v1/farmers/search/", {**search, "q": "00004321"}, format="json"
    )
    assert response.json()[0]["update_status"] == "pending"
    with pytest.raises(ValueError, match="changed after"):
        review_farmer_update(competing["update_request_id"], reviewer, approve=True)
    review_farmer_update(competing["update_request_id"], reviewer, approve=False)
    assert admin_client.get(count_url).json() == {"pending": 0}
    response = client.post(
        "/api/v1/farmers/search/", {**search, "q": "00004321"}, format="json"
    )
    assert response.json()[0]["update_status"] == "rejected"
    registration.refresh_from_db()
    farmer.refresh_from_db()
    assert farmer.name == "Fictional Revised"
    assert farmer.national_id == "00004321"
    sale.refresh_from_db()
    assert sale.farmer.national_id == "00004321"
    assert sale.goats == [{"price": "810.50"}]
    assert FarmerIdHistory.objects.get(farmer=farmer).old_id == "00001234"
    assert registration.details["sheep"] == 10
    assert registration.date.isoformat() == "2024-01-02"
    assert registration.location == "Laresoro"
    assert registration.details["updated_from"]["location"] == "Lerata"
    stale = process_batch(user, uuid4(), [{**operation, "client_id": uuid4()}])[0]
    assert stale["status"] == "rejected"
    assert "changed after" in stale["errors"][0]
    partial_update = {
        "client_id": uuid4(),
        "type": "farmer.update",
        "payload": {
            "farmer_id": farmer.pk,
            "registration_id": registration.pk,
            "farmer_updated_at": farmer.updated_at.isoformat(),
            "registration_updated_at": registration.updated_at.isoformat(),
            "field_context": field_context(first),
            "registration": {"details": {"vaccinated": True}},
        },
    }
    health_request = process_batch(user, device, [partial_update])[0]
    assert health_request["status"] == "created"
    review_farmer_update(health_request["update_request_id"], reviewer, approve=True)
    registration.refresh_from_db()
    farmer.refresh_from_db()
    assert registration.details["vaccinated"] is True
    assert registration.details["sheep"] == 10
    assert registration.date.isoformat() == "2024-01-02"
    assert farmer.name == "Fictional Revised"

    breeding_update = {
        **partial_update["payload"],
        "farmer_updated_at": farmer.updated_at.isoformat(),
        "registration_updated_at": registration.updated_at.isoformat(),
        "registration": {"details": {"maleBreeds": 2, "tugNumberMale": "TAG-01"}},
    }
    missing_tag = process_batch(
        user, device, [{**partial_update, "client_id": uuid4(), "payload": breeding_update}]
    )[0]
    assert missing_tag["status"] == "rejected"
    assert "one distinct tag" in missing_tag["errors"][0]
    breeding_update["registration"]["details"]["tugNumberMale"] = "TAG-01, TAG-02"
    breeding_request = process_batch(
        user, device, [{**partial_update, "client_id": uuid4(), "payload": breeding_update}]
    )[0]
    assert breeding_request["status"] == "created"
    review_farmer_update(breeding_request["update_request_id"], reviewer, approve=True)
    registration.refresh_from_db()
    assert registration.details["maleBreeds"] == 2
    assert registration.details["tugNumberMale"] == "TAG-01, TAG-02"


def test_training_sync_saves_context_and_replays_without_duplicates():
    programme = Programme.objects.create(name="Training programme")
    user = account(programme, "training-officer")
    device_id = uuid4()
    payload = {
        "field_context": {**field_context(programme), "date": "2026-11-25"},
        "end_date": "2026-11-26",
        "topic": "  Pasture management  ",
        "male_farmers": 4,
        "female_farmers": 6,
        "youth_farmers": 3,
        "adult_farmers": 7,
    }
    operation = {"client_id": uuid4(), "type": "training.create", "payload": payload}
    result = process_batch(user, device_id, [operation])[0]
    assert result["status"] == "created"
    training = Training.objects.get(pk=result["training_id"])
    assert training.officer == user
    assert training.programme == programme
    assert training.details == {"subcounty": "Samburu East", "ward": "Waso"}
    assert training.location == "Lerata"
    assert training.total_farmers == 10
    assert training.topic == "Pasture management"
    assert (
        process_batch(user, device_id, [operation])[0]["status"] == "duplicate_replay"
    )
    for invalid in ({"adult_farmers": 6}, {"end_date": "2026-11-24"}):
        result = process_batch(
            user,
            device_id,
            [{**operation, "client_id": uuid4(), "payload": {**payload, **invalid}}],
        )[0]
        assert result["status"] == "rejected"
    assert Training.objects.count() == 1


def test_fodder_accepts_genco_id_and_missing_phones():
    programme = Programme.objects.create(name="FODDER")
    user = account(programme, "fake-fodder-agent")
    existing = Farmer.objects.create(
        name="Existing Member", national_id="GENC0042", id_is_generated=True
    )
    members = [
        {"name": "Existing Member", "national_id": "genc0042", "phone": "0",
         "gender": "Female", "age": 31},
        {"name": "New Member", "national_id": "0", "phone": "0",
         "gender": "Male", "age": 45},
    ]
    payload = {
        "total_acres": "20",
        "field_context": field_context(programme),
        "members": members,
    }
    operation = {"client_id": uuid4(), "type": "fodder.enroll", "payload": payload}
    result = process_batch(user, uuid4(), [operation])[0]
    group = FodderGroup.objects.get(pk=result["group_id"])
    assert group.farmers.filter(pk=existing.pk).exists()
    created = group.farmers.exclude(pk=existing.pk).get()
    assert created.national_id == "GENC0001"
    assert created.phone == ""
    assert group.details["name"] == ""
    assert group.details["growing_cycles"] == [{
        "land_preparation_date": "N/A",
        "planting_date": "N/A",
        "harvesting_date": "N/A",
        "yields": "N/A",
    }]
