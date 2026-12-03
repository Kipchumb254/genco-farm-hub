"""REST endpoints for dashboard-owned operational data."""

from django.contrib.auth import get_user_model
from rest_framework import permissions, status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import DashboardRecord, Programme


def _collection(value):
    if not value or len(value) > 80 or not value.replace("_", "").replace("-", "").isalnum():
        raise ValidationError({"collection": "Use letters, numbers, hyphens, or underscores."})
    return value


def _record_data(row):
    return {"id": str(row.pk), **row.data}


class DashboardRecordCollection(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self, collection):
        return DashboardRecord.objects.filter(collection=collection)

    def get(self, request, collection):
        collection = _collection(collection)
        rows = self.get_queryset(collection)
        programmes = request.query_params.getlist("programme")
        if programmes:
            wanted = {item.strip().casefold() for item in programmes if item.strip()}
            rows = [
                row for row in rows
                if str(row.data.get("programme", row.data.get("Programme", ""))).casefold() in wanted
            ]
        limit = min(max(int(request.query_params.get("limit", 1000)), 1), 2000)
        return Response([_record_data(row) for row in list(rows)[:limit]])

    def post(self, request, collection):
        collection = _collection(collection)
        if not isinstance(request.data, dict):
            raise ValidationError("Supply a JSON object.")
        row = DashboardRecord.objects.create(
            collection=collection, data=request.data, created_by=request.user
        )
        return Response(_record_data(row), status=status.HTTP_201_CREATED)


class DashboardRecordDetail(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self, collection, pk):
        collection = _collection(collection)
        try:
            return DashboardRecord.objects.get(collection=collection, pk=pk)
        except DashboardRecord.DoesNotExist as exc:
            raise NotFound() from exc

    def get(self, request, collection, pk):
        return Response(_record_data(self.get_object(collection, pk)))

    def put(self, request, collection, pk):
        return self.patch(request, collection, pk, replace=True)

    def patch(self, request, collection, pk, replace=False):
        row = self.get_object(collection, pk)
        if not isinstance(request.data, dict):
            raise ValidationError("Supply a JSON object.")
        row.data = request.data if replace else {**row.data, **request.data}
        row.save(update_fields=("data", "updated_at"))
        return Response(_record_data(row))

    def delete(self, request, collection, pk):
        row = self.get_object(collection, pk)
        row.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class DashboardUserCollection(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def require_admin(self, request):
        if not (request.user.is_superuser or request.user.role == "admin"):
            raise PermissionDenied("Only an administrator can manage accounts.")

    def serialize(self, user):
        return {
            "id": str(user.pk),
            "uid": str(user.pk),
            "name": user.get_full_name() or user.username,
            "email": user.email or "",
            "role": user.role,
            "status": "active" if user.is_active else "disabled",
            "allowedProgrammes": {name: True for name in user.programmes.values_list("name", flat=True)},
        }

    def get(self, request):
        self.require_admin(request)
        return Response([self.serialize(user) for user in get_user_model().objects.order_by("username")])

    def post(self, request):
        self.require_admin(request)
        email = str(request.data.get("email", "")).strip().lower()
        password = str(request.data.get("password", ""))
        if not email or not password:
            raise ValidationError({"detail": "Email and password are required."})
        User = get_user_model()
        if User.objects.filter(email__iexact=email).exists():
            raise ValidationError({"email": "An account with this email already exists."})
        user = User.objects.create_user(
            username=str(request.data.get("username") or email),
            email=email,
            password=password,
            first_name=str(request.data.get("first_name", "")),
            last_name=str(request.data.get("last_name", "")),
            role=str(request.data.get("role", User.Role.FIELD)),
        )
        return Response(self.serialize(user), status=status.HTTP_201_CREATED)


class DashboardUserDetail(DashboardUserCollection):
    def get_object(self, pk):
        try:
            return get_user_model().objects.get(pk=pk)
        except get_user_model().DoesNotExist as exc:
            raise NotFound() from exc

    def patch(self, request, pk):
        self.require_admin(request)
        user = self.get_object(pk)
        fields = {
            "first_name": request.data.get("first_name", request.data.get("name")),
            "last_name": request.data.get("last_name"),
            "email": request.data.get("email"),
            "role": request.data.get("role"),
        }
        for name, value in fields.items():
            if value is not None:
                setattr(user, name, value)
        if "allowedProgrammes" in request.data:
            programmes = request.data["allowedProgrammes"]
            names = programmes.keys() if isinstance(programmes, dict) else programmes
            user.programmes.set(Programme.objects.filter(name__in=list(names or [])))
        if "status" in request.data:
            user.is_active = request.data["status"] not in {"disabled", "inactive"}
        if "password" in request.data and request.data["password"]:
            user.set_password(request.data["password"])
        user.save()
        return Response(self.serialize(user))

    def delete(self, request, pk):
        self.require_admin(request)
        self.get_object(pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
