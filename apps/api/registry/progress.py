from calendar import monthrange
from collections import Counter

from django.db.models import Count, Exists, Max, OuterRef, Q, Sum
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.generics import GenericAPIView
from rest_framework.response import Response

from .models import FodderGroup, Offtake, Registration, SyncReceipt, Training


class RegistrationProgress(serializers.Serializer):
    female = serializers.IntegerField()
    male = serializers.IntegerField()
    other = serializers.IntegerField()
    daily = serializers.ListField(child=serializers.IntegerField())
    weekly = serializers.ListField(child=serializers.IntegerField())


class TrainingProgress(serializers.Serializer):
    sessions = serializers.IntegerField()
    female = serializers.IntegerField()
    male = serializers.IntegerField()


class ProgressLocation(serializers.Serializer):
    county = serializers.CharField()
    location = serializers.CharField()


class RegistrationLocation(ProgressLocation):
    count = serializers.IntegerField()


class RecentLocation(ProgressLocation):
    date = serializers.DateField()


class MonthlyProgress(serializers.Serializer):
    as_of = serializers.DateField()
    registrations = RegistrationProgress()
    training = TrainingProgress()
    registration_locations = RegistrationLocation(many=True)
    recent_locations = RecentLocation(many=True)


class MonthlyProgressView(GenericAPIView):
    @extend_schema(responses=MonthlyProgress)
    def get(self, request):
        today = timezone.localdate()
        month_start = today.replace(day=1)
        month_days = monthrange(today.year, today.month)[1]

        receipts = SyncReceipt.objects.filter(user=request.user)
        livestock = (
            Registration.objects.filter(
                Exists(receipts.filter(client_id=OuterRef("client_id"))),
                date__range=(month_start, today),
                is_legacy_fodder=False,
            )
            .order_by("pk")
            .values_list("date", "farmer_id", "farmer__gender", "county", "location")
        )
        fodder = (
            FodderGroup.farmers.through.objects.filter(
                Exists(receipts.filter(client_id=OuterRef("foddergroup__client_id"))),
                foddergroup__date__range=(month_start, today),
            )
            .order_by("pk")
            .values_list(
                "foddergroup__date",
                "farmer_id",
                "farmer__gender",
                "foddergroup__county",
                "foddergroup__location",
            )
        )

        first_enrollment = {}
        visits = {}

        def remember_visit(county, location, date):
            place = (county, location)
            if location and (place not in visits or date > visits[place]):
                visits[place] = date

        for enrollments in (livestock, fodder):
            for date, farmer_id, gender, county, location in enrollments.iterator():
                county, location = county.strip(), location.strip()
                remember_visit(county, location, date)
                previous = first_enrollment.get(farmer_id)
                if previous is None or date < previous[0]:
                    first_enrollment[farmer_id] = (date, gender, county, location)

        registrations = {"female": 0, "male": 0, "other": 0}
        daily = [0] * month_days
        weekly = [0] * 4
        location_counts = Counter()
        genders = {"f": "female", "female": "female", "m": "male", "male": "male"}
        for date, gender, county, location in first_enrollment.values():
            registrations[genders.get(gender.strip().casefold(), "other")] += 1
            daily[date.day - 1] += 1
            weekly[min((date.day - 1) // 7, 3)] += 1
            location_counts[county, location] += 1

        training_events = Training.objects.filter(
            officer=request.user, date__range=(month_start, today)
        )
        training = training_events.aggregate(
            sessions=Count("pk"),
            female=Sum("female_farmers", default=0),
            male=Sum("male_farmers", default=0),
        )
        offtakes = Offtake.objects.filter(
            Q(details__created_by_id=request.user.pk)
            | Q(Exists(receipts.filter(client_id=OuterRef("client_id")))),
            date__range=(month_start, today),
        )
        for events in (training_events, offtakes):
            for county, location, date in (
                events.order_by()
                .values("county", "location")
                .annotate(latest=Max("date"))
                .values_list("county", "location", "latest")
            ):
                remember_visit(county.strip(), location.strip(), date)
        registration_locations = [
            {"county": county, "location": location, "count": count}
            for (county, location), count in location_counts.most_common()
        ]
        recent_locations = [
            {"county": county, "location": location, "date": date}
            for (county, location), date in sorted(
                visits.items(), key=lambda item: (-item[1].toordinal(), item[0])
            )[:6]
        ]
        return Response(
            {
                "as_of": today,
                "registrations": {**registrations, "daily": daily, "weekly": weekly},
                "training": training,
                "registration_locations": registration_locations,
                "recent_locations": recent_locations,
            },
            headers={"Cache-Control": "private, no-store"},
        )
