from django.conf import settings
from django.db import models


class Programme(models.Model):
    name = models.CharField(max_length=100, unique=True)

    def __str__(self):
        return self.name


class Reference(models.Model):
    kind = models.CharField(max_length=30)
    name = models.CharField(max_length=150)
    parent = models.CharField(max_length=200, blank=True)
    programme = models.ForeignKey(
        Programme, null=True, blank=True, on_delete=models.CASCADE
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["kind", "name", "parent"], name="unique_reference"
            )
        ]


class Farmer(models.Model):
    national_id = models.CharField(max_length=20, unique=True)
    id_is_generated = models.BooleanField(default=False)
    name = models.CharField(max_length=200)
    gender = models.CharField(max_length=20, blank=True)
    phone = models.CharField(max_length=24, blank=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True, db_index=True)

    def __str__(self):
        return self.name


class FarmerIdHistory(models.Model):
    farmer = models.ForeignKey(Farmer, on_delete=models.CASCADE)
    old_id = models.CharField(max_length=20, db_index=True)
    changed_at = models.DateTimeField(auto_now_add=True)


class ImportedFarmer(models.Model):
    firebase_key = models.CharField(max_length=255, unique=True)
    farmer = models.ForeignKey(Farmer, on_delete=models.CASCADE)


class Event(models.Model):
    programme = models.ForeignKey(Programme, on_delete=models.PROTECT)
    county = models.CharField(max_length=120, blank=True)
    location = models.CharField(max_length=150, blank=True)
    date = models.DateField()
    client_id = models.UUIDField(unique=True, null=True, blank=True)
    firebase_key = models.CharField(max_length=255, unique=True, null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        abstract = True
        indexes = [
            models.Index(fields=["programme", "updated_at"], name="%(class)s_prog_upd"),
            models.Index(fields=["location", "date"], name="%(class)s_loc_date"),
        ]


class Registration(Event):
    farmer = models.ForeignKey(
        Farmer, on_delete=models.CASCADE, related_name="registrations"
    )

    class Meta(Event.Meta):
        constraints = [
            models.UniqueConstraint(
                fields=["farmer", "programme", "date"], name="unique_registration"
            )
        ]


class Offtake(Event):
    farmer = models.ForeignKey(Farmer, on_delete=models.CASCADE)
    goats = models.JSONField(default=list, blank=True)


class AnimalHealthActivity(Event):
    farmers = models.ManyToManyField(Farmer, blank=True)


class FodderGroup(Event):
    farmers = models.ManyToManyField(Farmer, blank=True)


class Attendance(Event):
    farmer = models.ForeignKey(Farmer, on_delete=models.CASCADE)


class DeletedRecord(models.Model):
    farmer_id = models.PositiveBigIntegerField()
    programme_id = models.PositiveBigIntegerField(null=True)
    deleted_at = models.DateTimeField(auto_now_add=True, db_index=True)


class SyncReceipt(models.Model):
    client_id = models.UUIDField(unique=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    device_id = models.UUIDField()
    response_json = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
