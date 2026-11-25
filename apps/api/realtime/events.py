import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)


def publish(group, event, **data):
    def send():
        try:
            async_to_sync(get_channel_layer().group_send)(
                group,
                {
                    "type": "genco.event",
                    "payload": {
                        "event": event,
                        "at": timezone.now().isoformat(),
                        **data,
                    },
                },
            )
        except Exception:
            logger.warning("Could not publish %s", event)

    transaction.on_commit(send)


def programme_event(programme_id, event, record_id):
    payload = {"id": record_id, "programme_id": programme_id}
    publish(f"programme.{programme_id}", event, **payload)
    publish("all", event, **payload)
