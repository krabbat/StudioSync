from django.contrib.auth import get_user_model
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.utils import datetime_from_epoch

User = get_user_model()


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)
        if not self.user.is_approved:
            raise serializers.ValidationError(
                "Your account is pending approval by an administrator. Please wait for an email confirmation before you can log in."
            )
        return data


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
    def validate(self, attrs):
        old = RefreshToken(attrs["refresh"])
        user = User.objects.filter(pk=old["user_id"], is_active=True, is_approved=True).first()
        if user is None:
            from rest_framework_simplejwt.exceptions import InvalidToken
            raise InvalidToken("Sitzung nicht mehr gültig.")
        data = super().validate(attrs)
        if data.get("refresh"):
            new = RefreshToken(data["refresh"])
            OutstandingToken.objects.get_or_create(
                jti=new["jti"], defaults={"user": user, "token": str(new),
                    "created_at": datetime_from_epoch(new["iat"]), "expires_at": datetime_from_epoch(new["exp"])})
        return data
