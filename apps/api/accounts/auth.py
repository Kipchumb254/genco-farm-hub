from copy import copy

from django.core.cache import caches
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication

from core.caching.services import scope


class CachedJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user_id = validated_token.get("user_id")
        if not isinstance(user_id, (str, int)):
            return super().get_user(validated_token)
        backend = caches["security"]
        key = f"auth-user:{user_id}"
        user = backend.get(key)
        if user is None:
            user = super().get_user(validated_token)
            scope(user)
            cached = copy(user)
            cached.password = ""
            backend.set(key, cached, 60)
        if not user.is_active:
            raise AuthenticationFailed("User is inactive.", code="user_inactive")
        return user
