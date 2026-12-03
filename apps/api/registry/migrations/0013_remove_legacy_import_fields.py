from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("registry", "0012_dashboardrecord")]

    operations = [
        migrations.DeleteModel(name="ImportedFarmer"),
        *[
            migrations.RemoveField(model_name=model, name="firebase_key")
            for model in (
                "registration",
                "offtake",
                "animalhealthactivity",
                "foddergroup",
                "training",
                "perdiemrequisition",
                "fuelrequisition",
                "attendance",
            )
        ],
    ]
