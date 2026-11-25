FROM python:3.12-slim AS dependencies
WORKDIR /build
COPY requirements/ requirements/
RUN python -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r requirements/production.txt

FROM python:3.12-slim
ENV PATH="/opt/venv/bin:$PATH" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 DJANGO_SETTINGS_MODULE=config.settings.production
WORKDIR /app
COPY --from=dependencies /opt/venv /opt/venv
COPY . .
ARG COLLECTSTATIC_SECRET_KEY=build-only-collectstatic-key-never-used-at-runtime-123456789
RUN DJANGO_SECRET_KEY=$COLLECTSTATIC_SECRET_KEY DATABASE_URL=postgresql://build:build@localhost/build REDIS_URL=redis://localhost:6379 python manage.py collectstatic --noinput \
    && useradd --system --uid 10001 genco && chown -R genco /app
USER genco
EXPOSE 8000
CMD ["sh", "-c", "exec daphne -b 0.0.0.0 -p ${PORT:-8000} config.asgi:application"]
