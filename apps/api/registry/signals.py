from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from core.caching.services import bump
from realtime.events import programme_event
from .models import (
    AnimalHealthActivity,
    DeletedRecord,
    Farmer,
    Offtake,
    Programme,
    Reference,
    Registration,
)


@receiver(post_save, sender=Farmer)
def farmer_changed(sender, instance, created, raw=False, **kwargs):
    if raw:
        return
    ids = list(instance.registrations.values_list("programme_id", flat=True).distinct())
    bump("farmers", ids)
    for pk in ids:
        programme_event(
            pk, "farmer.created" if created else "farmer.updated", instance.pk
        )


@receiver(post_delete, sender=Farmer)
def farmer_deleted(sender, instance, **kwargs):
    DeletedRecord.objects.create(farmer_id=instance.pk)
    bump("farmers")


@receiver(pre_save, sender=Registration)
def prior_registration(sender, instance, raw=False, **kwargs):
    instance.prior = (
        sender.objects.filter(pk=instance.pk)
        .values_list("programme_id", "farmer_id")
        .first()
        if instance.pk and not raw
        else None
    )


@receiver(post_save, sender=Registration)
@receiver(post_delete, sender=Registration)
def registration_changed(sender, instance, signal, raw=False, **kwargs):
    if raw:
        return
    from django.utils import timezone

    previous = getattr(instance, "prior", None)
    current = (instance.programme_id, instance.farmer_id)
    affected = {current, previous} - {None}
    for programme_id, farmer_id in affected:
        Farmer.objects.filter(pk=farmer_id).update(updated_at=timezone.now())
        if (
            signal == post_delete or current != (programme_id, farmer_id)
        ) and not Registration.objects.filter(
            programme_id=programme_id,
            farmer_id=farmer_id,
        ).exists():
            DeletedRecord.objects.create(farmer_id=farmer_id, programme_id=programme_id)
    bump("farmers", [programme_id for programme_id, _ in affected])


@receiver(post_save, sender=Programme)
@receiver(post_delete, sender=Programme)
@receiver(post_save, sender=Reference)
@receiver(post_delete, sender=Reference)
def reference_changed(sender, instance, **kwargs):
    pk = instance.pk if sender is Programme else instance.programme_id
    if pk is None:
        bump("reference", ["public"])
    else:
        bump("reference", [pk])


@receiver(post_save, sender=AnimalHealthActivity)
@receiver(post_save, sender=Offtake)
def event_created(sender, instance, created, raw=False, **kwargs):
    if created and not raw:
        programme_event(
            instance.programme_id,
            "offtake.created" if sender is Offtake else "activity.created",
            instance.pk,
        )
