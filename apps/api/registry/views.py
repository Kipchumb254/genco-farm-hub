from datetime import UTC, datetime, time, timedelta
from decimal import Decimal, InvalidOperation

from django.core import signing
from django.db.models import Exists, F, OuterRef, Prefetch, Q, Subquery, Value
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_field
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.generics import GenericAPIView, ListAPIView
from rest_framework.pagination import CursorPagination, LimitOffsetPagination
from rest_framework.response import Response

from config.serializers import ProgrammeRow
from core.caching.services import ConditionalCacheMixin, digest, scope
from .models import (
    DeletedRecord,
    Farmer,
    FarmerUpdateRequest,
    FodderGroup,
    FuelRequisition,
    Offtake,
    OfftakePricing,
    PerDiemRequisition,
    Programme,
    Reference,
    Registration,
    Requisition,
)
from .sync.resolvers import national_id
from .sync.services import REGISTRATION_EDIT_FIELDS, process_batch


class Operation(serializers.Serializer):
    client_id = serializers.UUIDField()
    type = serializers.CharField(max_length=40)
    payload = serializers.DictField()


class SyncBatch(serializers.Serializer):
    device_id = serializers.UUIDField()
    operations = serializers.ListField(child=serializers.JSONField(), max_length=50)


class SyncRequest(SyncBatch):
    operations = Operation(many=True, max_length=50)


class SyncResult(serializers.Serializer):
    client_id = serializers.UUIDField(allow_null=True)
    status = serializers.ChoiceField(
        choices=["created", "matched_existing", "duplicate_replay", "rejected"]
    )
    farmer_id = serializers.IntegerField(required=False)
    group_id = serializers.IntegerField(required=False)
    training_id = serializers.IntegerField(required=False)
    requisition_id = serializers.IntegerField(required=False)
    update_request_id = serializers.IntegerField(required=False)
    national_id = serializers.CharField(required=False)
    matched_by = serializers.ChoiceField(
        choices=["national_id", "phone_name"], allow_null=True, required=False
    )
    errors = serializers.ListField(child=serializers.CharField(), required=False)


class SyncResponse(serializers.Serializer):
    results = SyncResult(many=True)


class SyncView(GenericAPIView):
    serializer_class = SyncBatch

    @extend_schema(request=SyncRequest, responses=SyncResponse)
    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        batch = serializer.validated_data
        operations = []
        for item in batch["operations"]:
            operation = Operation(data=item)
            if operation.is_valid():
                operations.append(operation.validated_data)
            else:
                identifier = serializers.UUIDField()
                try:
                    client_id = (
                        identifier.run_validation(item.get("client_id"))
                        if isinstance(item, dict)
                        else None
                    )
                except ValidationError:
                    client_id = None
                operations.append(
                    {
                        "client_id": client_id,
                        "errors": [
                            f"{key}: {' '.join(map(str, messages))}"
                            for key, messages in operation.errors.items()
                        ],
                    }
                )
        return Response(
            {"results": process_batch(request.user, batch["device_id"], operations)}
        )


class PerDiemRow(serializers.ModelSerializer):
    class Meta:
        model = PerDiemRequisition
        fields = ("id", "date", "end_date", "origin", "destination", "purpose", "total")


class PerDiemPagination(LimitOffsetPagination):
    default_limit = 25
    max_limit = 100


class PerDiemList(ListAPIView):
    serializer_class = PerDiemRow
    pagination_class = PerDiemPagination

    def get_queryset(self):
        return PerDiemRequisition.objects.filter(employee=self.request.user).order_by(
            "-pk"
        )


class RequisitionTrackRow(serializers.Serializer):
    id = serializers.IntegerField()
    date = serializers.DateField()
    purpose = serializers.CharField()
    request_amount = serializers.DecimalField(max_digits=18, decimal_places=2)
    request_kind = serializers.ChoiceField(choices=["per_diem", "fuel"])
    status = serializers.ChoiceField(choices=Requisition.Status.choices)


