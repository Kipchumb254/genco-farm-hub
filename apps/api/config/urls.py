from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.utils import extend_schema
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from config.serializers import Profile, Ticket
from rest_framework.generics import GenericAPIView
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from core.caching.services import LoginThrottle
from realtime.tickets import issue
from registry.views import FarmerViewSet, ReferenceView, SyncView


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
                "programmes": list(
                    user.programmes.order_by("name").values("id", "name")
                ),
            }
        )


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
urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health),
    path("api/auth/token/", LoginView.as_view()),
    path("api/auth/token/refresh/", TokenRefreshView.as_view()),
    path("api/auth/me/", ProfileView.as_view()),
    path("api/auth/ws-ticket/", TicketView.as_view()),
    path("api/v1/sync/", SyncView.as_view()),
    path("api/v1/reference/", ReferenceView.as_view()),
    path("api/v1/", include(router.urls)),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema")),
]
