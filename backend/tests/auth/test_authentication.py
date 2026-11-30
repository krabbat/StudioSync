"""
Tests for authentication endpoints (registration, login, token refresh).
"""

from django.contrib.auth import get_user_model
from email.utils import formataddr
from unittest.mock import patch
from django.urls import reverse

import pytest
from rest_framework import status

User = get_user_model()


@pytest.mark.auth
@pytest.mark.django_db
class TestUserRegistration:
    """Accounts are created by the teacher, never through public signup."""

    @pytest.mark.parametrize("role", ["student", "parent", "teacher", "admin"])
    def test_public_registration_forbidden_for_every_role(self, api_client, role):
        before = User.objects.count()
        response = api_client.post(
            reverse("register"),
            {
                "email": "uninvited@test.com",
                "password": "testpass123",
                "first_name": "New",
                "last_name": "User",
                "role": role,
            },
            format="json",
        )
        assert response.status_code == status.HTTP_403_FORBIDDEN
        assert User.objects.count() == before


@pytest.mark.auth
@pytest.mark.django_db
class TestUserLogin:
    """Test user login functionality."""

    def test_login_with_valid_credentials(self, api_client, admin_user):
        """Test login with valid credentials returns tokens."""
        url = reverse("token_obtain_pair")
        data = {"email": "admin@test.com", "password": "testpass123"}
        response = api_client.post(url, data, format="json")

        assert response.status_code == status.HTTP_200_OK
        assert "access" in response.data
        assert "refresh" in response.data

    def test_login_with_invalid_credentials(self, api_client, admin_user):
        """Test login with invalid credentials fails."""
        url = reverse("token_obtain_pair")
        data = {"email": "admin@test.com", "password": "wrongpassword"}
        response = api_client.post(url, data, format="json")

        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_login_with_nonexistent_user(self, api_client):
        """Test login with non-existent user fails."""
        url = reverse("token_obtain_pair")
        data = {"email": "nonexistent@test.com", "password": "testpass123"}
        response = api_client.post(url, data, format="json")

        assert response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.auth
@pytest.mark.django_db
class TestTokenRefresh:
    """Test JWT token refresh functionality."""

    def test_refresh_token_success(self, api_client, admin_user):
        """Test successful token refresh."""
        # First, get tokens
        login_url = reverse("token_obtain_pair")
        login_data = {"email": "admin@test.com", "password": "testpass123"}
        login_response = api_client.post(login_url, login_data, format="json")
        refresh_token = login_response.data["refresh"]

        # Now refresh the token
        refresh_url = reverse("token_refresh")
        refresh_data = {"refresh": refresh_token}
        response = api_client.post(refresh_url, refresh_data, format="json")

        assert response.status_code == status.HTTP_200_OK
        assert "access" in response.data

    def test_refresh_token_with_invalid_token(self, api_client):
        """Test token refresh with invalid token fails."""
        refresh_url = reverse("token_refresh")
        refresh_data = {"refresh": "invalid_token_string"}
        response = api_client.post(refresh_url, refresh_data, format="json")

        assert response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.auth
@pytest.mark.django_db
def test_password_reset_sender_uses_studio_name_not_legacy_smtp_name(api_client, admin_user, studio):
    studio.name = "MUSart - Musikunterricht"
    studio.save(update_fields=["name"])
    admin_user.preferences = {"technical": {
        "smtp_from_email": "musikunterricht@example.org",
        "smtp_from_name": "Veralteter SMTP-Absendername",
    }}
    admin_user.save(update_fields=["preferences"])

    with patch("apps.auth.views.send_mail") as send_mail:
        response = api_client.post(
            reverse("password_reset"), {"email": admin_user.email}, format="json",
        )

    assert response.status_code == 200, response.data
    send_mail.assert_called_once()
    assert send_mail.call_args.args[2] == formataddr(
        ("MUSart - Musikunterricht", "musikunterricht@example.org")
    )


