from django.db import migrations, models


def convert_blank_emails_to_null(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    User.objects.filter(email="").update(email=None)


class Migration(migrations.Migration):
    dependencies = [("accounts", "0003_assigned_counties")]

    operations = [
        migrations.RunPython(convert_blank_emails_to_null, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="user",
            name="email",
            field=models.EmailField(
                "email address", blank=True, max_length=254, null=True, unique=True
            ),
        ),
    ]
