# Genco Farm Hub

Django provides the JSON API, WebSockets, Django admin, and the compiled web dashboard. Expo remains available for Android and iOS.

| Path | Purpose |
| --- | --- |
| `apps/api` | Django, DRF, Channels, registry, migrations, tests, and Railway configuration |
| `mobile` | Independent Expo app for Android and iOS deployment |
| `packages/api-client` | OpenAPI-generated TypeScript client |
| `apps/web-frontend` | React dashboard, built into Django static files |

## Run locally on Windows

Use Python 3.12 or later, Node 22.13 or later, and npm. Install Docker Desktop for PostgreSQL and Redis. The lightweight development setup works with SQLite and in-process caching when the database and Redis URLs are unset.

**Terminal 1 · Django**, from the workspace root

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r apps/api/requirements/local.txt
cd apps/api
..\..\.venv\Scripts\python.exe manage.py migrate
..\..\.venv\Scripts\python.exe manage.py createsuperuser
..\..\.venv\Scripts\python.exe manage.py runserver 0.0.0.0:8000
```

To use PostgreSQL and Redis with the same native Django process, first run `docker compose up -d db redis` from the workspace root and copy the root `.env.example` to `.env`. Keep `DJANGO_SETTINGS_MODULE=config.settings.local` for local work. For a containerized Django process, run `docker compose up -d --build` from the root. Its API service runs migrations on startup.

Build the web dashboard from the workspace root:

```powershell
npm.cmd --prefix apps/web-frontend ci
npm.cmd --prefix apps/web-frontend run build
```

Open `http://localhost:8000` after Django starts. The dashboard and API use the same origin; the Docker build compiles the dashboard automatically.

**Terminal 2 · Expo**, from the workspace root

```powershell
npm.cmd ci
Copy-Item mobile/.env.example mobile/.env
npm.cmd run mobile
```

The example API URL reaches the host from an Android emulator at `10.0.2.2`. Use `http://localhost:8000` for an iOS simulator. For a physical phone, set `EXPO_PUBLIC_API_URL` in `mobile/.env` to the computer's LAN address, for example `http://192.168.1.10:8000`, and connect both devices to the same network. Allow TCP 8000 through the host firewall if prompted. Use the matching Expo Go or a development build for SDK 58. Local HTTP on Android development builds may require cleartext traffic to be enabled in their native configuration.

For the deployed mobile app, set `EXPO_PUBLIC_API_URL=https://genco-farm-hub-production.up.railway.app` in `mobile/.env` before creating the Expo build.

Open `http://localhost:8000/api/health/` for the health response, `/api/docs/` for Swagger, and `/admin/` to create programmes and assign field officers. Set a unique email address for every account; the web dashboard and Expo app sign in with email and password.

## Sync and cache

- Sync operations have UUID receipt keys. PostgreSQL serializes simultaneous writes to the same identity. The server matches a valid national ID first and uses a unique normalized phone plus a shared name token for records without an ID. The server generates missing IDs and retains usable legacy `GEN-FARM-` IDs for offtakes. Promotion records prior IDs and merges related records when the real ID already belongs to another farmer.
- Each farmer upsert includes a `registration` with a Django `programme_id`. The registration date can be passed as `registered_on` or `date`. An offtake references its programme and either a national ID or an earlier farmer operation's UUID.
- Farmer lists and reference data use permission-scoped ETags and Redis response caching. Farmer pulls return `next_cursor`, `deleted_ids`, and `server_time`. Complete the pages before saving the watermark. An optional `fields` query selects whitelisted list fields.
- Expo stores tokens in SecureStore and queues writes and caches farmers in SQLite. The status screen displays queue counts and sync errors. The scaffold exposes queue and duplicate-lookup functions for future data entry screens. Save data pauses background refreshes and realtime while outbox sync stays active.
- WebSocket tickets expire after 30 seconds, can be used once, and authorize groups based on the account's programmes. Events notify clients to refresh scoped data after commit.

## Verify and regenerate

Run `npm.cmd run typecheck`, `npm.cmd run lint`, and `npm.cmd test` from the root. Start Django before `npm.cmd run gen:api`. Set `GENCO_SCHEMA_URL` when the API listens on a port other than 8000. From `apps/api`, run `..\..\.venv\Scripts\python.exe -m pytest` and `..\..\.venv\Scripts\python.exe manage.py bench`. Set `DATABASE_URL` to a PostgreSQL database whose account can create test databases to exercise the two-device concurrency test. GNU Make users can use the root Makefile.

## Railway

Add PostgreSQL, Redis, and an API service. Leave the service root directory at the repository root (`/`): the Dockerfile builds both `apps/api` and `apps/web-frontend`. The root `railway.toml` selects `apps/api/Dockerfile`, runs migrations before deploy, and configures the health check. Do not set the root to `apps/api`, or Docker cannot copy the dashboard files. [Railway configuration docs](https://docs.railway.com/config-as-code)

| Variable | Value |
| --- | --- |
| `DJANGO_SETTINGS_MODULE` | `config.settings.production` |
| `DJANGO_SECRET_KEY` | Unique random secret, at least 50 characters |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `REDIS_URL` | `${{Redis.REDIS_URL}}` |
| `CACHE_REDIS_URL` | Optional dedicated response-cache URL |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated production hostnames (required unless Railway supplies a public domain) |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | Comma-separated HTTPS origins for cookie-based browser requests |
| `CORS_ALLOWED_ORIGINS` | Optional comma-separated HTTPS browser origins; same-origin dashboard access needs none |
| `DATABASE_SSL_REQUIRE` | `True` (default); set `False` only for a private TLS-terminated database network |
| `DJANGO_BEHIND_PROXY` | `True` (default) for Railway and other TLS-terminating proxies |
| `DJANGO_SECURE_SSL_REDIRECT` | `True` (default) |
| `DJANGO_HSTS_PRELOAD` | `True` (default; set `False` if every subdomain is not HTTPS-ready) |
| `SENTRY_DSN` | Optional monitoring DSN |
| `PORT`, `RAILWAY_PUBLIC_DOMAIN` | Provided by Railway |

Production startup fails closed if the secret, database, Redis, or allowed host configuration is missing. It enables HTTPS redirects, secure cookies, HSTS, strict host validation, CSRF origin validation, a restrictive content-security policy, clickjacking protection, and JSON-only API rendering. Use `volatile-lru` or `noeviction` for shared Redis. If the plugin's eviction policy cannot be set, provision a second Redis service and set `CACHE_REDIS_URL` to its URL. Set Expo's `EXPO_PUBLIC_API_URL` to the deployed HTTPS origin.

The root `.env` may keep unprefixed local and production values in `[local]` and `[production]` sections. The active `DJANGO_SETTINGS_MODULE` selects the relevant section. Railway does not include `.env` in its image; configure its Variables tab with the unprefixed names in the table above.
