from django.contrib import admin
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.utils import extend_schema
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from config.serializers import PasswordChange, Profile, Ticket
from rest_framework.exceptions import ValidationError
from rest_framework.generics import GenericAPIView
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from registry.orders import OrderViewSet
from registry.progress import MonthlyProgressView
from core.caching.services import LoginThrottle
from realtime.tickets import issue
from registry.views import (
    FarmerViewSet,
    OfftakeHistoryView,
    OfftakePricingView,
    PerDiemList,
    ReferenceView,
    RequisitionTrackList,
    SyncView,
)


class LoginView(TokenObtainPairView):
    throttle_classes = [LoginThrottle]


class ProfileView(GenericAPIView):
    @extend_schema(responses=Profile)
    def get(self, request):
        user = request.user
        return Response(
            {
                "id": user.pk,
                "name": user.get_full_name() or user.username,
                "role": user.role,
                "phone": user.phone,
                "email": user.email,
                "can_manage_orders": user.is_superuser or user.role == "admin",
                "programmes": list(
                    user.programmes.order_by("name").values("id", "name")
                ),
            }
        )


class PasswordChangeView(GenericAPIView):
    serializer_class = PasswordChange

    @extend_schema(responses={204: None})
    @transaction.atomic
    def post(self, request):
        form = self.get_serializer(data=request.data)
        form.is_valid(raise_exception=True)
        user = get_user_model().objects.select_for_update().get(pk=request.user.pk)
        current = form.validated_data["current_password"]
        new = form.validated_data["new_password"]
        if not user.check_password(current):
            raise ValidationError(
                {"current_password": ["Your current password is incorrect."]}
            )
        if current == new:
            raise ValidationError({"new_password": ["Choose a different password."]})
        try:
            validate_password(new, user=user)
        except DjangoValidationError as error:
            raise ValidationError({"new_password": error.messages}) from error
        user.set_password(new)
        user.save(update_fields=["password"])
        return Response(status=204)


class TicketView(GenericAPIView):
    @extend_schema(request=None, responses=Ticket)
    def post(self, request):
        ticket = issue(request.user)
        if ticket is None:
            return Response({"detail": "Realtime temporarily unavailable."}, status=503)
        return Response({"ticket": ticket}, headers={"Cache-Control": "no-store"})


def health(request):
    return JsonResponse({"status": "ok"})


router = SimpleRouter()
router.register("farmers", FarmerViewSet)
router.register("orders", OrderViewSet, basename="orders")
urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health),
    path("api/auth/token/", LoginView.as_view()),
    path("api/auth/token/refresh/", TokenRefreshView.as_view()),
    path("api/auth/password/", PasswordChangeView.as_view()),
    path("api/auth/me/", ProfileView.as_view()),
    path("api/auth/ws-ticket/", TicketView.as_view()),
    path("api/v1/requisitions/", RequisitionTrackList.as_view()),
    path("api/v1/per-diem/", PerDiemList.as_view()),
    path("api/v1/sync/", SyncView.as_view()),
    path("api/v1/offtake-pricing/", OfftakePricingView.as_view()),
    path("api/v1/offtakes/", OfftakeHistoryView.as_view()),
    path("api/v1/monthly-progress/", MonthlyProgressView.as_view()),
    path("api/v1/reference/", ReferenceView.as_view()),
    path("api/v1/", include(router.urls)),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema")),
]
