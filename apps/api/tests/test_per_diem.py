from decimal import Decimal
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from registry.models import PerDiemRequisition, Programme

pytestmark = pytest.mark.django_db(transaction=True)


def test_per_diem_uses_staff_details_and_accepts_multiple_costs_on_a_trip_day():
    programme = Programme.objects.create(name="Test programme")
    users = get_user_model().objects
    user = users.create_user(
        "officer", first_name="Field", last_name="Officer", phone="+254712345678"
    )
    user.programmes.add(programme)
    client = APIClient()
    client.force_authenticate(user=user)
    assert client.get("/api/auth/me/").data["phone"] == "+254712345678"

    device_id = uuid4()
    payload = {
        "field_context": {
            "programme_id": programme.pk,
            "county": "Samburu",
            "subcounty": "Samburu East",
            "ward": "Waso",
            "location": "Lerata",
            "date": "2026-12-02",
        },
        "end_date": "2026-12-03",
        "origin": "Lerata",
        "destination": "Isiolo",
        "purpose": "Field visit",
        "official_phone": "0700000000",
        "employee_name": "Untrusted name",
        "items": [
            {"date": "2026-12-02", "item": "Transport", "price": "2500"},
            {"date": "2026-12-02", "item": "Meals", "price": "750.50"},
        ],
    }

    def submit(item):
        response = client.post(
            "/api/v1/sync/",
            {"device_id": device_id, "operations": [item]},
            format="json",
        )
        assert response.status_code == 200
        return response.data["results"][0]

    operation = {"client_id": uuid4(), "type": "per_diem.create", "payload": payload}
    invalid = {
        **operation,
        "client_id": uuid4(),
        "payload": {
            **payload,
            "items": [{**payload["items"][0], "date": "2026-12-04"}],
        },
    }
    assert submit(invalid)["status"] == "rejected"
    result = submit(operation)
    assert result["status"] == "created"
    assert submit(operation)["status"] == "duplicate_replay"
    record = PerDiemRequisition.objects.get(pk=result["requisition_id"])
    assert record.employee_name == "Field Officer"
    assert record.official_phone == "0712345678"
    assert record.total == Decimal("3250.50")
    assert len(record.items) == 2
    assert client.get("/api/v1/per-diem/").data["results"][0]["id"] == record.pk
    other = users.create_user("other")
    other.programmes.add(programme)
    client.force_authenticate(user=other)
    assert client.get("/api/v1/per-diem/").data["results"] == []
    assert submit({**operation, "client_id": uuid4()})["status"] == "rejected"
