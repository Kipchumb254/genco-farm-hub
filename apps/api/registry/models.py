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


class FarmerIdSequence(models.Model):
    last_number = models.PositiveBigIntegerField(default=0)


class FarmerIdHistory(models.Model):
    farmer = models.ForeignKey(Farmer, on_delete=models.CASCADE)
    old_id = models.CharField(max_length=20, db_index=True)
    changed_at = models.DateTimeField(auto_now_add=True)


class Event(models.Model):
    programme = models.ForeignKey(Programme, on_delete=models.PROTECT)
    county = models.CharField(max_length=120, blank=True)
    location = models.CharField(max_length=150, blank=True)
    date = models.DateField()
    client_id = models.UUIDField(unique=True, null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        abstract = True
        indexes = [
            models.Index(fields=["programme", "updated_at"], name="%(class)s_prog_upd"),
            models.Index(fields=["location", "date"], name="%(class)s_loc_date"),
        ]


class Registration(Event):
    is_legacy_fodder = models.BooleanField(default=False)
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


class FarmerUpdateRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    registration = models.ForeignKey(Registration, null=True, blank=True, on_delete=models.CASCADE)
    fodder_group = models.ForeignKey("FodderGroup", null=True, blank=True, on_delete=models.CASCADE)
    fodder_farmer = models.ForeignKey(Farmer, null=True, blank=True, on_delete=models.CASCADE)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    payload = models.JSONField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+",
        null=True, blank=True,
    )

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(registration__isnull=False, fodder_group__isnull=True, fodder_farmer__isnull=True)
                    | models.Q(registration__isnull=True, fodder_group__isnull=False, fodder_farmer__isnull=False)
                ),
                name="farmer_update_request_has_one_target",
            )
        ]


class AnimalHealthActivity(Event):
    farmers = models.ManyToManyField(Farmer, blank=True)


class FodderGroup(Event):
    farmers = models.ManyToManyField(Farmer, blank=True)

    def __str__(self):
        return str(self.details.get("name") or f"Fodder group #{self.pk}")

    @property
    def land_size(self):
        return self.details.get("total_acres", self.details.get("landSize"))

    def member_details(self, farmer_id):
        return next(
            (member for member in self.details.get("members", [])
             if isinstance(member, dict) and member.get("farmer_id") == farmer_id),
            {},
        )

    def member_age(self, farmer_id):
        return self.member_details(farmer_id).get("age")

    def member_address(self, farmer_id):
        address = self.member_details(farmer_id).get("geography", {})
        return {
            key: address.get(key, default)
            for key, default in {
                "subcounty": self.details.get("subcounty", ""),
                "ward": self.details.get("ward", ""),
                "location": self.location,
            }.items()
        }

    @staticmethod
    def new_growing_cycle():
        return {
            "land_preparation_date": "N/A",
            "planting_date": "N/A",
            "harvesting_date": "N/A",
            "yields": "N/A",
        }


class Training(Event):
    officer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    topic = models.CharField(max_length=250)
    end_date = models.DateField()
    male_farmers = models.PositiveIntegerField()
    female_farmers = models.PositiveIntegerField()
    youth_farmers = models.PositiveIntegerField()
    adult_farmers = models.PositiveIntegerField()

    @property
    def total_farmers(self):
        return self.male_farmers + self.female_farmers

    def __str__(self):
        return self.topic


class Requisition(Event):
    class Status(models.TextChoices):
        SUBMITTED = "submitted", "Submitted"
        APPROVED = "approved", "Approved"
        AUTHORIZED = "authorized", "Authorized"
        COMPLETED = "completed", "Completed"

    status = models.CharField(
        max_length=12, choices=Status.choices, default=Status.SUBMITTED, editable=False
    )
    workflow = models.JSONField(default=list, editable=False)

    class Meta(Event.Meta):
        abstract = True


class PerDiemRequisition(Requisition):
    employee = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    employee_name = models.CharField(max_length=305)
    official_phone = models.CharField(max_length=24)
    origin = models.CharField(max_length=150)
    destination = models.CharField(max_length=150)
    end_date = models.DateField()
    purpose = models.CharField(max_length=1000)
    items = models.JSONField(default=list)
    total = models.DecimalField(max_digits=18, decimal_places=2)

    def __str__(self):
        return f"{self.employee_name}: {self.origin} to {self.destination}"


class FuelRequisition(Requisition):
    employee = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    official_phone = models.CharField(max_length=24)
    last_reading = models.PositiveIntegerField()
    current_reading = models.PositiveIntegerField()
    amount = models.DecimalField(max_digits=11, decimal_places=2)
    purpose = models.CharField(max_length=1000)
    receipt = models.BinaryField()
    receipt_type = models.CharField(max_length=16)

    def __str__(self):
        return f"{self.employee} - {self.date}"


class AnimalType(models.TextChoices):
    GOAT = "goat", "Goats"
    SHEEP = "sheep", "Sheep"
    CATTLE = "cattle", "Cattle"


class LivestockOrder(models.Model):
    programme = models.ForeignKey(Programme, on_delete=models.PROTECT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    animal = models.CharField(max_length=6, choices=AnimalType.choices)
    quantity = models.PositiveIntegerField()
    remaining = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    client_id = models.UUIDField(unique=True, editable=False)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(quantity__gt=0, remaining__lte=models.F("quantity")),
                name="livestock_order_valid_balance",
            )
        ]

    def __str__(self):
        return f"Order #{self.pk} - {self.get_animal_display()}"


class LivestockSubmission(Event):
    officer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    order = models.ForeignKey(
        LivestockOrder, on_delete=models.PROTECT, null=True, blank=True
    )
    animal = models.CharField(max_length=6, choices=AnimalType.choices)
    quantity = models.PositiveIntegerField()
    feedback = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta(Event.Meta):
        constraints = [
            models.CheckConstraint(
                condition=models.Q(quantity__gt=0),
                name="livestock_submission_positive_quantity",
            ),
        ]


class OfftakePricing(models.Model):
    price_per_kg = models.DecimalField(max_digits=10, decimal_places=2)
    carcass_ratio = models.DecimalField(max_digits=5, decimal_places=2)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "offtake pricing"


class DashboardRecord(models.Model):
    """Flexible records used by the web dashboard's operational collections."""

    collection = models.CharField(max_length=80, db_index=True)
    data = models.JSONField(default=dict)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="dashboard_records",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at", "-pk")
        indexes = [
            models.Index(
                fields=("collection", "updated_at"),
                name="registry_da_collect_06c4f8_idx",
            )
        ]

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
