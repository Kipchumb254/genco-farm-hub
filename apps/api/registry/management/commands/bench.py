from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from registry.models import Farmer, Programme, Registration


class Command(BaseCommand):
    help = "Measure farmer API response sizes and queries on synthetic data."

    @transaction.atomic
    def handle(self, *args, **options):
        username = f"bench-{uuid4().hex}"
        user = get_user_model().objects.create_user(username)
        programme = Programme.objects.create(name=username)
        user.programmes.add(programme)
        farmer = Farmer.objects.create(
            national_id=f"BENCH-{uuid4().hex[:14]}", name="Synthetic benchmark"
        )
        Registration.objects.create(
            farmer=farmer, programme=programme, date="2024-01-01"
        )
        client = APIClient(HTTP_HOST="localhost")
        client.force_authenticate(user=user)
        path = "/api/v1/farmers/"

        def measure(label, **kwargs):
            with CaptureQueriesContext(connection) as queries:
                response = client.get(path, **kwargs)
            self.stdout.write(
                f"{label}: {response.status_code}, {len(response.content)} bytes, {len(queries)} queries"
            )
            return response

        first = measure("First full load")
        measure("Repeat load", HTTP_IF_NONE_MATCH=first["ETag"])
        farmer.name = "Synthetic benchmark revised"
        farmer.save()
        measure(
            "Delta after one change",
            data={"updated_since": first.json()["server_time"]},
        )
        transaction.set_rollback(True)
