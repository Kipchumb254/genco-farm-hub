from decimal import Decimal

from django import forms

from django.contrib import admin, messages
from django.core.exceptions import PermissionDenied
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import Http404, HttpResponse, JsonResponse
from django.urls import path, reverse
from django.utils.html import format_html, format_html_join
from django.utils import timezone

from accounts.models import User
from core.caching.services import scope

from .models import (
    AnimalHealthActivity,
    Attendance,
    Farmer,
    FarmerIdHistory,
    FarmerUpdateRequest,
    FodderGroup,
    FuelRequisition,
    Offtake,
    OfftakePricing,
    PerDiemRequisition,
    Programme,
    Reference,
    Requisition,
    Registration,
    Training,
)
from .sync.resolvers import national_id
from .sync.services import farmer_names_match, review_farmer_update
from .views import OfftakeHistoryRow

admin.site.register(
    [
        Programme,
        Reference,
        Farmer,
        FarmerIdHistory,
        Registration,
        Offtake,
        AnimalHealthActivity,
        Attendance,
        Training,
    ]
)


class UpdateProgrammeFilter(admin.SimpleListFilter):
    title = "programme"
    parameter_name = "programme"

    def lookups(self, request, model_admin):
        programmes = Programme.objects.order_by("name")
        allowed = scope(request.user)
        if allowed is not None:
            programmes = programmes.filter(pk__in=allowed)
        return list(programmes.values_list("pk", "name"))

    def queryset(self, request, queryset):
        if (value := self.value()) and value.isdecimal():
            return queryset.filter(
                Q(registration__programme_id=value) | Q(fodder_group__programme_id=value)
            )
        return queryset


