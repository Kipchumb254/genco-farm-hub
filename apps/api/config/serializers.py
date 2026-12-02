from rest_framework import serializers


class ProgrammeRow(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class Profile(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    role = serializers.CharField()
    phone = serializers.CharField(allow_blank=True)
    email = serializers.EmailField(allow_blank=True)
    can_manage_orders = serializers.BooleanField()
    programmes = ProgrammeRow(many=True)


class Ticket(serializers.Serializer):
    ticket = serializers.CharField()


class PasswordChange(serializers.Serializer):
    current_password = serializers.CharField(
        write_only=True, max_length=256, trim_whitespace=False
    )
    new_password = serializers.CharField(
        write_only=True, max_length=256, trim_whitespace=False
    )
