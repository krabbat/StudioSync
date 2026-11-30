"""TOTP enrollment and validation. No external service receives the secret."""
import base64
import hashlib
import hmac
import io
import secrets
import uuid
from datetime import timedelta

import pyotp
import qrcode
from cryptography.fernet import Fernet
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers, permissions
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, Throttled
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.core.models import TwoFactorSettings
from apps.core.security import revoke_user_tokens


def required(user):
    return settings.REQUIRE_ADMIN_2FA and (user.role == "admin" or user.is_superuser)


def cipher():
    key = hashlib.sha256(("studiosync-totp-v1:" + settings.SECRET_KEY).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt(value):
    return cipher().encrypt(value.encode()).decode()


def decrypt(value):
    return cipher().decrypt(value.encode()).decode()


def recovery_hash(code):
    return hashlib.sha256(code.replace("-", "").strip().upper().encode()).hexdigest()


def token_allowed(user, token):
    if not user.is_active or not user.is_approved:
        return False
    state = TwoFactorSettings.objects.filter(user=user).first()
    if not state or not state.enabled:
        # A pending first enrollment must not invalidate the current session,
        # but disabling an established factor must revoke all older sessions.
        return not required(user) and (not state or state.last_counter < 0 or token.get("mfa_version") == str(state.version))
    return token.get("mfa_version") == str(state.version)


def issue_pair(user, state=None):
    refresh = RefreshToken.for_user(user)
    if state and (state.enabled or state.last_counter >= 0):
        refresh["mfa_version"] = str(state.version)
    return {"refresh": str(refresh), "access": str(refresh.access_token)}


def match_counter(secret, code, last=-1):
    if len(code) != 6 or not code.isascii() or not code.isdigit():
        return None
    totp = pyotp.TOTP(secret)
    current = int(timezone.now().timestamp()) // 30
    for counter in (current, current-1, current+1):
        if counter > last and hmac.compare_digest(totp.generate_otp(counter), code):
            return counter
    return None


def record_failure(state):
    state.failures += 1
    if state.failures >= 5:
        state.locked_until = timezone.now() + timedelta(minutes=5)
        state.failures = 0
    state.save(update_fields=["failures", "locked_until"])


def check_lock(state):
    if state.locked_until and state.locked_until > timezone.now():
        raise Throttled(wait=300, detail="Zu viele Versuche. Bitte in fünf Minuten erneut versuchen.")


def consume_code(state, code):
    check_lock(state)
    code = str(code or "").strip()
    counter = match_counter(decrypt(state.secret), code, state.last_counter)
    if counter is not None:
        state.last_counter = counter
    else:
        digest = recovery_hash(code)
        found = next((value for value in state.recovery_hashes if hmac.compare_digest(value, digest)), None)
        if not found:
            record_failure(state)
            return False
        state.recovery_hashes.remove(found)
    state.failures = 0
    state.locked_until = None
    state.save(update_fields=["last_counter", "recovery_hashes", "failures", "locked_until"])
    return True


def verify_step_up(user, code):
    with transaction.atomic():
        state = TwoFactorSettings.objects.select_for_update().filter(user=user, enabled=True).first()
        if not state:
            return not required(user)
        return consume_code(state, code)


def login_pair(user, code):
    with transaction.atomic():
        # Serialize logins with enrollment, including before a state row exists.
        user = type(user).objects.select_for_update().get(pk=user.pk)
        state = TwoFactorSettings.objects.select_for_update().filter(user=user).first()
        if state and state.enabled:
            if not code:
                raise AuthenticationFailed({"detail": "Bitte Sicherheitscode eingeben.", "code": "otp_required"})
            if consume_code(state, code):
                return issue_pair(user, state)
        elif required(user):
            raise PermissionDenied("Für Administratoren muss 2FA vor der externen Freigabe eingerichtet sein.")
        else:
            return issue_pair(user, state)
    raise AuthenticationFailed({"detail": "Sicherheitscode ungültig oder bereits verwendet.", "code": "otp_invalid"})


def status_payload(user, state):
    return {"enabled": bool(state and state.enabled), "required": required(user),
            "recovery_remaining": len(state.recovery_hashes) if state and state.enabled else 0}


class TwoFactorView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(status_payload(request.user, TwoFactorSettings.objects.filter(user=request.user).first()))

    def post(self, request):
        # Programmatic API keys cannot configure a user's login factors.
        from rest_framework_simplejwt.tokens import AccessToken
        if not isinstance(request.auth, AccessToken):
            raise PermissionDenied()
        action = request.data.get("action")
        user = request.user
        password = request.data.get("password")
        if not isinstance(password, str) or not user.check_password(password):
            raise serializers.ValidationError({"detail":"Aktuelles Passwort ist falsch."})
        result = None
        with transaction.atomic():
            user = type(user).objects.select_for_update().get(pk=user.pk)
            state, _ = TwoFactorSettings.objects.get_or_create(user=user)
            state = TwoFactorSettings.objects.select_for_update().get(pk=state.pk)
            check_lock(state)
            if action == "setup":
                if state.enabled:
                    raise serializers.ValidationError({"detail":"2FA ist bereits eingerichtet."})
                secret = pyotp.random_base32()
                state.pending_secret = encrypt(secret)
                state.pending_until = timezone.now() + timedelta(minutes=10)
                state.save(update_fields=["pending_secret", "pending_until"])
                uri = pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name="MUSart StudioSync")
                image = qrcode.make(uri)
                buffer = io.BytesIO()
                image.save(buffer, format="PNG")
                result = {"secret":secret, "qr_code":"data:image/png;base64,"+base64.b64encode(buffer.getvalue()).decode()}
            elif action == "confirm":
                if state.enabled or not state.pending_secret or not state.pending_until or state.pending_until < timezone.now():
                    raise serializers.ValidationError({"detail":"Einrichtung abgelaufen. Bitte neu beginnen."})
                counter = match_counter(decrypt(state.pending_secret), str(request.data.get("code") or "").strip())
                if counter is None:
                    record_failure(state)
                else:
                    codes = [secrets.token_hex(16).upper() for _ in range(10)]
                    state.secret = state.pending_secret
                    state.pending_secret = ""
                    state.pending_until = None
                    state.enabled = True
                    state.version = uuid.uuid4()
                    state.last_counter = counter
                    state.recovery_hashes = [recovery_hash(code) for code in codes]
                    state.failures = 0
                    state.locked_until = None
                    state.save()
                    revoke_user_tokens(user)
                    result = {**status_payload(user,state), "recovery_codes":codes, **issue_pair(user,state)}
            elif action in ("disable", "recovery", "revoke_others"):
                if not state.enabled:
                    raise serializers.ValidationError({"detail":"2FA ist nicht eingerichtet."})
                if action == "disable" and required(user):
                    raise PermissionDenied("2FA ist für Administratoren verpflichtend.")
                if consume_code(state, request.data.get("code")):
                    codes = None
                    if action == "disable":
                        state.enabled = False
                        state.secret = ""
                        state.recovery_hashes = []
                        state.pending_secret = ""
                        state.pending_until = None
                    elif action == "recovery":
                        codes = [secrets.token_hex(16).upper() for _ in range(10)]
                        state.recovery_hashes = [recovery_hash(code) for code in codes]
                    state.version = uuid.uuid4()
                    state.save()
                    revoke_user_tokens(user)
                    result = {**status_payload(user,state), **issue_pair(user,state)}
                    if codes:
                        result["recovery_codes"] = codes
            else:
                raise serializers.ValidationError({"detail":"Unbekannte Aktion."})
        if result is None:
            raise serializers.ValidationError({"detail":"Sicherheitscode ungültig oder bereits verwendet."})
        response = Response(result)
        response["Cache-Control"] = "no-store"
        return response
