import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from registry.models import Farmer, Programme, Registration

pytestmark = pytest.mark.django_db(transaction=True)


def test_delta_tombstone_empty_pull_and_gzip():
    programme = Programme.objects.create(name="TEST")
    user = get_user_model().objects.create_user("test-delta")
    user.programmes.add(programme)
    for index in range(20):
        farmer = Farmer.objects.create(
            national_id=f"0000{index:04d}", name=f"Test Record {index:03d}"
        )
        Registration.objects.create(
            farmer=farmer, programme=programme, date="2024-01-01"
        )

    client = APIClient()
    client.force_authenticate(user)
    full = client.get("/api/v1/farmers/")
    compressed = client.get("/api/v1/farmers/", HTTP_ACCEPT_ENCODING="gzip")
    assert compressed["Content-Encoding"] == "gzip"
    assert len(compressed.content) < len(full.content)

    farmer_id = farmer.pk
    watermark = full.json()["server_time"]
    farmer.delete()
    delta = client.get("/api/v1/farmers/", {"updated_since": watermark})
    assert delta.json()["deleted_ids"] == [farmer_id]
    assert delta.json()["results"] == []

    empty = client.get(
        "/api/v1/farmers/", {"updated_since": timezone.now().isoformat()}
    )
    assert empty.json()["results"] == []
    assert empty.json()["deleted_ids"] == []
    assert len(empty.content) < 200
