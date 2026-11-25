from uuid import UUID, uuid4

from django.core.cache import caches
from redis.exceptions import RedisError

from core.caching.services import lock


def issue(user):
    ticket = uuid4().hex
    backend = caches["security"]
    key = f"ticket:{ticket}"
    backend.set(key, user.pk, 30)
    return ticket if backend.get(key) == user.pk else None


def consume(ticket):
    try:
        key = f"ticket:{UUID(ticket).hex}"
    except (ValueError, TypeError, AttributeError):
        return None
    backend = caches["security"]
    if hasattr(backend, "client"):
        try:
            client = backend.client.get_client(write=True)
            value = client.getdel(backend.make_key(key))
            return backend.client.decode(value) if value is not None else None
        except RedisError:
            return None
    with lock(backend, f"lock:{key}") as acquired:
        if acquired:
            user = backend.get(key)
            backend.delete(key)
            return user
    return None
