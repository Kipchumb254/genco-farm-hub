import csv
import json
from datetime import UTC, date, datetime
from io import StringIO

import pytest
from django.core.management import call_command

from registry.management.commands import import_offtakes
from registry.management.commands.import_offtakes import (
    source_date,
    source_goats,
    source_id,
    source_phone,
    timestamp,
)
from registry.models import (
    Farmer,
    FarmerIdHistory,
    FarmerIdSequence,
    ImportedFarmer,
    Offtake,
    Programme,
)
from registry.sync.resolvers import reserve_farmer_ids, sequential_farmer


@pytest.mark.parametrize(
    "raw", ["2026-09-13", "13 Sep 2026", "13 Sept 2026", "2026-09-13T00:00:00.000Z"]
)
def test_source_date_formats(raw):
    assert source_date(raw, None) == (date(2026, 9, 13), False)


def test_unavailable_date_uses_nairobi_midnight():
    instant = datetime(2026, 9, 12, 21, tzinfo=UTC)
    assert timestamp(int(instant.timestamp() * 1000)) == instant
    assert source_date("N/A", instant) == (date(2026, 9, 13), True)
    with pytest.raises(ValueError, match="invalid_date"):
        source_date("N/A", None)


@pytest.mark.parametrize(
    ("raw", "normalized", "reason"),
    [
        (" 0712345678 ", "0712345678", ""),
        ("712345678", "0712345678", ""),
        ("112345678", "0112345678", ""),
        ("254712345678", "0712345678", ""),
        ("+254112345678", "0112345678", ""),
        ("7.93E+08", "", "scientific_phone"),
        ("YES", "", "invalid_phone"),
        ("9", "", "invalid_phone"),
        ("", "", ""),
    ],
)
def test_phone_normalization(raw, normalized, reason):
    assert source_phone(raw) == (normalized, reason)


def test_source_id_preserves_historic_digits_and_detects_legacy_codes():
    assert source_id(" 003 ") == ("003", "")
    assert source_id("0123456789") == ("0123456789", "")
    assert source_id(" Gen-Emoj-UB1WPX ") == (None, "GEN-EMOJ-UB1WPX")
    assert source_id("N/A") == (None, "")
    with pytest.raises(ValueError, match="invalid_id"):
        source_id("HOW")


def test_goat_numbers_keep_the_current_json_shape():
    goats, total = source_goats(
        [{"live": "26.50", "carcass": "12", "price": "3100", "previewPrice": "3100.50"}]
    )
    assert goats == [
        {"live": 26.5, "carcass": 12, "price": 3100, "previewPrice": 3100.5}
    ]
    assert total == 3100


@pytest.mark.django_db
def test_bulk_and_single_allocations_share_the_existing_sequence():
    FarmerIdSequence.objects.create(pk=1, last_number=9998)
    assert reserve_farmer_ids(2) == ["GENC9999", "GENC10000"]
    assert sequential_farmer({"name": "Example Farmer"}).national_id == "GENC10001"
    assert reserve_farmer_ids(0) == []
    assert FarmerIdSequence.objects.get(pk=1).last_number == 10001


@pytest.mark.django_db
def test_import_preview_and_repeat_with_colliding_old_codes(tmp_path, monkeypatch):
    monkeypatch.setattr(import_offtakes, "BATCH_SIZE", 2)
    Programme.objects.create(name=" kpmd ")
    existing = Farmer.objects.create(name="Recorded Name", national_id="003")
    base = {
        "county": " Samburu ",
        "location": " Lerata ",
        "programme": "KPMD",
        "date": "13 Sept 2026",
        "username": " officer\r ",
        "goats": [{"live": "24", "carcass": "12", "price": "3000"}],
        "totalGoats": "1",
        "totalPrice": "3000",
    }
    records = {
        "last": {
            **base,
            "createdAt": 6000,
            "idNumber": "003",
            "name": "Different Name",
            "phone": "712345678",
        },
        "duplicate": {
            **base,
            "createdAt": 4000,
            "idNumber": "GEN-FARM-A",
            "name": "First Farmer",
        },
        "other": {
            **base,
            "createdAt": 2000,
            "idNumber": "GEN-FARM-A",
            "name": "Second Farmer",
            "phone": "712345678",
        },
        "first": {
            **base,
            "createdAt": 1000,
            "idNumber": "GEN-FARM-A",
            "name": " First   Farmer ",
            "phone": "712345678",
        },
        "phone_match": {
            **base,
            "createdAt": 3000,
            "date": "2026-09-14",
            "idNumber": "GEN-FARM-B",
            "name": "First Farmer",
            "phone": "+254712345678",
        },
        "different_goats": {
            **base,
            "createdAt": 5000,
            "idNumber": "GEN-FARM-A",
            "name": "First Farmer",
            "goats": [{"live": "25", "carcass": "12", "price": "3000"}],
        },
        "missing_programme": {
            **base,
            "createdAt": 7000,
            "programme": "RANGE",
            "name": "Outside Programme",
        },
        "test": {**base, "createdAt": 8000, "idNumber": "HOW", "name": "Testing how"},
    }
    source = tmp_path / "offtakes.json"
    source.write_text(json.dumps(records), encoding="utf-8")

    def run(report, **options):
        console = StringIO()
        call_command(
            "import_offtakes",
            file=source,
            report_dir=tmp_path / report,
            stdout=console,
            **options,
        )
        return console.getvalue()

    assert "imported: 5" in run("preview", dry_run=True)
    assert not Offtake.objects.exists()
    assert Farmer.objects.count() == 1
    assert not FarmerIdSequence.objects.exists()
    assert not ImportedFarmer.objects.exists()

    assert "imported: 5" in run("first-run")
    first = Offtake.objects.get(firebase_key="first")
    other = Offtake.objects.get(firebase_key="other")
    assert first.farmer.national_id == "GENC0001"
    assert other.farmer.national_id == "GENC0002"
    assert first.farmer_id == Offtake.objects.get(firebase_key="phone_match").farmer_id
    assert first.details["username"] == "officer"
    assert first.goats[0]["live"] == 24
    assert FarmerIdHistory.objects.filter(old_id="GEN-FARM-A").count() == 2
    assert ImportedFarmer.objects.get(firebase_key="first").farmer_id == first.farmer_id
    existing.refresh_from_db()
    assert existing.name == "Recorded Name"
    assert existing.phone == "0712345678"
    with (tmp_path / "first-run" / "skipped.csv").open(
        encoding="utf-8-sig", newline=""
    ) as report:
        assert {row["reason"] for row in csv.DictReader(report)} == {
            "duplicate_submission",
            "programme_missing",
            "test_record",
        }
    assert "imported: 0" in run("repeat")
    assert Offtake.objects.count() == 5
    assert FarmerIdSequence.objects.get(pk=1).last_number == 2
