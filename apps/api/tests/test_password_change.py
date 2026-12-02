import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient


@pytest.mark.django_db
def test_change_password_requires_current_password_and_applies_validators():
    users = get_user_model().objects
    user = users.create_user("profile-officer", password="Old-secret-creation-458!")
    client = APIClient()
    login = client.post(
        "/api/auth/token/",
        {"username": user.username, "password": "Old-secret-creation-458!"},
    )
    assert login.status_code == 200
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.data['access']}")
    assert client.get("/api/auth/me/").status_code == 200
    path = "/api/auth/password/"
    assert (
        client.post(
            path,
            {"current_password": "wrong", "new_password": "New-strong-password-982!"},
        ).status_code
        == 400
    )
    assert (
        client.post(
            path,
            {
                "current_password": "Old-secret-creation-458!",
                "new_password": "password",
            },
        ).status_code
        == 400
    )
    assert (
        client.post(
            path,
            {
                "current_password": "Old-secret-creation-458!",
                "new_password": "New-strong-password-982!",
            },
        ).status_code
        == 204
    )
    user.refresh_from_db()
    assert not user.check_password("Old-secret-creation-458!")
    assert user.check_password("New-strong-password-982!")
    client.credentials()
    assert (
        client.post(
            "/api/auth/token/",
            {"username": user.username, "password": "New-strong-password-982!"},
        ).status_code
        == 200
    )
