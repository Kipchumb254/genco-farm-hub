.PHONY: up down migrate makemigrations superuser test-api lint gen-api mobile bench import-firebase
PYTHON ?= python

up:
	docker compose up -d --build

down:
	docker compose down

migrate:
	docker compose exec api python manage.py migrate

makemigrations:
	cd apps/api && $(PYTHON) manage.py makemigrations

superuser:
	docker compose exec api python manage.py createsuperuser

test-api:
	cd apps/api && $(PYTHON) -m pytest

lint:
	$(PYTHON) -m ruff check apps/api
	npm run lint

gen-api:
	npm run gen:api

mobile:
	npm run mobile

bench:
	cd apps/api && $(PYTHON) manage.py bench

import-firebase:
	cd apps/api && $(PYTHON) manage.py import_firebase "$(abspath $(FILE))"
