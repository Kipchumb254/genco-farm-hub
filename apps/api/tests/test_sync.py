from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.db import close_old_connections, connection
from rest_framework.test import APIClient

from registry.models import (
    Farmer,
    FarmerIdHistory,
    Offtake,
    Programme,
    Registration,
    SyncReceipt,
)
from registry.sync.resolvers import promote_national_id, resolve_farmer
from registry.sync.services import process_batch

pytestmark = pytest.mark.django_db(transaction=True)


def user_for(programme, username="fictional-agent"):
    user = get_user_model().objects.create_user(username, password="fake-test-password")
    user.programmes.add(programme)
    return user


def farmer_op(programme, identity="00001111", **values):
    return {
        "client_id": uuid4(),
        "type": "farmer.upsert",
        "payload": {
            "national_id": identity,
            "name": "Example Farmer",
            "phone": "",
            **values,
            "registration": {"programme_id": programme.pk, "date": "2024-01-02"},
        },
    }


def test_replays_and_duplicate_national_id():
    programme = Programme.objects.create(name="TEST")
    user = user_for(programme)
    device = uuid4()
    operations = [farmer_op(programme), farmer_op(programme)]
    first = process_batch(user, device, operations)
    assert [r["status"] for r in first] == ["created", "matched_existing"]
    assert [r["status"] for r in process_batch(user, device, operations)] == [
        "duplicate_replay"
    ] * 2
    assert Farmer.objects.count() == Registration.objects.count() == 1
    assert SyncReceipt.objects.count() == 2


def test_generated_and_phone_name_match():
    programme = Programme.objects.create(name="TEST")
    user = user_for(programme)
    first, second, third = process_batch(
        user,
        uuid4(),
        [
            farmer_op(programme, None, phone="+254 700 000 001"),
            farmer_op(programme, "N/A", phone="0700 000 001", name="Example Other"),
            farmer_op(programme, None, phone="0700000001", name="Different Person"),
        ],
    )
    assert first["national_id"].startswith("GEN-")
    assert second["farmer_id"] == first["farmer_id"]
    assert second["matched_by"] == "phone_name"
    assert third["farmer_id"] != first["farmer_id"]


def test_promote_and_merge():
    programme = Programme.objects.create(name="TEST")
    user = user_for(programme)
    generated = farmer_op(programme, None)
    purchase = {
        "client_id": uuid4(),
        "type": "offtake.create",
        "payload": {
            "programme_id": programme.pk,
            "farmer_ref": {"client_id": str(generated["client_id"])},
            "goats": [{}],
        },
    }
    source_result, purchase_result, target_result = process_batch(
        user,
        uuid4(),
        [
            generated,
            purchase,
            farmer_op(programme),
        ],
    )
    assert purchase_result["status"] == "created"
    source = Farmer.objects.get(pk=source_result["farmer_id"])
    target = promote_national_id(source, "00001111")
    assert target.pk == target_result["farmer_id"]
    assert Offtake.objects.get().farmer_id == target.pk
    assert FarmerIdHistory.objects.get().old_id == source_result["national_id"]
    another, *_ = resolve_farmer({"name": "Synthetic Name"})
    assert promote_national_id(another, "00002222").id_is_generated is False


def test_scoped_read_and_etags(
    django_assert_num_queries, django_assert_max_num_queries
):
    first = Programme.objects.create(name="TEST A")
    second = Programme.objects.create(name="TEST B")
    alice = user_for(first)
    bob = user_for(second, "fake-bob")
    process_batch(alice, uuid4(), [farmer_op(first)])
    process_batch(bob, uuid4(), [farmer_op(second, "00003333")])
    client = APIClient()
    token = client.post(
        "/api/auth/token/",
        {"username": alice.username, "password": "fake-test-password"},
    ).json()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token['access']}")
    assert client.get("/api/auth/me/").status_code == 200
    with django_assert_max_num_queries(2):
        response = client.get("/api/v1/farmers/")
    assert len(response.json()["results"]) == 1
    farmer_id = response.json()["results"][0]["id"]
    tag = response["ETag"]
    with django_assert_max_num_queries(1):
        assert client.get(f"/api/v1/farmers/{farmer_id}/").status_code == 200
    reference = client.get("/api/v1/reference/")
    with django_assert_num_queries(0):
        for path, etag in [
            ("/api/v1/farmers/", tag),
            ("/api/v1/reference/", reference["ETag"]),
        ]:
            cached = client.get(path, HTTP_IF_NONE_MATCH=etag)
            assert cached.status_code == 304
            assert cached.content == b""
    process_batch(bob, uuid4(), [farmer_op(second, "00004444")])
    assert client.get("/api/v1/farmers/", HTTP_IF_NONE_MATCH=tag).status_code == 304
    client.force_authenticate(bob)
    assert client.get("/api/v1/farmers/", HTTP_IF_NONE_MATCH=tag).status_code == 200
    assert client.get(f"/api/v1/farmers/{farmer_id}/").status_code == 404


def test_two_devices():
    if connection.vendor != "postgresql":
        pytest.skip("Concurrent writes require PostgreSQL.")
    programme = Programme.objects.create(name="TEST")
    user = user_for(programme)

    def run(index):
        close_old_connections()
        try:
            account = get_user_model().objects.get(pk=user.pk)
            return process_batch(account, uuid4(), [farmer_op(programme)])[0]["status"]
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(run, range(2))) == ["created", "matched_existing"]
    assert Farmer.objects.count() == 1


def test_invalid_operation_does_not_reject_batch():
    programme = Programme.objects.create(name="TEST")
    user = user_for(programme)
    client = APIClient()
    client.force_authenticate(user)
    good_operation = farmer_op(programme)
    response = client.post(
        "/api/v1/sync/",
        {
            "device_id": uuid4(),
            "operations": [
                {"client_id": "invalid", "type": "farmer.upsert", "payload": {}},
                good_operation,
            ],
        },
        format="json",
    )
    assert response.status_code == 200
    assert [row["status"] for row in response.json()["results"]] == [
        "rejected",
        "created",
    ]
