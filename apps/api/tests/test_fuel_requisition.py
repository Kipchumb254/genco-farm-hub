from base64 import b64encode
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework.test import APIClient

from registry.models import FuelRequisition, Programme
from registry.sync.services import process_batch

pytestmark = pytest.mark.django_db(transaction=True)


def test_fuel_requisition_uses_account_phone_and_protects_receipt():
    users = get_user_model().objects
    officer = users.create_user("fuel-officer", phone="0712345678")
    programme = Programme.objects.create(name="Fuel programme")
    officer.programmes.add(programme)
    receipt = b"%PDF-1.4\n%%EOF"
    payload = {
        "field_context": {
            "programme_id": programme.pk,
            "county": "Samburu",
            "subcounty": "Samburu East",
            "ward": "Waso",
            "location": "Lerata",
        },
        "last_reading": 1200,
        "current_reading": 1230,
        "amount": "2500.50",
        "purpose": "Field visits",
        "official_phone": "0700000000",
        "receipt": b64encode(receipt).decode(),
    }
    device = uuid4()
    for invalid in (
        {"receipt": ""},
        {"receipt": "bm90IGEgcmVjZWlwdA=="},
        {"current_reading": 1000},
    ):
        operation = {
            "client_id": uuid4(),
            "type": "fuel.create",
            "payload": {**payload, **invalid},
        }
        assert process_batch(officer, device, [operation])[0]["status"] == "rejected"
    operation = {"client_id": uuid4(), "type": "fuel.create", "payload": payload}
    result = process_batch(officer, device, [operation])[0]
    assert result["status"] == "created"
    assert (
        process_batch(officer, device, [operation])[0]["status"] == "duplicate_replay"
    )
    row = FuelRequisition.objects.get(pk=result["requisition_id"])
    assert row.official_phone == officer.phone
    assert bytes(row.receipt) == receipt

    client = APIClient()
    url = reverse("admin:registry_fuelrequisition_receipt", args=[row.pk])
    client.force_login(users.create_user("unprivileged-staff", is_staff=True))
    assert client.get(url).status_code == 403
    client.force_login(
        users.create_superuser("receipt-admin", password="test-only-password")
    )
    response = client.get(url)
    assert response.status_code == 200
    assert response.content == receipt
    assert response.headers["Content-Disposition"].startswith("attachment;")