@pytest.mark.auth
@pytest.mark.django_db
def test_rotated_session_can_be_revoked(api_client, admin_user):
    from apps.core.security import revoke_user_tokens
    from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
    from rest_framework_simplejwt.tokens import RefreshToken
    response = api_client.post(reverse("token_obtain_pair"), {"email":admin_user.email,"password":"testpass123"},format="json")
    assert response.status_code == 200
    first = response.data["refresh"]
    response = api_client.post(reverse("token_refresh"), {"refresh":first},format="json")
    assert response.status_code == 200, response.data
    rotated = response.data["refresh"]
    assert OutstandingToken.objects.filter(jti=RefreshToken(rotated)["jti"], user=admin_user).exists()
    revoke_user_tokens(admin_user)
    assert api_client.post(reverse("token_refresh"), {"refresh":rotated},format="json").status_code == 401


@pytest.mark.auth
@pytest.mark.django_db
def test_logout_blacklists_refresh_token(api_client, admin_user):
    response = api_client.post(reverse("token_obtain_pair"), {"email":admin_user.email,"password":"testpass123"},format="json")
    assert response.status_code == 200
    refresh = response.data["refresh"]
    assert api_client.post(reverse("token_logout"), {"refresh":refresh},format="json").status_code == 200
    assert api_client.post(reverse("token_refresh"), {"refresh":refresh},format="json").status_code == 401


@pytest.mark.auth
@pytest.mark.django_db
def test_totp_enrollment_login_recovery_and_old_tokens(api_client, admin_user):
    import pyotp
    from apps.core.models import TwoFactorSettings
    from apps.auth.two_factor import decrypt
    login = {"email":admin_user.email,"password":"testpass123"}
    first = api_client.post(reverse("token_obtain_pair"),login,format="json").data
    api_client.credentials(HTTP_AUTHORIZATION="Bearer "+first["access"])
    setup = api_client.post(reverse("two_factor"),{"action":"setup","password":"testpass123"},format="json")
    assert setup.status_code==200,setup.data
    secret = setup.data["secret"]
    confirm = api_client.post(reverse("two_factor"),{"action":"confirm","password":"testpass123","code":pyotp.TOTP(secret).now()},format="json")
    assert confirm.status_code==200,confirm.data
    assert len(confirm.data["recovery_codes"])==10
    state=TwoFactorSettings.objects.get(user=admin_user)
    assert state.secret!=secret and decrypt(state.secret)==secret
    assert api_client.get(reverse("user_me")).status_code==401
    api_client.credentials()
    assert api_client.post(reverse("token_obtain_pair"),login,format="json").status_code==401
    code=confirm.data["recovery_codes"][0]
    response=api_client.post(reverse("token_obtain_pair"),{**login,"otp":code},format="json")
    assert response.status_code==200,response.data
    assert api_client.post(reverse("token_obtain_pair"),{**login,"otp":code},format="json").status_code==401
    rotated=api_client.post(reverse("token_refresh"),{"refresh":response.data["refresh"]},format="json")
    assert rotated.status_code==200,rotated.data
    api_client.credentials(HTTP_AUTHORIZATION="Bearer "+rotated.data["access"])
    assert api_client.get(reverse("user_me")).status_code==200


@pytest.mark.auth
@pytest.mark.django_db
def test_admin_mfa_enforcement_rejects_unenrolled_login_and_refresh(api_client, admin_user, settings):
    login = {"email":admin_user.email,"password":"testpass123"}
    pair = api_client.post(reverse("token_obtain_pair"),login,format="json").data
    settings.REQUIRE_ADMIN_2FA = True
    assert api_client.post(reverse("token_obtain_pair"),login,format="json").status_code==403
    assert api_client.post(reverse("token_refresh"),{"refresh":pair["refresh"]},format="json").status_code==401
    api_client.credentials(HTTP_AUTHORIZATION="Bearer "+pair["access"])
    assert api_client.get(reverse("user_me")).status_code==401
