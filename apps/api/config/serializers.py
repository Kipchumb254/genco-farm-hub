from rest_framework import serializers


class ProgrammeRow(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class Profile(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    role = serializers.CharField()
    programmes = ProgrammeRow(many=True)


class Ticket(serializers.Serializer):
    ticket = serializers.CharField()
