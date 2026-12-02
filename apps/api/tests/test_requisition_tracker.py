from datetime import date
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.urls import reverse
from rest_framework.test import APIClient

from registry.models import FuelRequisition, PerDiemRequisition, Programme, Requisition

pytestmark = pytest.mark.django_db


def test_requisition_tracking_is_private_and_roles_advance_in_order():
    users = get_user_model().objects
    programme = Programme.objects.create(name="Track")
    elsewhere = Programme.objects.create(name="Other programme")
    owner = users.create_user("track-owner")
    other = users.create_user("track-other")
    event_date = date(2026, 12, 2)

    def per_diem(employee, assignment):
        return PerDiemRequisition.objects.create(
            employee=employee,
            employee_name=employee.username,
            official_phone="0712345678",
            programme=assignment,
            date=event_date,
            end_date=event_date,
            origin="A",
            destination="B",
            purpose="Trip",
            total=Decimal("500.50"),
        )

    record = per_diem(owner, programme)
    outside = per_diem(other, elsewhere)
    fuel = FuelRequisition.objects.create(
        employee=owner,
        official_phone="0712345678",
        programme=programme,
        date=event_date,
        purpose="Fuel",
        last_reading=10,
        current_reading=20,
        amount=Decimal("300"),
        receipt=b"%PDF-",
        receipt_type="application/pdf",
    )
    client = APIClient()

    def track(user):
        client.force_authenticate(user)
        response = client.get("/api/v1/requisitions/")
        client.force_authenticate(None)
        assert response.status_code == 200
        return response.data["results"]

    assert client.get("/api/v1/requisitions/").status_code == 401
    owned = {row["request_kind"]: row for row in track(owner)}
    assert set(owned) == {"per_diem", "fuel"}
    assert owned["per_diem"]["request_amount"] == "500.50"
    assert owned["fuel"]["id"] == fuel.pk
    assert all(row["status"] == "submitted" for row in owned.values())
    assert [row["id"] for row in track(other)] == [outside.pk]

    permission = Permission.objects.get(codename="change_perdiemrequisition")

    def action(role, name, ids):
        staff = users.create_user(
            f"staff-{role}-{users.count()}", is_staff=True, role=role
        )
        staff.programmes.add(programme)
        staff.user_permissions.add(permission)
        client.force_login(staff)
        return client.post(
            reverse("admin:registry_perdiemrequisition_changelist"),
            {"action": name, "_selected_action": ids, "index": 0},
        )

    action("hr", "authorize", [record.pk])
    action("field_officer", "approve", [record.pk])
    record.refresh_from_db()
    assert record.status == Requisition.Status.SUBMITTED

    assert (
        action("project_officer", "approve", [record.pk, outside.pk]).status_code == 302
    )
    record.refresh_from_db()
    outside.refresh_from_db()
    assert record.status == Requisition.Status.APPROVED
    assert outside.status == Requisition.Status.SUBMITTED
    action("finance", "complete", [record.pk])
    record.refresh_from_db()
    assert record.status == Requisition.Status.APPROVED

    action("hr", "authorize", [record.pk])
    record.refresh_from_db()
    assert record.status == Requisition.Status.AUTHORIZED
    action("finance", "complete", [record.pk])
    record.refresh_from_db()
    assert record.status == Requisition.Status.COMPLETED
    assert [event["status"] for event in record.workflow] == [
        "approved",
        "authorized",
        "completed",
    ]
    assert (
        next(row for row in track(owner) if row["request_kind"] == "per_diem")["status"]
        == "completed"
    )