class RequisitionTrackList(ListAPIView):
    serializer_class = RequisitionTrackRow
    pagination_class = PerDiemPagination

    def get_queryset(self):
        employee = self.request.user
        columns = (
            "id",
            "date",
            "purpose",
            "status",
            "updated_at",
            "request_kind",
            "request_amount",
        )
        per_diem = (
            PerDiemRequisition.objects.filter(employee=employee)
            .annotate(
                request_kind=Value("per_diem"),
                request_amount=F("total"),
            )
            .values(*columns)
        )
        fuel = (
            FuelRequisition.objects.filter(employee=employee)
            .annotate(
                request_kind=Value("fuel"),
                request_amount=F("amount"),
            )
            .values(*columns)
        )
        return per_diem.union(fuel, all=True).order_by(
            "-updated_at", "request_kind", "-id"
        )


class OfftakePricingState(serializers.ModelSerializer):
    class Meta:
        model = OfftakePricing
        fields = ("price_per_kg", "carcass_ratio", "updated_at")


class OfftakePricingView(GenericAPIView):
    serializer_class = OfftakePricingState

    @extend_schema(responses={200: OfftakePricingState, 204: None})
    def get(self, request):
        state = OfftakePricing.objects.filter(pk=1).first()
        if state is None:
            return Response(status=204)
        return Response(self.get_serializer(state).data)


class OfftakeHistoryPagination(CursorPagination):
    page_size = 20
    ordering = "-pk"


class OfftakeHistoryRow(serializers.ModelSerializer):
    farmer_name = serializers.CharField(source="farmer.name", read_only=True)
    farmer_gender = serializers.CharField(source="farmer.gender", read_only=True)
    animal_type = serializers.CharField(source="details.animal_type", default="", read_only=True)
    submitted_at = serializers.SerializerMethodField()
    total_price = serializers.SerializerMethodField()

    def get_submitted_at(self, entry) -> str | None:
        value = entry.details.get("submitted_at") or entry.details.get("createdAt")
        if isinstance(value, str):
            try:
                parsed = parse_datetime(value)
                if parsed is not None and timezone.is_aware(parsed):
                    return parsed.isoformat()
                value = int(value)
            except ValueError:
                return None
        if type(value) is int:
            try:
                return datetime.fromtimestamp(value / 1000, tz=UTC).isoformat()
            except (OverflowError, OSError, ValueError):
                return None
        return None

    def get_total_price(self, entry) -> str | None:
        raw = entry.details.get("totalPrice")
        values = [raw] if raw not in (None, "") else [
            goat.get("price") for goat in entry.goats if isinstance(goat, dict)
        ]
        if not values:
            return None
        try:
            total = sum((Decimal(str(value)) for value in values), Decimal(0))
            return str(total) if total.is_finite() else None
        except InvalidOperation:
            return None

    class Meta:
        model = Offtake
        fields = ("id", "farmer_name", "farmer_gender", "animal_type", "date", "submitted_at", "goats", "total_price")


