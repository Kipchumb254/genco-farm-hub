from django.db import transaction
from django.db.models import F
from drf_spectacular.utils import extend_schema
from rest_framework import pagination, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from config.serializers import ProgrammeRow
from core.caching.services import scope
from .models import AnimalType, LivestockOrder, LivestockSubmission, Programme
from .sync.resolvers import serialize_identity
from .sync.services import field_context


def can_manage_orders(user):
    return user.is_superuser or user.role == "admin"


class OrderRow(serializers.ModelSerializer):
    programme_name = serializers.CharField(source="programme.name")

    class Meta:
        model = LivestockOrder
        fields = (
            "id",
            "programme",
            "programme_name",
            "animal",
            "quantity",
            "remaining",
            "created_at",
        )


class OrderCreate(serializers.Serializer):
    client_id = serializers.UUIDField()
    programme = serializers.PrimaryKeyRelatedField(queryset=Programme.objects.all())
    animal = serializers.ChoiceField(choices=AnimalType.choices)
    quantity = serializers.IntegerField(min_value=1, max_value=2147483647)


class SubmissionCreate(serializers.Serializer):
    client_id = serializers.UUIDField()
    field_context = serializers.DictField()
    animal = serializers.ChoiceField(choices=AnimalType.choices, required=False)
    order = serializers.IntegerField(min_value=1, required=False)
    quantity = serializers.IntegerField(min_value=1, max_value=2147483647)


class SubmissionRow(serializers.ModelSerializer):
    officer_name = serializers.SerializerMethodField()
    programme_name = serializers.CharField(source="programme.name")
    subcounty = serializers.CharField(source="details.subcounty")
    ward = serializers.CharField(source="details.ward")

    def get_officer_name(self, row) -> str:
        return row.officer.get_full_name() or row.officer.username

    class Meta:
        model = LivestockSubmission
        fields = (
            "id",
            "order",
            "animal",
            "quantity",
            "officer_name",
            "programme_name",
            "date",
            "county",
            "subcounty",
            "ward",
            "location",
            "feedback",
            "created_at",
        )


class FeedbackInput(serializers.Serializer):
    feedback = serializers.CharField(max_length=2000, allow_blank=True)


class OrderPages(pagination.LimitOffsetPagination):
    default_limit = 25
    max_limit = 100


class OrderViewSet(viewsets.GenericViewSet):
    pagination_class = OrderPages
    serializer_class = OrderRow

    def require_admin(self):
        if not can_manage_orders(self.request.user):
            raise PermissionDenied("Only an administrator can do this.")

    def get_queryset(self):
        orders = LivestockOrder.objects.select_related("programme").order_by("-pk")
        allowed = scope(self.request.user)
        return orders if allowed is None else orders.filter(programme_id__in=allowed)

    def page(self, queryset, serializer):
        return self.get_paginated_response(
            serializer(self.paginate_queryset(queryset), many=True).data
        )

    def list(self, request):
        return self.page(self.get_queryset().filter(remaining__gt=0), OrderRow)

    @extend_schema(request=OrderCreate, responses=OrderRow)
    @transaction.atomic
    def create(self, request):
        self.require_admin()
        form = OrderCreate(data=request.data)
        form.is_valid(raise_exception=True)
        values = form.validated_data
        serialize_identity(f"livestock-order:{values['client_id']}")
        order, created = LivestockOrder.objects.get_or_create(
            client_id=values["client_id"],
            defaults={
                **values,
                "remaining": values["quantity"],
                "created_by": request.user,
            },
        )
        if order.created_by_id != request.user.pk or any(
            getattr(order, key) != values[key]
            for key in ("programme", "animal", "quantity")
        ):
            raise ValidationError("This request ID is already in use.")
        return Response(
            OrderRow(order).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @extend_schema(responses=ProgrammeRow(many=True))
    @action(detail=False, methods=["get"], pagination_class=None)
    def programmes(self, request):
        self.require_admin()
        return Response(
            ProgrammeRow(Programme.objects.order_by("name"), many=True).data
        )

    @extend_schema(methods=["GET"], responses=SubmissionRow(many=True))
    @extend_schema(methods=["POST"], request=SubmissionCreate, responses=SubmissionRow)
    @action(detail=False, methods=["get", "post"])
    def submissions(self, request):
        if request.method == "POST":
            return self.submit_stock(request)
        rows = LivestockSubmission.objects.select_related(
            "officer", "programme"
        ).order_by("-pk")
        if request.query_params.get("all") == "1":
            self.require_admin()
        else:
            rows = rows.filter(officer=request.user)
        return self.page(rows, SubmissionRow)

    @transaction.atomic
    def submit_stock(self, request):
        form = SubmissionCreate(data=request.data)
        form.is_valid(raise_exception=True)
        values = form.validated_data
        context = values["field_context"]
        if not context.get("date"):
            raise ValidationError("Select the date the livestock are available.")
        try:
            fields, geography = field_context(context, request.user)
        except ValueError as error:
            raise ValidationError(str(error)) from error
        client_id = values["client_id"]
        order_id = values.get("order")
        quantity = values["quantity"]
        serialize_identity(f"livestock-submission:{client_id}")
        previous = LivestockSubmission.objects.filter(client_id=client_id).first()
        if previous:
            if (
                previous.officer_id != request.user.pk
                or previous.order_id != order_id
                or previous.quantity != quantity
                or previous.details != geography
                or (not order_id and previous.animal != values.get("animal"))
                or any(getattr(previous, key) != value for key, value in fields.items())
            ):
                raise ValidationError("This request ID is already in use.")
            return Response(SubmissionRow(previous).data)

        if order_id:
            # The conditional update lets competing officers reserve stock without exceeding the target.
            orders = self.get_queryset().filter(
                pk=order_id, programme_id=fields["programme_id"]
            )
            order = orders.first()
            if order is None:
                raise NotFound("This order is unavailable for your selected programme.")
            if not orders.filter(remaining__gte=quantity).update(
                remaining=F("remaining") - quantity
            ):
                return Response(
                    {
                        "detail": "The balance changed. Refresh the active orders and enter a quantity within the remaining balance."
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            animal = order.animal
        else:
            animal = values.get("animal")
            if not animal:
                raise ValidationError("Select an animal type.")

        row = LivestockSubmission.objects.create(
            client_id=client_id,
            officer=request.user,
            order_id=order_id,
            quantity=quantity,
            animal=animal,
            details=geography,
            **fields,
        )
        return Response(SubmissionRow(row).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=FeedbackInput, responses=SubmissionRow)
    @action(
        detail=False,
        methods=["patch"],
        url_path=r"submissions/(?P<submission_id>[0-9]+)/feedback",
    )
    def feedback(self, request, submission_id):
        self.require_admin()
        form = FeedbackInput(data=request.data)
        form.is_valid(raise_exception=True)
        row = LivestockSubmission.objects.filter(pk=submission_id).first()
        if row is None:
            raise NotFound()
        row.feedback = form.validated_data["feedback"]
        row.save(update_fields=["feedback", "updated_at"])
        return Response(SubmissionRow(row).data)
