from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import User


@admin.register(User)
class GencoUserAdmin(UserAdmin):
    fieldsets = (
        *UserAdmin.fieldsets,
        ("Genco", {"fields": ("role", "phone", "programmes", "assigned_counties")}),
    )
    add_fieldsets = (
        *UserAdmin.add_fieldsets,
        (
            "Genco",
            {"fields": ("email", "first_name", "last_name", "phone", "role", "programmes", "assigned_counties")},
        ),
    )
    filter_horizontal = (*UserAdmin.filter_horizontal, "programmes")
