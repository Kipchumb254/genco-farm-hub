import json
import logging
from urllib.parse import urlsplit

from .base import *  # noqa: F403
from .base import REDIS_URL, env

ENVIRONMENT = "production"


def required(name):
    value = env(name, default="").strip()
    if not value:
        raise RuntimeError(f"{name} is required when using production settings.")
    return value


def valid_host(host):
    host = host.strip().lower().rstrip(".")
    if not host or host == "*" or "://" in host or "/" in host:
        raise RuntimeError("DJANGO_ALLOWED_HOSTS must contain hostnames only.")
    return host


def valid_origin(origin):
    parsed = urlsplit(origin.strip())
    if parsed.scheme != "https" or not parsed.netloc or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise RuntimeError("Production origins must be HTTPS origins without a path.")
    return f"https://{parsed.netloc}"


DEBUG = False
SECRET_KEY = required("DJANGO_SECRET_KEY")
if len(SECRET_KEY) < 50 or SECRET_KEY.startswith("genco-local-") or SECRET_KEY == "replace-in-production":
    raise RuntimeError("DJANGO_SECRET_KEY must be a unique production secret of at least 50 characters.")

required("DATABASE_URL")
if not REDIS_URL:
    raise RuntimeError("REDIS_URL is required when using production settings.")

DATABASES = {"default": env.db("DATABASE_URL")}
DATABASES["default"].update(
    CONN_MAX_AGE=env.int("DATABASE_CONN_MAX_AGE", default=60),
    CONN_HEALTH_CHECKS=True,
)
if DATABASES["default"]["ENGINE"] == "django.db.backends.postgresql":
    options = DATABASES["default"].setdefault("OPTIONS", {})
    options.setdefault("connect_timeout", env.int("DATABASE_CONNECT_TIMEOUT", default=5))
    if env.bool("DATABASE_SSL_REQUIRE", default=True):
        options["sslmode"] = "require"

configured_hosts = [valid_host(host) for host in env.list("DJANGO_ALLOWED_HOSTS", default=[])]
railway_domain = env("RAILWAY_PUBLIC_DOMAIN", default="").strip()
if railway_domain:
    configured_hosts.extend([valid_host(railway_domain), "healthcheck.railway.app"])
if not configured_hosts:
    raise RuntimeError("DJANGO_ALLOWED_HOSTS or RAILWAY_PUBLIC_DOMAIN is required in production.")
ALLOWED_HOSTS = list(dict.fromkeys(configured_hosts))

configured_origins = env.list("DJANGO_CSRF_TRUSTED_ORIGINS", default=[])
if not configured_origins:
    configured_origins = [
        f"https://{host}"
        for host in ALLOWED_HOSTS
        if host != "healthcheck.railway.app" and not host.startswith(".")
    ]
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys(valid_origin(origin) for origin in configured_origins))

# The dashboard is served by Django in production. Cross-origin API access is
# denied unless an explicit HTTPS browser origin is configured.
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = [
    valid_origin(origin) for origin in env.list("CORS_ALLOWED_ORIGINS", default=[])
]
CORS_ALLOW_CREDENTIALS = False
CORS_URLS_REGEX = r"^/api/.*$"

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https") if env.bool("DJANGO_BEHIND_PROXY", default=True) else None
SECURE_SSL_REDIRECT = env.bool("DJANGO_SECURE_SSL_REDIRECT", default=True)
SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]
SESSION_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = True
CSRF_COOKIE_HTTPONLY = True
CSRF_COOKIE_SAMESITE = "Lax"
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = env.bool("DJANGO_HSTS_PRELOAD", default=True)
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

# React escapes content by default; this CSP prevents injected script execution
# and disallows plug-ins, framing, and executable content from other hosts.
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; "
    "base-uri 'self'; "
    "object-src 'none'; "
    "frame-ancestors 'none'; "
    "form-action 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data: blob:; "
    "connect-src 'self'; "
    "manifest-src 'self'; "
    "upgrade-insecure-requests"
)
PERMISSIONS_POLICY = "accelerometer=(), camera=(), geolocation=(), microphone=(), payment=(), usb=()"
MIDDLEWARE.insert(1, "core.middleware.ProductionSecurityHeadersMiddleware")  # noqa: F405

REST_FRAMEWORK = {  # noqa: F405
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}
SPECTACULAR_SETTINGS = {  # noqa: F405
    **SPECTACULAR_SETTINGS,  # noqa: F405
    "SERVE_PERMISSIONS": ["rest_framework.permissions.IsAdminUser"],
}

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"
    },
}


class JsonFormatter(logging.Formatter):
    def format(self, record):
        return json.dumps(
            {
                "level": record.levelname,
                "logger": record.name,
                "message": super().format(record),
            }
        )


LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"json": {"()": JsonFormatter}},
    "handlers": {
        "stdout": {
            "class": "logging.StreamHandler",
            "stream": "ext://sys.stdout",
            "formatter": "json",
        }
    },
    "root": {"handlers": ["stdout"], "level": "INFO"},
}
if dsn := env("SENTRY_DSN", default=""):
    import sentry_sdk

    sentry_sdk.init(dsn=dsn, send_default_pii=False)