@admin.register(FarmerUpdateRequest)
class FarmerUpdateRequestAdmin(admin.ModelAdmin):
    list_display = (
        "farmer", "programme", "submitted_by", "status", "created_at", "reviewed_by",
    )
    list_filter = ("status", UpdateProgrammeFilter)
    readonly_fields = (
        "registration", "fodder_group", "farmer", "submitted_by", "proposed_changes", "payload", "status",
        "created_at", "reviewed_at", "reviewed_by", "offtake_comparison",
    )
    fields = (
        "farmer", "registration", "fodder_group", "submitted_by", "status", "proposed_changes",
        "offtake_comparison", "created_at", "reviewed_at", "reviewed_by", "payload",
    )
    actions = ("approve_updates", "reject_updates")

    def get_queryset(self, request):
        queryset = super().get_queryset(request).select_related(
            "registration__farmer", "registration__programme",
            "fodder_farmer", "fodder_group__programme", "submitted_by", "reviewed_by"
        )
        allowed = scope(request.user)
        return (
            queryset if allowed is None
            else queryset.filter(
                Q(registration__programme_id__in=allowed) | Q(fodder_group__programme_id__in=allowed)
            )
        )

    def get_urls(self):
        return [
            path(
                "pending-count/",
                self.admin_site.admin_view(self.pending_count),
                name="registry_farmerupdaterequest_pending_count",
            ),
            *super().get_urls(),
        ]

    def pending_count(self, request):
        if not self.has_change_permission(request):
            raise PermissionDenied
        pending = self.get_queryset(request).filter(status=FarmerUpdateRequest.Status.PENDING)
        return JsonResponse({"pending": pending.count()})

    @admin.display(description="Review changes")
    def proposed_changes(self, obj):
        registration = obj.registration
        farmer = self.farmer(obj)
        changes = [
            (field.replace("_", " ").title(), getattr(farmer, field), obj.payload[field])
            for field in ("name", "gender", "national_id", "phone")
            if field in obj.payload and (field != "national_id" or obj.payload[field])
        ]
        if registration:
            submitted = obj.payload["registration"]
            current_geography = {
                **registration.details,
                "county": registration.county,
                "location": registration.location,
            }
            changes.extend(
                (field.title(), current_geography.get(field), value)
                for field, value in submitted.get("geography", {}).items()
                if field in ("county", "subcounty", "ward", "location")
            )
            changes.extend(
                (field, registration.details.get(field), value)
                for field, value in submitted["details"].items()
            )
        else:
            group = obj.fodder_group
            if "age" in obj.payload:
                changes.append(("Farmer age", group.member_age(farmer.pk), obj.payload["age"]))
            address = group.member_address(farmer.pk)
            changes.extend(
                (field.title(), address[field], value)
                for field, value in obj.payload.get("geography", {}).items()
                if field in address
            )
        rows = format_html_join(
            "",
            "<tr><th scope='row'>{}</th><td>{}</td><td>{}</td></tr>",
            (
                (field, "—" if old is None else old, "—" if new is None else new)
                for field, old, new in changes
                if old != new
            ),
        )
        if not rows:
            return "No differences from the current record."
        return format_html(
            "<table><thead><tr><th>Field</th><th>Current</th><th>Proposed</th></tr>"
            "</thead><tbody>{}</tbody></table>",
            rows,
        )

    def has_add_permission(self, request):
        return False

    @admin.display(description="Offtake history comparison")
    def offtake_comparison(self, obj):
        farmer = self.farmer(obj)
        proposed_id = national_id(obj.payload.get("national_id"))
        if not proposed_id or proposed_id == farmer.national_id:
            return "No national ID change to compare."

        proposed_name = obj.payload.get("name", farmer.name)
        other = Farmer.objects.filter(national_id=proposed_id).first()
        warning = "Verify that the proposed ID belongs to this farmer before approving."
        if other:
            if not farmer_names_match(other.name, proposed_name):
                warning = "The proposed ID and farmer name do not match. Approval is blocked."
            else:
                warning = "The proposed ID is already assigned to another farmer record. Approval is blocked."

        programme = self.programme(obj)

        def history(identifier, owner):
            rows = Offtake.objects.filter(programme=programme, farmer=owner).order_by("-date", "-pk") if owner else ()
            sales = OfftakeHistoryRow(rows, many=True).data
            body = format_html_join(
                "",
                "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>",
                (
                    (sale["date"], sale["animal_type"] or "—", len(sale["goats"]), sale["total_price"] or "—")
                    for sale in sales
                ),
            )
            return format_html(
                "<section><h3>{} · {}</h3>{}</section>",
                identifier,
                owner.name if owner else "No matching farmer",
                format_html(
                    "<table><thead><tr><th>Date</th><th>Animal type</th><th>Animals</th>"
                    "<th>Total (KES)</th></tr></thead><tbody>{}</tbody></table>",
                    body,
                ) if body else "No offtake sales in this programme.",
            )

        return format_html(
            "<p><strong>{}</strong></p><p>Sales in {}. After an approved ID correction, "
            "all existing sales for the farmer follow the new ID.</p>"
            "<div style='display:flex;flex-wrap:wrap;gap:1.5rem'>{}{}</div>",
            warning, programme, history(farmer.national_id, farmer), history(proposed_id, other),
        )

    def has_delete_permission(self, request, obj=None):
        match = request.resolver_match
        return bool(
            request.user.is_superuser
            and match
            and match.namespace == self.admin_site.name
            and match.url_name in {
                "registry_farmer_delete",
                "registry_farmer_changelist",
                "registry_foddergroup_delete",
                "registry_foddergroup_changelist",
                "registry_registration_delete",
                "registry_registration_changelist",
            }
        )

    @admin.display(description="Farmer")
    def farmer(self, obj):
        return obj.fodder_farmer or obj.registration.farmer

    @admin.display(description="Programme")
    def programme(self, obj):
        return (obj.registration or obj.fodder_group).programme

    def review_updates(self, request, queryset, *, approve):
        reviewed = 0
        for proposal in queryset.order_by("pk"):
            try:
                review_farmer_update(proposal.pk, request.user, approve=approve)
            except ValueError as exc:
                self.message_user(request, f"Request {proposal.pk}: {exc}", messages.ERROR)
            except IntegrityError:
                self.message_user(
                    request, f"Request {proposal.pk} conflicts with an existing record.",
                    messages.ERROR,
                )
            else:
                reviewed += 1
        if reviewed:
            action = "Approved" if approve else "Rejected"
            self.message_user(request, f"{action} {reviewed} farmer update request(s).")

    @admin.action(description="Approve selected farmer updates", permissions=["change"])
    def approve_updates(self, request, queryset):
        self.review_updates(request, queryset, approve=True)

    @admin.action(description="Reject selected farmer updates", permissions=["change"])
    def reject_updates(self, request, queryset):
        self.review_updates(request, queryset, approve=False)


@admin.register(FodderGroup)
class FodderGroupAdmin(admin.ModelAdmin):
    actions = ("start_next_growing_cycle",)

    @admin.action(description="Start next growing cycle", permissions=["change"])
    @transaction.atomic
    def start_next_growing_cycle(self, request, queryset):
        count = 0
        for group in queryset.order_by("pk").select_for_update():
            cycles = group.details.get("growing_cycles", [])
            if cycles:
                latest = cycles[-1]
                if any(
                    latest.get(field) in (None, "", "N/A")
                    for field in ("harvesting_date", "yields")
                ):
                    continue
            group.details["growing_cycles"] = [*cycles, group.new_growing_cycle()]
            group.save(update_fields=["details", "updated_at"])
            count += 1
        if count:
            self.message_user(request, f"Started a growing cycle for {count} group(s).")
        if count < queryset.count():
            self.message_user(
                request,
                "Record the harvest date and yields before starting the next cycle.",
                level=messages.WARNING,
            )


