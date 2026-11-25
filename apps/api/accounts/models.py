from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    class Role(models.TextChoices):
        ADMIN = "admin", "Admin"
        FIELD = "field_officer", "Field officer"
        PROJECT = "project_officer", "Project officer"
        HR = "hr", "HR"
        FINANCE = "finance", "Finance"
        EXECUTIVE = "executive", "Executive"

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.FIELD)
    phone = models.CharField(max_length=24, blank=True)
    programmes = models.ManyToManyField("registry.Programme", blank=True)

    @property
    def global_programmes(self):
        return self.is_superuser or self.role in {self.Role.ADMIN, self.Role.EXECUTIVE}
