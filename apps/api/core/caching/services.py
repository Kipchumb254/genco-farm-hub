import hashlib
import logging
import time
from contextlib import contextmanager
from secrets import randbelow

from django.core.cache import cache, caches
from django.db import transaction
from django.utils.cache import patch_vary_headers
from redis.exceptions import RedisError
from rest_framework.response import Response
from rest_framework.throttling import (
    AnonRateThrottle,
    SimpleRateThrottle,
    UserRateThrottle,
)

logger = logging.getLogger(__name__)
VERSION_TTL = 86400


def digest(value):
    return hashlib.sha256(str(value).encode()).hexdigest()[:24]


def scope(user):
    if user.global_programmes:
        return None
    if not hasattr(user, "_genco_programmes"):
        user._genco_programmes = tuple(
            user.programmes.order_by("pk").values_list("pk", flat=True)
        )
    return user._genco_programmes


def seed_version():
    return randbelow(10**15)


def bump(resource, programme_ids=()):
    keys = [
        f"ver:{resource}:all",
        *(f"ver:{resource}:{pk}" for pk in set(programme_ids)),
    ]

    def update():
        for key in keys:
            cache.add(key, seed_version(), VERSION_TTL)
            try:
                cache.incr(key)
            except ValueError:
                cache.add(key, seed_version(), VERSION_TTL)
            cache.touch(key, VERSION_TTL)

    transaction.on_commit(update)


@contextmanager
def lock(backend, key):
    mutex = (
        backend.lock(key, timeout=5, blocking_timeout=0.5)
        if hasattr(backend, "lock")
        else None
    )
    acquired = False
    try:
        acquired = mutex.acquire() if mutex else bool(backend.add(key, True, 5))
    except RedisError:
        pass
    try:
        yield acquired
    finally:
        if acquired and mutex:
            try:
                mutex.release()
            except RedisError:
                logger.debug("Cache lock expired or became unavailable")
        elif acquired:
            backend.delete(key)


class ConditionalCacheMixin:
    cache_ttl = 120
    cache_control = "private, max-age=0, must-revalidate"

    def conditional(self, request, build):
        ids = scope(request.user)
        scopes = ("all",) if ids is None else ("public", *ids)
        keys = [f"ver:{self.resource}:{item}" for item in scopes]
        versions = cache.get_many(keys)
        if len(versions) != len(keys):
            for key in keys:
                if key not in versions:
                    cache.add(key, seed_version(), VERSION_TTL)
            versions = cache.get_many(keys)
        if len(versions) != len(keys):
            response = build()
            response["Cache-Control"] = self.cache_control
            patch_vary_headers(response, ["Authorization", "Accept-Encoding"])
            return response
        permission = digest((request.user.role, ids))
        query = digest((permission, request.get_full_path()))
        version = digest([versions[key] for key in keys])
        etag = f'W/"{version}-{query}"'
        tags = request.headers.get("If-None-Match", "").split(",")
        if any(
            tag.strip().removeprefix("W/") == etag.removeprefix("W/") for tag in tags
        ):
            response = Response(status=304)
        else:
            key = f"{self.resource}:{permission}:{version}:{query}"
            data = cache.get(key)
            if data is None:
                with lock(cache, f"lock:{key}") as acquired:
                    data = cache.get(key)
                    if not acquired and data is None:
                        for _ in range(4):
                            time.sleep(0.025)
                            data = cache.get(key)
                            if data is not None:
                                break
                    if data is None:
                        response = build()
                        if response.status_code == 200:
                            cache.set(key, response.data, self.cache_ttl)
                    else:
                        response = Response(data)
            else:
                response = Response(data)
        response["ETag"] = etag
        response["Cache-Control"] = self.cache_control
        patch_vary_headers(response, ["Authorization", "Accept-Encoding"])
        return response


class UserThrottle(UserRateThrottle):
    cache = caches["security"]


class LoginThrottle(AnonRateThrottle):
    scope = "login"
    cache = caches["security"]


class DeviceThrottle(SimpleRateThrottle):
    scope = "device"
    cache = caches["security"]

    def get_cache_key(self, request, view):
        device = request.headers.get("X-Device-ID")
        if not device or not request.user.is_authenticated:
            return None
        return self.cache_format % {
            "scope": self.scope,
            "ident": digest((request.user.pk, device)),
        }
