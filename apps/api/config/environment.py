"""Load the settings-module-specific section of local dotenv files."""

import os
from pathlib import Path

import environ


API_DIR = Path(__file__).resolve().parents[1]
# Locally the API lives at <workspace>/apps/api; in the production image it is
# copied directly to /app. Do not assume both parent directories exist.
WORKSPACE_DIR = API_DIR.parents[1] if len(API_DIR.parents) > 1 else API_DIR
env = environ.Env()


def _environment_name():
    settings_module = os.environ.get("DJANGO_SETTINGS_MODULE", "")
    return "production" if settings_module.endswith(".production") else "local"


def _load_file(file, environment):
    section = "shared"
    for raw_line in file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if line.lower() in {"# [shared]", "# [local]", "# [production]", "# [compose]"}:
            section = line[3:-1].lower()
            continue
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        if not name.replace("_", "").isalnum() or not name[0].isalpha():
            continue
        # An empty value in .env intentionally falls back to the setting's
        # built-in local default instead of replacing it with an invalid URL.
        if section in {"shared", environment} and value:
            os.environ.setdefault(name, value)


def load_environment():
    """Load optional API/workspace dotenv values without replacing real env vars."""
    environment = _environment_name()
    for file in (API_DIR / ".env", WORKSPACE_DIR / ".env"):
        if file.exists():
            _load_file(file, environment)
    return env