class RequisitionAdmin(admin.ModelAdmin):
    readonly_fields = ("status",)
    list_filter = ("status", "programme")
    actions = ("approve", "authorize", "complete")
    transitions = {
        "approve": (
            User.Role.PROJECT,
            Requisition.Status.SUBMITTED,
            Requisition.Status.APPROVED,
        ),
        "authorize": (
            User.Role.HR,
            Requisition.Status.APPROVED,
            Requisition.Status.AUTHORIZED,
        ),
        "complete": (
            User.Role.FINANCE,
            Requisition.Status.AUTHORIZED,
            Requisition.Status.COMPLETED,
        ),
    }

    def get_readonly_fields(self, request, obj=None):
        return (
            *self.readonly_fields,
            *(field.name for field in self.model._meta.fields if field.editable),
        )

    def has_add_permission(self, request):
        return False

    def get_queryset(self, request):
        queryset = super().get_queryset(request)
        if request.user.role == User.Role.PROJECT:
            allowed = scope(request.user)
            if allowed is not None:
                queryset = queryset.filter(programme_id__in=allowed)
        return queryset

    def get_actions(self, request):
        actions = super().get_actions(request)
        for action, (role, _, _) in self.transitions.items():
            if request.user.role != role:
                actions.pop(action, None)
        return actions

    def transition(self, request, queryset, action):
        role, previous, target = self.transitions[action]
        if request.user.role != role or not self.has_change_permission(request):
            raise PermissionDenied
        changed = 0
        now = timezone.now().isoformat()
        eligible = queryset.filter(status=previous)
        for row in eligible.values("pk", "workflow").iterator():
            changed += eligible.filter(pk=row["pk"]).update(
                status=target,
                workflow=[
                    *row["workflow"],
                    {"status": target, "user_id": request.user.pk, "at": now},
                ],
            )
        self.message_user(
            request,
            f"{changed} requisition(s) marked {target}. Requests at other stages were skipped.",
            messages.SUCCESS if changed else messages.WARNING,
        )

    @admin.action(description="Approve selected requisitions")
    def approve(self, request, queryset):
        self.transition(request, queryset, "approve")

    @admin.action(description="Authorize selected approved requisitions")
    def authorize(self, request, queryset):
        self.transition(request, queryset, "authorize")

    @admin.action(description="Mark authorized requisitions completed after payment")
    def complete(self, request, queryset):
        self.transition(request, queryset, "complete")


@admin.register(PerDiemRequisition)
class PerDiemRequisitionAdmin(RequisitionAdmin):
    list_display = ("employee", "date", "total", "status", "programme")


@admin.register(FuelRequisition)
class FuelRequisitionAdmin(RequisitionAdmin):
    list_display = ("employee", "date", "amount", "status", "programme")
    readonly_fields = (*RequisitionAdmin.readonly_fields, "download_receipt")

    def get_queryset(self, request):
        return super().get_queryset(request).defer("receipt")

    def has_add_permission(self, request):
        return False

    def get_urls(self):
        custom = [
            path(
                "<int:object_id>/receipt/",
                self.admin_site.admin_view(self.receipt_response),
                name="registry_fuelrequisition_receipt",
            )
        ]
        return custom + super().get_urls()

    @admin.display(description="Receipt")
    def download_receipt(self, entry):
        url = reverse("admin:registry_fuelrequisition_receipt", args=[entry.pk])
        return format_html('<a href="{}">Download receipt</a>', url)

    def receipt_response(self, request, object_id):
        entry = self.get_object(request, str(object_id))
        if entry is None:
            raise Http404
        if not self.has_view_permission(request, entry):
            raise PermissionDenied
        extension = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png"}[
            entry.receipt_type
        ]
        return HttpResponse(
            bytes(entry.receipt),
            content_type=entry.receipt_type,
            headers={
                "Content-Disposition": f'attachment; filename="receipt-{entry.pk}.{extension}"',
                "X-Content-Type-Options": "nosniff",
            },
        )


class OfftakePricingForm(forms.ModelForm):
    def clean_price_per_kg(self):
        price = self.cleaned_data["price_per_kg"]
        if price <= 0:
            raise forms.ValidationError("Enter a price above zero.")
        return price

    def clean_carcass_ratio(self):
        ratio = self.cleaned_data["carcass_ratio"]
        if not Decimal("0.01") <= ratio <= Decimal("100.00"):
            raise forms.ValidationError("Enter a percentage between 0.01 and 100.")
        return ratio

    class Meta:
        model = OfftakePricing
        fields = ("price_per_kg", "carcass_ratio")
        labels = {
            "price_per_kg": "Price per kg (KES)",
            "carcass_ratio": "Carcass ratio (%)",
        }


@admin.register(OfftakePricing)
class OfftakePricingAdmin(admin.ModelAdmin):
    form = OfftakePricingForm
    list_display = ("price_per_kg", "carcass_ratio", "updated_at")
    readonly_fields = ("updated_at",)

    def has_view_permission(self, request, obj=None):
        return request.user.is_staff and (
            request.user.is_superuser or request.user.role == User.Role.ADMIN
        )

    def has_change_permission(self, request, obj=None):
        return self.has_view_permission(request, obj)

    def has_module_permission(self, request):
        return self.has_view_permission(request)

    def has_add_permission(self, request):
        return (
            self.has_view_permission(request)
            and not OfftakePricing.objects.filter(pk=1).exists()
        )

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        obj.pk = 1
        super().save_model(request, obj, form, change)
