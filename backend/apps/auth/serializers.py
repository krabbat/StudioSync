from django.contrib.auth import get_user_model
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenObtainSerializer, TokenRefreshSerializer
from django.db import transaction
from .two_factor import login_pair, token_allowed
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.utils import datetime_from_epoch

User = get_user_model()


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    otp = serializers.CharField(required=False, allow_blank=True, max_length=64, write_only=True)

    def validate(self, attrs):
        TokenObtainSerializer.validate(self, attrs)
        if not self.user.is_approved:
            raise serializers.ValidationError(
                "Your account is pending approval by an administrator. Please wait for an email confirmation before you can log in."
            )
        return login_pair(self.user, attrs.get("otp"))


class UserSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(source="get_full_name", read_only=True)
    initials = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "full_name",
            "initials",
            "role",
            "avatar",
            "timezone",
            "is_staff",
        ]
        read_only_fields = ["email", "role", "is_staff"]

    def get_avatar(self, obj):
        if obj.avatar:
            return obj.avatar.url
        return None

    def get_initials(self, obj):
        first = obj.first_name[0] if obj.first_name else ""
        last = obj.last_name[0] if obj.last_name else ""
        return (first + last).upper()


class PersistentTokenRefreshSerializer(TokenRefreshSerializer):
    """Track rotated tokens so password resets and account revocation cover them."""
    @transaction.atomic
    def validate(self, attrs):
        old = RefreshToken(attrs["refresh"])
        user = User.objects.select_for_update().filter(pk=old["user_id"], is_active=True, is_approved=True).first()
        if user is None or not token_allowed(user, old):
            from rest_framework_simplejwt.exceptions import InvalidToken
            raise InvalidToken("Sitzung nicht mehr gültig.")
        data = super().validate(attrs)
        if data.get("refresh"):
            new = RefreshToken(data["refresh"])
            OutstandingToken.objects.get_or_create(
                jti=new["jti"], defaults={"user": user, "token": str(new),
                    "created_at": datetime_from_epoch(new["iat"]), "expires_at": datetime_from_epoch(new["exp"])})
        return data
