from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from django.urls import reverse
from django.utils import timezone

from registry.models import Farmer, Offtake, OfftakePricing, Programme, Registration


@pytest.mark.django_db
def test_offtake_pricing_is_published_in_web_admin_and_mobile_is_read_only():
    users = get_user_model().objects
    admin = users.create_user("pricing-admin", role="admin", is_staff=True)
    officer = users.create_user("pricing-officer", is_staff=True)
    client = APIClient()
    path = "/api/v1/offtake-pricing/"
    values = {"price_per_kg": "425.50", "carcass_ratio": "48.25"}

    add_url = reverse("admin:registry_offtakepricing_add")
    edit_url = reverse("admin:registry_offtakepricing_change", args=[1])
    client.force_authenticate(officer)
    assert client.get(path).status_code == 204
    assert client.patch(path, values, format="json").status_code == 405
    client.force_authenticate(admin)
    assert client.patch(path, values, format="json").status_code == 405
    client.force_authenticate(None)

    client.force_login(officer)
    assert client.get(add_url).status_code == 403
    client.force_login(admin)
    response = client.post(add_url, {**values, "carcass_ratio": "101"})
    assert response.status_code == 200
    assert "Enter a percentage" in response.content.decode()
    assert client.post(add_url, values).status_code == 302
    assert client.get(edit_url).status_code == 200
    assert client.get(add_url).status_code == 403

    client.force_authenticate(officer)
    response = client.get(path)
    assert response.status_code == 200
    assert response.data["price_per_kg"] == "425.50"
    assert response.data["carcass_ratio"] == "48.25"


@pytest.mark.django_db
def test_offtake_lookup_and_sync_use_configured_pricing():
    programme = Programme.objects.create(name="Offtake test")
    officer = get_user_model().objects.create_user("offtake-test-officer")
    officer.programmes.add(programme)
    farmer = Farmer.objects.create(name="Example Farmer", national_id="12345", gender="F")
    similar = Farmer.objects.create(name="Another Farmer", national_id="123456")
    for member in (farmer, similar):
        Registration.objects.create(
            farmer=member,
            programme=programme,
            date="2026-01-15",
            county="Samburu",
            location="Lerata",
        )
    OfftakePricing.objects.create(pk=1, price_per_kg="630.00", carcass_ratio="42.00")
    client = APIClient()
    client.force_authenticate(officer)
    lookup = client.post(
        "/api/v1/farmers/search/",
        {"programme": programme.pk, "q": "12345", "exact_id": True},
        format="json",
    )
    [match] = lookup.json()
    assert match["id"] == farmer.pk
    assert match["registration"]["location"] == "Lerata"
    pricing = client.get("/api/v1/offtake-pricing/").json()
    operation = {
        "client_id": str(uuid4()),
        "type": "offtake.create",
        "payload": {
            "programme_id": programme.pk,
            "animal_type": "Sheep",
            "county": "Samburu",
            "subcounty": "Samburu East",
            "ward": "Waso",
            "location": "Lerata",
            "created_by": "Untrusted client value",
            "farmer_ref": {"national_id": match["national_id"]},
            "pricing_updated_at": pricing["updated_at"],
            "goats": [{"live": "17", "price": 1}, {"live": "23"}],
        },
    }
    batch = {"device_id": str(uuid4()), "operations": [operation]}
    sync = "/api/v1/sync/"
    wrong_name = {
        **operation,
        "client_id": str(uuid4()),
        "payload": {**operation["payload"], "farmer_name": "Different Farmer"},
    }
    rejected = client.post(
        sync, {**batch, "operations": [wrong_name]}, format="json"
    ).json()["results"][0]
    assert rejected["status"] == "rejected"
    assert "farmer ID and name do not match" in rejected["errors"][0]
    assert not Offtake.objects.exists()
    operation["payload"]["farmer_name"] = farmer.name
    assert (
        client.post(sync, batch, format="json").json()["results"][0]["status"]
        == "created"
    )
    assert (
        client.post(sync, batch, format="json").json()["results"][0]["status"]
        == "duplicate_replay"
    )
    offtake = Offtake.objects.get()
    assert offtake.goats == [
        {"live": 17, "carcass": 7.14, "price": 4498.20},
        {"live": 23, "carcass": 9.66, "price": 6085.80},
    ]
    assert offtake.details["totalPrice"] == 10584
    assert (offtake.county, offtake.location) == ("Samburu", "Lerata")
    assert offtake.details["animal_type"] == "Sheep"
    assert offtake.details["subcounty"] == "Samburu East"
    assert offtake.details["ward"] == "Waso"
    assert offtake.details["created_by"] == officer.username
    assert offtake.details["created_by_id"] == officer.pk
    history_url = f"/api/v1/offtakes/?programme={programme.pk}"
    [history] = client.get(history_url).json()["results"]
    assert history["farmer_name"] == farmer.name
    assert history["farmer_gender"] == "F"
    assert history["submitted_at"] == offtake.details["submitted_at"]
    assert history["animal_type"] == "Sheep"
    assert history["goats"] == offtake.goats
    operation["client_id"] = str(uuid4())
    operation["payload"]["pricing_updated_at"] = "2025-01-01T00:00:00Z"
    stale = client.post(sync, batch, format="json").json()["results"][0]
    assert stale["status"] == "rejected"
    assert "pricing changed" in stale["errors"][0]
    assert Offtake.objects.count() == 1
    Offtake.objects.create(
        farmer=farmer,
        programme=programme,
        date=offtake.date,
        details={"submitted_at": (timezone.now() - timedelta(hours=49)).isoformat()},
    )
    assert [row["id"] for row in client.get(history_url).json()["results"]] == [offtake.pk]
    client.force_authenticate(get_user_model().objects.create_user("unassigned-officer"))
    assert client.get(history_url).json()["results"] == []
