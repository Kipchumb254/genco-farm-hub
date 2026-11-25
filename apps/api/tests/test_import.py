import json

import pytest
from django.core.management import call_command

from registry.models import Farmer, ImportedFarmer, Offtake, Registration


@pytest.mark.django_db
def test_firebase_import_is_idempotent(tmp_path):
    source = tmp_path / "fake.json"
    source.write_text(
        json.dumps(
            {
                "farmers": {
                    "fake": {
                        "name": "Test Farmer",
                        "idNumber": "00001111",
                        "programme": " TEST ",
                        "registrationDate": "12 November 2024",
                    },
                    "fake-missing-id": {
                        "name": "Example Farmer",
                        "idNumber": "N/A",
                        "programme": "TEST",
                        "registrationDate": "12-Jun-24",
                    },
                },
                "offtakes": {
                    "fake-purchase": {
                        "name": "Legacy Farmer",
                        "idNumber": "GEN-FARM-FAKE",
                        "programme": "TEST",
                        "date": "2024-12-01",
                        "goats": [],
                    },
                },
            }
        ),
        encoding="utf-8",
    )
    call_command("import_firebase", source, dry_run=True)
    assert not Farmer.objects.exists()
    call_command("import_firebase", source)
    call_command("import_firebase", source)
    assert Farmer.objects.count() == Registration.objects.count() == 3
    assert ImportedFarmer.objects.count() == 2
    assert Offtake.objects.get().farmer.national_id == "GEN-FARM-FAKE"
    assert (
        Farmer.objects.exclude(national_id="GEN-FARM-FAKE")
        .filter(national_id__startswith="GEN-")
        .count()
        == 1
    )
