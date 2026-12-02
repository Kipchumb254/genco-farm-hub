from datetime import date
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from registry import progress
from registry.models import (
    Farmer,
    FodderGroup,
    Offtake,
    Programme,
    Registration,
    SyncReceipt,
    Training,
)


@pytest.mark.django_db
def test_monthly_progress_is_private_and_uses_current_month(monkeypatch):
    monkeypatch.setattr(progress.timezone, "localdate", lambda: date(2026, 12, 30))
    users = get_user_model()
    officer = users.objects.create_user("progress-officer")
    another = users.objects.create_user("other-progress-officer", role="admin")
    programme = Programme.objects.create(name="Progress programme")
    female = Farmer.objects.create(
        name="Example Female", gender="F", national_id="00004111"
    )
    male = Farmer.objects.create(
        name="Example Male", gender="Male", national_id="00004112"
    )
    other = Farmer.objects.create(name="Example Other", national_id="00004113")

    def receipt(user):
        return SyncReceipt.objects.create(
            client_id=uuid4(), device_id=uuid4(), user=user
        ).client_id

    def registration(user, farmer, day):
        Registration.objects.create(
            farmer=farmer,
            programme=programme,
            date=day,
            client_id=receipt(user),
            county="Samburu" if user == officer else "Isiolo",
            location="Lerata" if user == officer else "Other officer’s location",
        )

    registration(officer, female, "2026-12-08")
    registration(officer, female, "2026-12-15")
    registration(officer, male, "2026-12-29")
    registration(officer, other, "2026-11-30")
    registration(officer, other, "2026-12-31")
    registration(another, other, "2026-12-02")
    group = FodderGroup.objects.create(
        programme=programme,
        date="2026-12-03",
        client_id=receipt(officer),
        county="Samburu",
        location="Waso",
    )
    group.farmers.add(female)
    for user, start, attendance in (
        (officer, "2026-12-01", 3),
        (another, "2026-12-02", 10),
        (officer, "2026-11-30", 8),
    ):
        Training.objects.create(
            programme=programme,
            officer=user,
            date=start,
            end_date=start,
            topic="Example",
            county="Samburu",
            location="Training location",
            male_farmers=attendance,
            female_farmers=attendance,
            youth_farmers=0,
            adult_farmers=attendance * 2,
        )
    Offtake.objects.create(
        programme=programme,
        farmer=male,
        date="2026-12-30",
        county="Samburu",
        location="Purchase location",
        details={"created_by_id": officer.pk},
    )

    client = APIClient()
    url = "/api/v1/monthly-progress/"
    assert client.get(url).status_code == 401
    client.force_authenticate(officer)
    result = client.get(url).json()
    counts = result["registrations"]
    assert result["as_of"] == "2026-12-30"
    assert (counts["female"], counts["male"], counts["other"]) == (1, 1, 0)
    assert counts["weekly"] == [1, 0, 0, 1]
    assert len(counts["daily"]) == 31
    assert counts["daily"][2] == counts["daily"][28] == 1
    assert sum(counts["daily"]) == 2
    assert result["training"] == {"sessions": 1, "female": 3, "male": 3}
    assert {
        row["location"]: row["count"] for row in result["registration_locations"]
    } == {
        "Waso": 1,
        "Lerata": 1,
    }
    assert [row["location"] for row in result["recent_locations"]] == [
        "Purchase location",
        "Lerata",
        "Waso",
        "Training location",
    ]
    client.force_authenticate(another)
    own = client.get(url).json()
    assert own["registrations"]["other"] == 1
    assert own["registrations"]["female"] == 0
    assert own["training"] == {"sessions": 1, "female": 10, "male": 10}
