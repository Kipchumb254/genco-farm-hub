from uuid import uuid4

import pytest
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.db import transaction

from config.asgi import application
from realtime.events import programme_event
from realtime.tickets import issue
from registry.models import Programme
from registry.sync.services import process_batch


@database_sync_to_async
def setup():
    programme = Programme.objects.create(name="EXAMPLE")
    user = get_user_model().objects.create_user("test-realtime")
    user.programmes.add(programme)
    other = get_user_model().objects.create_user("test-outside-programme")
    return issue(user), issue(other), programme.pk, user.pk


@database_sync_to_async
def sync(user_id, programme_id):
    with transaction.atomic():
        user = get_user_model().objects.get(pk=user_id)
        process_batch(
            user,
            uuid4(),
            [
                {
                    "client_id": uuid4(),
                    "type": "farmer.upsert",
                    "payload": {
                        "name": "Fictional Farmer",
                        "registration": {"programme_id": programme_id},
                    },
                }
            ],
        )


@database_sync_to_async
def rollback(programme):
    with transaction.atomic():
        programme_event(programme, "farmer.updated", 999)
        transaction.set_rollback(True)


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
async def test_ticket_rejection_and_group_delivery():
    ticket, outside_ticket, programme, user = await setup()

    def connection(value):
        return WebsocketCommunicator(
            application,
            f"/ws/events/?ticket={value}",
            headers=[(b"origin", b"http://localhost")],
        )

    member = connection(ticket)
    outsider = connection(outside_ticket)
    assert (await member.connect())[0]
    assert (await outsider.connect())[0]
    assert not (await connection(ticket).connect())[0]
    assert not (await connection("invalid").connect())[0]

    await rollback(programme)
    assert await member.receive_nothing()
    await sync(user, programme)
    message = await member.receive_json_from()
    assert message["event"] == "farmer.created"
    assert message["programme_id"] == programme
    assert (await member.receive_json_from())["event"] == "sync.completed"
    assert await outsider.receive_nothing()
    await member.send_json_to({"event": "ping"})
    assert (await member.receive_json_from())["event"] == "pong"
    await outsider.disconnect()
    await member.disconnect()
