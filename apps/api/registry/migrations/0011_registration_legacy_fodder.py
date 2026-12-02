from django.db import migrations, models


def mark_fodder_placeholders(apps, schema_editor):
    Registration = apps.get_model("registry", "Registration")
    Membership = apps.get_model("registry", "FodderGroup").farmers.through
    db = schema_editor.connection.alias
    candidates = Registration.objects.using(db).filter(
        client_id__isnull=True, firebase_key__isnull=True
    )
    for row in candidates.iterator(chunk_size=1000):
        if not isinstance(row.details, dict) or row.details.keys() != {
            "age", "subcounty", "ward"
        }:
            continue
        if Membership.objects.using(db).filter(
            farmer_id=row.farmer_id,
            foddergroup__programme_id=row.programme_id,
            foddergroup__date=row.date,
            foddergroup__county=row.county,
            foddergroup__location=row.location,
            foddergroup__client_id__isnull=False,
        ).exists():
            candidates.filter(pk=row.pk).update(is_legacy_fodder=True)


class Migration(migrations.Migration):
    dependencies = [("registry", "0010_fodder_update_requests")]

    operations = [
        migrations.AddField(
            model_name="registration",
            name="is_legacy_fodder",
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(mark_fodder_placeholders, migrations.RunPython.noop),
    ]
