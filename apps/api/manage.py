import os
import sys

from config.environment import load_environment
from django.core.management import execute_from_command_line

if __name__ == "__main__":
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.local")
    load_environment()
    execute_from_command_line(sys.argv)
