from django.contrib.auth.models import AbstractUser
from django.core.exceptions import ValidationError
from django.db import models


def validate_assigned_counties(value):
    if not isinstance(value, list) or any(
        not isinstance(county, str) or not county.strip() or len(county) > 120
        for county in value
    ):
        raise ValidationError("Enter a list of county names.")


class User(AbstractUser):
    class Role(models.TextChoices):
        ADMIN = "admin", "Admin"
        FIELD = "field_officer", "Field officer"
        PROJECT = "project_officer", "Project officer"
        HR = "hr", "HR"
        FINANCE = "finance", "Finance"
        EXECUTIVE = "executive", "Executive"

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.FIELD)
    # Usernames remain internal identifiers for Django administration and
    # backwards compatibility. Interactive authentication uses email only.
    email = models.EmailField("email address", unique=True, null=True, blank=True)
    REQUIRED_FIELDS = ["email"]
    phone = models.CharField(max_length=24, blank=True)
    programmes = models.ManyToManyField("registry.Programme", blank=True)
    assigned_counties = models.JSONField(
        default=list,
        blank=True,
        null=True,
        validators=[validate_assigned_counties],
        help_text='Enter county names as a JSON list, for example ["Samburu", "Isiolo"].',
    )

    @property
    def global_programmes(self):
        return self.is_superuser or self.role in {self.Role.ADMIN, self.Role.EXECUTIVE}

    def save(self, *args, **kwargs):
        self.email = self.email.strip().casefold() if self.email else None
        return super().save(*args, **kwargs)

    def can_update_farmer_in(self, county):
        county = county.strip().casefold()
        return self.is_superuser or (
            bool(county)
            and any(assigned.strip().casefold() == county for assigned in (self.assigned_counties or []))
        )
