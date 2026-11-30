from django.urls import re_path

from rest_framework_simplejwt.views import (
    TokenObtainPairView,
    TokenRefreshView,
    TokenVerifyView,
    TokenBlacklistView,
)

from .serializers import CustomTokenObtainPairSerializer, PersistentTokenRefreshSerializer
from .views import MeView, PasswordResetConfirmView, PasswordResetRequestView, RegisterView, AuthAnonThrottle
from .two_factor import TwoFactorView

class CustomTokenObtainPairView(TokenObtainPairView):
    serializer_class = CustomTokenObtainPairSerializer
    throttle_classes = [AuthAnonThrottle]

class PersistentTokenRefreshView(TokenRefreshView):
    serializer_class = PersistentTokenRefreshSerializer

urlpatterns = [
    re_path(r"^register/?$", RegisterView.as_view(), name="register"),
    re_path(r"^two-factor/?$", TwoFactorView.as_view(), name="two_factor"),
    re_path(r"^token/?$", CustomTokenObtainPairView.as_view(), name="token_obtain_pair"),
    re_path(r"^token/refresh/?$", PersistentTokenRefreshView.as_view(), name="token_refresh"),
    re_path(r"^token/logout/?$", TokenBlacklistView.as_view(), name="token_logout"),
    re_path(r"^token/verify/?$", TokenVerifyView.as_view(), name="token_verify"),
    re_path(r"^me/?$", MeView.as_view(), name="user_me"),
    re_path(r"^password/reset/?$", PasswordResetRequestView.as_view(), name="password_reset"),
    re_path(
        r"^password/reset/confirm/?$",
        PasswordResetConfirmView.as_view(),
        name="password_reset_confirm",
    ),
]
