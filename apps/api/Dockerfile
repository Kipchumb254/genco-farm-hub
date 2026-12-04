FROM node:22-alpine AS dashboard
WORKDIR /workspace/apps/web-frontend
COPY apps/web-frontend/package.json apps/web-frontend/package-lock.json ./
RUN npm ci
COPY apps/web-frontend/ ./
COPY apps/api/ /workspace/apps/api/
RUN npm run build

FROM python:3.12-slim AS dependencies
WORKDIR /build/apps/api
COPY apps/api/requirements/ requirements/
RUN python -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r requirements/production.txt

FROM python:3.12-slim
ENV PATH="/opt/venv/bin:$PATH" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 DJANGO_SETTINGS_MODULE=config.settings.production
WORKDIR /app
COPY --from=dependencies /opt/venv /opt/venv
COPY apps/api/ .
COPY --from=dashboard /workspace/apps/api/dashboard_dist ./dashboard_dist
ARG COLLECTSTATIC_SECRET_KEY=build-only-collectstatic-key-never-used-at-runtime-123456789
RUN DJANGO_SECRET_KEY=$COLLECTSTATIC_SECRET_KEY DJANGO_ALLOWED_HOSTS=build.local DATABASE_URL=postgresql://build:build@localhost/build REDIS_URL=redis://localhost:6379 python manage.py collectstatic --noinput \
    && useradd --system --uid 10001 genco && chown -R genco /app
USER genco
EXPOSE 8000
CMD ["sh", "-c", "exec daphne -b 0.0.0.0 -p ${PORT:-8000} config.asgi:application"]
