from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from registry.models import LivestockOrder, LivestockSubmission, Programme

pytestmark = pytest.mark.django_db


def test_admin_orders_officer_availability_and_tracking():
    programmes = Programme.objects
    programme = programmes.create(name="Order programme")
    other_programme = programmes.create(name="Outside programme")
    users = get_user_model().objects
    admin = users.create_user("orders-admin", role="admin")
    first = users.create_user("first-officer")
    second = users.create_user("second-officer")
    outsider = users.create_user("outside-officer")
    first.programmes.add(programme)
    second.programmes.add(programme)
    outsider.programmes.add(other_programme)
    client = APIClient()
    root = "/api/v1/orders/"
    request = {
        "client_id": uuid4(),
        "programme": programme.pk,
        "animal": "goat",
        "quantity": 500,
    }
    client.force_authenticate(first)
    assert client.post(root, request, format="json").status_code == 403

    client.force_authenticate(admin)
    assert client.get("/api/auth/me/").data["can_manage_orders"] is True
    original = client.post(root, request, format="json")
    assert original.status_code == 201
    order_id = original.data["id"]
    assert client.post(root, request, format="json").data["id"] == order_id
    assert LivestockOrder.objects.count() == 1

    def report(amount, selected=None, assignment=programme, animal=None):
        return {
            "client_id": uuid4(),
            "field_context": {
                "programme_id": assignment.pk,
                "county": "Samburu",
                "subcounty": "Samburu East",
                "ward": "Waso",
                "location": "Lerata",
                "date": "2026-12-02",
            },
            "quantity": amount,
            **({"order": selected} if selected else {"animal": animal}),
        }

    client.force_authenticate(outsider)
    assert client.get(root).data["results"] == []
    assert (
        client.post(
            root + "submissions/", report(20, order_id, other_programme), format="json"
        ).status_code
        == 404
    )

    client.force_authenticate(first)
    contribution = report(100, order_id)
    received = client.post(root + "submissions/", contribution, format="json")
    assert received.status_code == 201
    assert (
        client.post(root + "submissions/", contribution, format="json").status_code
        == 200
    )
    assert LivestockOrder.objects.get().remaining == 400

    client.force_authenticate(second)
    assert client.get(root).data["results"][0]["remaining"] == 400
    assert client.get(root + "submissions/").data["results"] == []
    assert (
        client.post(
            root + "submissions/", report(401, order_id), format="json"
        ).status_code
        == 409
    )
    assert (
        client.post(
            root + "submissions/", report(30, animal="cattle"), format="json"
        ).status_code
        == 201
    )
    assert LivestockOrder.objects.get().remaining == 400
    assert client.get(root + "submissions/?all=1").status_code == 403
    feedback = root + f"submissions/{received.data['id']}/feedback/"
    assert (
        client.patch(feedback, {"feedback": "Forged"}, format="json").status_code == 403
    )

    client.force_authenticate(admin)
    submissions = client.get(root + "submissions/?all=1").data["results"]
    assert {row["officer_name"] for row in submissions} == {
        "first-officer",
        "second-officer",
    }
    assert submissions[0]["county"] == "Samburu"
    assert (
        client.patch(
            feedback, {"feedback": "Availability confirmed"}, format="json"
        ).status_code
        == 200
    )
    client.force_authenticate(first)
    assert (
        client.get(root + "submissions/").data["results"][0]["feedback"]
        == "Availability confirmed"
    )
    assert (
        client.post(
            root + "submissions/", report(400, order_id), format="json"
        ).status_code
        == 201
    )
    assert client.get(root).data["results"] == []
    assert LivestockOrder.objects.get().remaining == 0
    assert LivestockSubmission.objects.filter(order_id=order_id).count() == 2
