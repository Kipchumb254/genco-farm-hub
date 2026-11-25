from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import User


@admin.register(User)
class GencoUserAdmin(UserAdmin):
    fieldsets = (
        *UserAdmin.fieldsets,
        ("Genco", {"fields": ("role", "phone", "programmes")}),
    )
    filter_horizontal = (*UserAdmin.filter_horizontal, "programmes")
