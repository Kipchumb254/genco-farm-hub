from django.contrib import admin

from .models import (
    AnimalHealthActivity,
    Attendance,
    Farmer,
    FarmerIdHistory,
    FodderGroup,
    Offtake,
    Programme,
    Reference,
    Registration,
)

admin.site.register(
    [
        Programme,
        Reference,
        Farmer,
        FarmerIdHistory,
        Registration,
        Offtake,
        AnimalHealthActivity,
        FodderGroup,
        Attendance,
    ]
)
