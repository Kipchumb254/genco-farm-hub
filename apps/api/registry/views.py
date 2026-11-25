from django.core import signing
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.generics import GenericAPIView
from rest_framework.response import Response

from config.serializers import ProgrammeRow
from core.caching.services import ConditionalCacheMixin, digest, scope
from .models import DeletedRecord, Farmer, Programme, Reference, Registration
from .sync.resolvers import national_id
from .sync.services import process_batch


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


class FarmerRow(serializers.ModelSerializer):
    class Meta:
        model = Farmer
        fields = ("id", "national_id", "name", "phone", "updated_at")


class FarmerDetail(FarmerRow):
    class Meta(FarmerRow.Meta):
        fields = (*FarmerRow.Meta.fields, "gender", "id_is_generated")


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
        registrations = Registration.objects.filter(farmer_id=OuterRef("pk"))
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
