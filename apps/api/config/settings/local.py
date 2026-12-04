from .base import *  # noqa: F403
from .base import BASE_DIR, env

ENVIRONMENT = "local"
DEBUG = True
SECRET_KEY = env(
    "DJANGO_SECRET_KEY", default="genco-local-development-only-do-not-deploy-123456789"
)
DATABASES = {
    "default": env.db("DATABASE_URL", default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}")
}
ALLOWED_HOSTS = env.list(
    "DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1", "testserver"]
)
# Local development may serve Expo or Vite from another origin. Production
# always uses an explicit allow-list instead.
CORS_ALLOW_ALL_ORIGINS = env.bool("CORS_ALLOW_ALL_ORIGINS", default=True)
if not CORS_ALLOW_ALL_ORIGINS:
    CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
CORS_ALLOW_CREDENTIALS = False
EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
