from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.urls import path

from accounts.models import User
from .tickets import consume


@database_sync_to_async
def ticket_groups(ticket):
    pk = consume(ticket)
    user = User.objects.filter(pk=pk, is_active=True).first() if pk else None
    if user is None:
        return []
    groups = [f"user.{user.pk}"]
    if user.global_programmes:
        groups.append("all")
    else:
        groups.extend(
            f"programme.{pk}" for pk in user.programmes.values_list("pk", flat=True)
        )
    return groups


class TicketAuthMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        query = parse_qs(scope["query_string"].decode("ascii", errors="ignore"))
        groups = await ticket_groups(query.get("ticket", [""])[0])
        return await self.app({**scope, "ticket_groups": groups}, receive, send)


class EventsConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.subscriptions = self.scope["ticket_groups"]
        if not self.subscriptions:
            await self.close(code=4401)
            return
        for group in self.subscriptions:
            await self.channel_layer.group_add(group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        for group in self.subscriptions:
            await self.channel_layer.group_discard(group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if isinstance(content, dict) and content.get("event") == "ping":
            await self.send_json({"event": "pong"})

    async def genco_event(self, message):
        await self.send_json(message["payload"])


websocket_urlpatterns = [path("ws/events/", EventsConsumer.as_asgi())]
