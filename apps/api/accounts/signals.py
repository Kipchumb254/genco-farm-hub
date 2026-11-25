from django.core.cache import caches
from django.db import transaction
from django.db.models.signals import m2m_changed, post_delete, post_save
from django.dispatch import receiver

from .models import User


def invalidate(ids):
    keys = [f"auth-user:{pk}" for pk in ids]
    transaction.on_commit(lambda: caches["security"].delete_many(keys))


@receiver(post_save, sender=User)
@receiver(post_delete, sender=User)
def user_changed(sender, instance, **kwargs):
    invalidate([instance.pk])


@receiver(m2m_changed, sender=User.programmes.through)
def memberships_changed(sender, instance, action, reverse, pk_set, **kwargs):
    if reverse and action == "pre_clear":
        instance._genco_previous_users = list(
            instance.user_set.values_list("pk", flat=True)
        )
    if action.startswith("post_"):
        invalidate(
            (pk_set or getattr(instance, "_genco_previous_users", []))
            if reverse
            else [instance.pk]
        )
