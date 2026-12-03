from django.contrib import admin
from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.models import update_last_login
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.conf import settings
from django.http import FileResponse, Http404, JsonResponse
from django.urls import include, path, re_path
from drf_spectacular.utils import extend_schema
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from config.serializers import PasswordChange, Profile, Ticket
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.generics import GenericAPIView
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from registry.orders import OrderViewSet
from registry.dashboard import DashboardRecordCollection, DashboardRecordDetail, DashboardUserCollection, DashboardUserDetail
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


class EmailTokenSerializer(TokenObtainPairSerializer):
    """Issue a JWT pair for an active account identified by email."""

    username_field = "email"
    email = serializers.EmailField()

    def validate(self, attrs):
        email = attrs["email"].strip().casefold()
        candidate = get_user_model().objects.filter(email__iexact=email).first()
        user = (
            authenticate(
                request=self.context.get("request"),
                username=candidate.username,
                password=attrs["password"],
            )
            if candidate
            else None
        )
        if user is None or not user.is_active:
            raise AuthenticationFailed(
                self.error_messages["no_active_account"], "no_active_account"
            )
        self.user = user
        refresh = self.get_token(user)
        refresh["email"] = user.email
        data = {"refresh": str(refresh), "access": str(refresh.access_token)}
        if api_settings.UPDATE_LAST_LOGIN:
            update_last_login(None, user)
        return data


class LoginView(TokenObtainPairView):
    serializer_class = EmailTokenSerializer
    throttle_classes = [LoginThrottle]


class LogoutSerializer(serializers.Serializer):
    refresh = serializers.CharField(trim_whitespace=True, max_length=4096)


class LogoutView(GenericAPIView):
    """End a JWT session by blacklisting its refresh token."""

    authentication_classes = []
    permission_classes = []
    serializer_class = LogoutSerializer

    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            RefreshToken(serializer.validated_data["refresh"]).blacklist()
        except TokenError:
            # Logging out is idempotent and must not reveal token state.
            pass
        return Response(status=204)


class ProfileView(GenericAPIView):
    @extend_schema(responses=Profile)
    def get(self, request):
        user = request.user
        programmes = user.programmes.order_by("name")
        if user.global_programmes:
            from registry.models import Programme

            programmes = Programme.objects.order_by("name")
        return Response(
            {
                "id": user.pk,
                "name": user.get_full_name() or user.username,
                "role": user.role,
                "phone": user.phone,
                "email": user.email or "",
                "can_manage_orders": user.is_superuser or user.role == "admin",
                "programmes": list(programmes.values("id", "name")),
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


def dashboard(request):
    index = settings.DASHBOARD_DIST / "index.html"
    if not index.exists():
        raise Http404("The dashboard has not been built. Run `npm --prefix apps/web-frontend run build`.")
    return FileResponse(index.open("rb"), content_type="text/html")


router = SimpleRouter()
router.register("farmers", FarmerViewSet)
router.register("orders", OrderViewSet, basename="orders")
urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health),
    path("api/auth/token/", LoginView.as_view()),
    path("api/auth/token/refresh/", TokenRefreshView.as_view()),
    path("api/auth/logout/", LogoutView.as_view()),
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
    path("api/v1/dashboard/users/", DashboardUserCollection.as_view()),
    path("api/v1/dashboard/users/<int:pk>/", DashboardUserDetail.as_view()),
    path("api/v1/dashboard/<str:collection>/", DashboardRecordCollection.as_view()),
    path("api/v1/dashboard/<str:collection>/<int:pk>/", DashboardRecordDetail.as_view()),
    path("api/v1/", include(router.urls)),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema")),
    re_path(r"^(?!api/|admin/|static/).*$", dashboard, name="dashboard"),
]
