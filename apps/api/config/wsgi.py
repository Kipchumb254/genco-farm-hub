import os

from config.environment import load_environment
from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.production")
load_environment()
application = get_wsgi_application()
