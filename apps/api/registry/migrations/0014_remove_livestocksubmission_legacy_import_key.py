from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("registry", "0013_remove_legacy_import_fields")]

    operations = [
        migrations.RemoveField(model_name="livestocksubmission", name="firebase_key"),
    ]
