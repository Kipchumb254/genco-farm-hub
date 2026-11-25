# Genco Farm Hub

Django and Expo share one workspace. Run them in separate terminals. Django provides the JSON API, WebSockets, and Django admin. Expo runs the Android and iOS app.

| Path | Purpose |
| --- | --- |
| `apps/api` | Django, DRF, Channels, registry, migrations, tests, and Railway configuration |
| `apps/mobile` | Expo Router, login and status screens, SQLite storage, and sync |
| `packages/api-client` | OpenAPI-generated TypeScript client |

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

To use PostgreSQL and Redis with the same native Django process, first run `docker compose up -d db redis` from the workspace root and copy the root `.env.example` to `.env`. For a containerized Django process, run `docker compose up -d --build` from the root. Its API service runs migrations on startup. Set `DJANGO_SETTINGS_MODULE=config.settings.local` if launching Daphne directly in development.

**Terminal 2 · Expo**, from the workspace root

```powershell
npm.cmd ci
Copy-Item apps/mobile/.env.example apps/mobile/.env
npm.cmd run mobile
```

The example API URL reaches the host from an Android emulator at `10.0.2.2`. Use `http://localhost:8000` for an iOS simulator. For a physical phone, set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env` to the computer's LAN address, for example `http://192.168.1.10:8000`, and connect both devices to the same network. Allow TCP 8000 through the host firewall if prompted. Use the matching Expo Go or a development build for SDK 58. Local HTTP on Android development builds may require cleartext traffic to be enabled in their native configuration.

Open `http://localhost:8000/api/health/` for the health response, `/api/docs/` for Swagger, and `/admin/` to create programmes and assign field officers. Use the Django account username and password in Expo.

## Firebase migration

The local export contains national IDs and phone numbers. Git ignores export JSON files. Keep the original file private. The scaffold's importer reads registrations from `farmers`, purchases from `offtakes`, animal health activities, fodder groups, and onboarding attendance. Other Firebase collections remain in the export for later migration. Existing Firebase login accounts and passwords require a separate provisioning workflow.

Preview on Windows from `apps/api`:

```powershell
..\..\.venv\Scripts\python.exe manage.py import_firebase '..\..\genco-export-default-rtdb-export (1).json' --dry-run
```

The preview checks date parsing and programme presence. The supplied export has 23,658 registrations and 6,653 offtakes. One offtake has an unavailable event date and is skipped. To import into the database selected by the current settings, run the same command without `--dry-run`. The command reports aggregate counts. It keeps Firebase keys for reruns and reports records with unsupported dates or invalid required fields as skipped.

## Sync and cache

- Sync operations have UUID receipt keys. PostgreSQL serializes simultaneous writes to the same identity. The server matches a valid national ID first and uses a unique normalized phone plus a shared name token for records without an ID. The server generates missing IDs and retains usable legacy `GEN-FARM-` IDs for offtakes. Promotion records prior IDs and merges related records when the real ID already belongs to another farmer.
- Each farmer upsert includes a `registration` with a Django `programme_id`. The registration date can be passed as `registered_on` or `date`. An offtake references its programme and either a national ID or an earlier farmer operation's UUID.
- Farmer lists and reference data use permission-scoped ETags and Redis response caching. Farmer pulls return `next_cursor`, `deleted_ids`, and `server_time`. Complete the pages before saving the watermark. An optional `fields` query selects whitelisted list fields.
- Expo stores tokens in SecureStore and queues writes and caches farmers in SQLite. The status screen displays queue counts and sync errors. The scaffold exposes queue and duplicate-lookup functions for future data entry screens. Save data pauses background refreshes and realtime while outbox sync stays active.
- WebSocket tickets expire after 30 seconds, can be used once, and authorize groups based on the account's programmes. Events notify clients to refresh scoped data after commit.

## Verify and regenerate

Run `npm.cmd run typecheck`, `npm.cmd run lint`, and `npm.cmd test` from the root. Start Django before `npm.cmd run gen:api`. Set `GENCO_SCHEMA_URL` when the API listens on a port other than 8000. From `apps/api`, run `..\..\.venv\Scripts\python.exe -m pytest` and `..\..\.venv\Scripts\python.exe manage.py bench`. Set `DATABASE_URL` to a PostgreSQL database whose account can create test databases to exercise the two-device concurrency test. GNU Make users can use the root Makefile.

## Railway

Add PostgreSQL, Redis, and an API service. Set the API service root to `apps/api`. Set the builder to Dockerfile, the pre-deploy command to `python manage.py migrate --noinput`, and the health check to `/api/health/` with a 60-second timeout. The Dockerfile builds admin static files and starts Daphne. The included TOML records the requested legacy configuration for reference. Configure these settings in the dashboard for a new service. [Railway configuration docs](https://docs.railway.com/config-as-code)

| Variable | Value |
| --- | --- |
| `DJANGO_SETTINGS_MODULE` | `config.settings.production` |
| `DJANGO_SECRET_KEY` | A unique production secret |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `REDIS_URL` | `${{Redis.REDIS_URL}}` |
| `CACHE_REDIS_URL` | Optional dedicated response-cache URL |
| `CORS_ALLOWED_ORIGINS` | Comma-separated browser origins if required |
| `DJANGO_ALLOWED_HOSTS` | Optional comma-separated custom hostnames |
| `SENTRY_DSN` | Optional monitoring DSN |
| `PORT`, `RAILWAY_PUBLIC_DOMAIN` | Provided by Railway |

Use `volatile-lru` or `noeviction` for shared Redis. If the plugin's eviction policy cannot be set, provision a second Redis service and set `CACHE_REDIS_URL` to its URL. Set Expo's `EXPO_PUBLIC_API_URL` to the deployed HTTPS origin.

### Importing the Firebase export on Railway

From `apps/api`, link the Railway CLI to the API service and run:

```powershell
railway run python manage.py import_firebase '..\..\genco-export-default-rtdb-export (1).json'
```

The command runs on your local computer. Verify that the injected database URL is reachable from your computer. When Railway injects a private endpoint, use the PostgreSQL service's public proxy URL for this invocation. Use the target environment's settings and credentials.