class OfftakeHistoryView(ListAPIView):
    serializer_class = OfftakeHistoryRow
    pagination_class = OfftakeHistoryPagination

    @extend_schema(parameters=[OpenApiParameter("programme", int, required=True)])
    def get(self, request, *args, **kwargs):
        response = super().get(request, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response

    def get_queryset(self):
        field = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
        try:
            programme = field.run_validation(self.request.query_params.get("programme"))
        except ValidationError as exc:
            raise ValidationError({"programme": exc.detail}) from exc
        allowed = scope(self.request.user)
        if allowed is not None and programme not in allowed:
            return Offtake.objects.none()
        cutoff = timezone.now() - timedelta(days=2)
        local_cutoff = timezone.localtime(cutoff)
        earliest_legacy_date = local_cutoff.date() + timedelta(
            days=local_cutoff.time() != time.min
        )
        return Offtake.objects.filter(programme_id=programme).filter(
            Q(details__submitted_at__gte=cutoff.isoformat())
            | Q(details__submitted_at__isnull=True, date__gte=earliest_legacy_date)
        ).select_related("farmer")


class FarmerRow(serializers.ModelSerializer):
    class Meta:
        model = Farmer
        fields = ("id", "national_id", "name", "phone", "updated_at")


class FarmerDetail(FarmerRow):
    class Meta(FarmerRow.Meta):
        fields = (*FarmerRow.Meta.fields, "gender", "id_is_generated")


class FarmerRegistrationDetails(serializers.ModelSerializer):
    details = serializers.SerializerMethodField()

    def get_details(self, registration) -> dict:
        allowed = REGISTRATION_EDIT_FIELDS | {"subcounty", "ward"}
        return {
            key: value for key, value in registration.details.items() if key in allowed
        }

    class Meta:
        model = Registration
        fields = ("id", "date", "county", "location", "details", "updated_at")


class FarmerSearchQuery(serializers.Serializer):
    programme = serializers.IntegerField(min_value=1)
    q = serializers.CharField(min_length=2, max_length=100)
    farmer_type = serializers.ChoiceField(("fodder", "livestock"), required=False)
    exact_id = serializers.BooleanField(required=False, default=False)


class FarmerSearchResult(FarmerDetail):
    registration = serializers.SerializerMethodField()
    update_status = serializers.SerializerMethodField()
    can_update = serializers.SerializerMethodField()

    def get_can_update(self, farmer) -> bool:
        county = farmer.programme_registrations[0].county
        return self.context["request"].user.can_update_farmer_in(county)

    @extend_schema_field(serializers.ChoiceField(
        choices=FarmerUpdateRequest.Status.choices, allow_null=True
    ))
    def get_update_status(self, farmer):
        return farmer.programme_registrations[0].update_status

    @extend_schema_field(FarmerRegistrationDetails)
    def get_registration(self, farmer):
        return FarmerRegistrationDetails(farmer.programme_registrations[0]).data

    class Meta(FarmerDetail.Meta):
        fields = (*FarmerDetail.Meta.fields, "registration", "update_status", "can_update")


class FodderSearchDetails(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    subcounty = serializers.SerializerMethodField()
    ward = serializers.SerializerMethodField()
    location = serializers.SerializerMethodField()
    total_acres = serializers.CharField(source="land_size", allow_null=True)
    age = serializers.SerializerMethodField()

    def get_name(self, group) -> str:
        return str(group.details.get("name") or "")

    def get_subcounty(self, group) -> str:
        return str(group.member_address(self.context["farmer_id"])["subcounty"] or "")

    def get_ward(self, group) -> str:
        return str(group.member_address(self.context["farmer_id"])["ward"] or "")

    def get_location(self, group) -> str:
        return str(group.member_address(self.context["farmer_id"])["location"] or "")

    def get_age(self, group) -> str | None:
        age = group.member_age(self.context["farmer_id"])
        return str(age) if age is not None else None

    class Meta:
        model = FodderGroup
        fields = (
            "id", "name", "county", "subcounty", "ward", "location",
            "total_acres", "age", "updated_at",
        )


class FodderSearchResult(serializers.Serializer):
    farmer = FarmerDetail()
    fodder = serializers.SerializerMethodField()
    can_update = serializers.SerializerMethodField()
    update_status = serializers.ChoiceField(
        choices=FarmerUpdateRequest.Status.choices, allow_null=True, read_only=True
    )

    @extend_schema_field(FodderSearchDetails)
    def get_fodder(self, membership):
        return FodderSearchDetails(
            membership.foddergroup, context={"farmer_id": membership.farmer_id}
        ).data

    def get_can_update(self, membership) -> bool:
        return self.context["request"].user.can_update_farmer_in(membership.foddergroup.county)


class FarmerDelta(serializers.Serializer):
    results = FarmerRow(many=True)
    next_cursor = serializers.CharField(allow_null=True)
    deleted_ids = serializers.ListField(child=serializers.IntegerField())
    server_time = serializers.DateTimeField()


class FarmerViewSet(ConditionalCacheMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = FarmerDetail
    queryset = Farmer.objects.all()
    resource = "farmers"

    def get_queryset(self):
        qs = super().get_queryset()
        ids = scope(self.request.user)
        params = self.request.query_params
        registrations = Registration.objects.filter(
            farmer_id=OuterRef("pk"), is_legacy_fodder=False
        )
        scoped = ids is not None or "programme" in params or "county" in params
        if ids is not None:
            registrations = registrations.filter(programme_id__in=ids)
        if "programme" in params:
            try:
                programme = int(params["programme"])
            except ValueError as exc:
                raise ValidationError(
                    {"programme": "Use a numeric programme ID."}
                ) from exc
            registrations = registrations.filter(programme_id=programme)
        if "county" in params:
            registrations = registrations.filter(county__iexact=params["county"])
        return qs.filter(Exists(registrations)) if scoped else qs

    @extend_schema(request=FarmerSearchQuery, responses=FarmerSearchResult(many=True))
    @action(detail=False, methods=["post"], pagination_class=None, filter_backends=[])
    def search(self, request):
        query = FarmerSearchQuery(data=request.data)
        query.is_valid(raise_exception=True)
        programme = query.validated_data["programme"]
        term = query.validated_data["q"]
        allowed = scope(request.user)
        headers = {"Cache-Control": "private, no-store"}
        if allowed is not None and programme not in allowed:
            return Response([], headers=headers)

        if query.validated_data.get("farmer_type") == "fodder":
            return self.fodder_search(request)

        registrations = Registration.objects.filter(
            programme_id=programme, is_legacy_fodder=False
        )
        latest_update = FarmerUpdateRequest.objects.filter(
            registration_id=OuterRef("pk"), submitted_by=request.user
        ).order_by("-pk").values("status")[:1]
        latest = registrations.annotate(
            update_status=Subquery(latest_update)
        ).order_by("-date", "-pk")[:1]
        identifier = "".join(term.split())
        matches = (
            Q(national_id__iexact=identifier)
            if query.validated_data["exact_id"]
            else Q(name__icontains=term) | Q(national_id__istartswith=identifier)
        )
        rows = (
            Farmer.objects.filter(
                Exists(registrations.filter(farmer_id=OuterRef("pk"))),
                matches,
            )
            .order_by("name", "pk")
            .prefetch_related(
                Prefetch(
                    "registrations", queryset=latest, to_attr="programme_registrations"
                )
            )[:20]
        )
        result = FarmerSearchResult(rows, many=True, context=self.get_serializer_context())
        return Response(result.data, headers=headers)

    @extend_schema(request=FarmerSearchQuery, responses=FodderSearchResult(many=True))
    @action(detail=False, methods=["post"], url_path="fodder-search", pagination_class=None, filter_backends=[])
    def fodder_search(self, request):
        query = FarmerSearchQuery(data=request.data)
        query.is_valid(raise_exception=True)
        programme = query.validated_data["programme"]
        term = query.validated_data["q"]
        allowed = scope(request.user)
        headers = {"Cache-Control": "private, no-store"}
        if allowed is not None and programme not in allowed:
            return Response([], headers=headers)
        latest_update = FarmerUpdateRequest.objects.filter(
            fodder_group_id=OuterRef("foddergroup_id"),
            fodder_farmer_id=OuterRef("farmer_id"),
            submitted_by=request.user,
        ).order_by("-pk").values("status")[:1]
        rows = (
            FodderGroup.farmers.through.objects.filter(
                Q(farmer__name__icontains=term)
                | Q(farmer__national_id__istartswith="".join(term.split())),
                foddergroup__programme_id=programme,
            )
            .select_related("farmer", "foddergroup")
            .annotate(update_status=Subquery(latest_update))
            .order_by("farmer__name", "farmer_id", "-foddergroup__date", "-foddergroup_id")[:20]
        )
        result = FodderSearchResult(rows, many=True, context=self.get_serializer_context())
        return Response(result.data, headers=headers)

    @extend_schema(
        parameters=[
            OpenApiParameter(name, str)
            for name in ("updated_since", "cursor", "programme", "county", "fields")
        ],
        responses=FarmerDelta,
    )
    def list(self, request, *args, **kwargs):
        return self.conditional(request, self.delta)

    def delta(self):
        params = self.request.query_params
        binding = {key: params[key] for key in sorted(params) if key != "cursor"}
        permission = digest((self.request.user.role, scope(self.request.user)))
        position = 0
        deleted_position = 0
        upper = timezone.now()
        if cursor := params.get("cursor"):
            try:
                state = signing.loads(cursor, salt="genco.farmers", max_age=86400)
                if state["params"] != binding or state["permission"] != permission:
                    raise ValueError
                position, deleted_position = (
                    state["position"],
                    state["deleted_position"],
                )
                upper = parse_datetime(state["time"])
            except (signing.BadSignature, ValueError, TypeError) as exc:
                raise ValidationError({"cursor": "Invalid or expired cursor."}) from exc
        since = None
        if "updated_since" in params:
            try:
                since = parse_datetime(params["updated_since"])
            except ValueError:
                since = None
            if since is None or timezone.is_naive(since):
                raise ValidationError(
                    {"updated_since": "Use an ISO timestamp with timezone."}
                )
        columns = FarmerRow.Meta.fields
        fields = set(params.get("fields", ",".join(columns)).split(","))
        if fields - set(columns):
            raise ValidationError({"fields": "Requested field is unavailable."})
        rows = (
            self.get_queryset()
            .only(*columns)
            .filter(pk__gt=position, updated_at__lte=upper)
            .order_by("pk")
        )
        deleted = DeletedRecord.objects.none()
        if since:
            rows = rows.filter(updated_at__gt=since)
            ids = scope(self.request.user)
            deleted = DeletedRecord.objects.filter(
                pk__gt=deleted_position, deleted_at__gt=since, deleted_at__lte=upper
            )
            if ids is not None:
                deleted = deleted.filter(programme_id__in=ids)
            elif "programme" not in params and "county" not in params:
                deleted = deleted.filter(programme_id__isnull=True)
            if "programme" in params:
                deleted = deleted.filter(programme_id=int(params["programme"]))
            deleted = deleted.exclude(
                Exists(self.get_queryset().filter(pk=OuterRef("farmer_id")))
            )
        fetched = list(rows[:51])
        gone = list(deleted.order_by("pk").values_list("pk", "farmer_id")[:51])
        data = FarmerRow(fetched[:50], many=True).data
        next_cursor = None
        if len(fetched) > 50 or len(gone) > 50:
            next_cursor = signing.dumps(
                {
                    "params": binding,
                    "permission": permission,
                    "time": upper.isoformat(),
                    "position": fetched[:50][-1].pk if fetched else position,
                    "deleted_position": gone[:50][-1][0] if gone else deleted_position,
                },
                salt="genco.farmers",
                compress=True,
            )
        return Response(
            {
                "results": [
                    {k: v for k, v in row.items() if k in fields} for row in data
                ],
                "next_cursor": next_cursor,
                "deleted_ids": sorted({pk for _, pk in gone[:50]}),
                "server_time": upper.isoformat(),
            }
        )

    def retrieve(self, request, *args, **kwargs):
        return self.conditional(
            request,
            lambda: super(FarmerViewSet, self).retrieve(request, *args, **kwargs),
        )

    @extend_schema(
        parameters=[OpenApiParameter("national_id", str, required=True)],
        responses=FarmerDetail,
    )
    @action(detail=False)
    def lookup(self, request):
        value = request.query_params.get("national_id", "").strip().upper()
        if not value or len(value) > 20:
            raise ValidationError({"national_id": "Supply a farmer ID."})

        def build():
            farmer = (
                self.get_queryset()
                .filter(national_id=national_id(value) or value)
                .first()
            )
            return (
                Response(FarmerDetail(farmer).data) if farmer else Response(status=404)
            )

        return self.conditional(request, build)


class ReferenceItem(serializers.ModelSerializer):
    class Meta:
        model = Reference
        fields = ("id", "kind", "name", "parent", "programme_id")


class ReferenceResponse(serializers.Serializer):
    programmes = ProgrammeRow(many=True)
    items = ReferenceItem(many=True)


class ReferenceView(ConditionalCacheMixin, GenericAPIView):
    resource = "reference"
    cache_ttl = 3600

    @extend_schema(responses=ReferenceResponse)
    def get(self, request):
        return self.conditional(request, self.build)

    def build(self):
        ids = scope(self.request.user)
        refs = Reference.objects.values(
            "id", "kind", "name", "parent", "programme_id"
        ).order_by("kind", "name", "id")
        programmes = Programme.objects.values("id", "name").order_by("name")
        if ids is not None:
            refs = refs.filter(Q(programme_id__isnull=True) | Q(programme_id__in=ids))
            programmes = programmes.filter(pk__in=ids)
        return Response({"programmes": list(programmes), "items": list(refs)})
