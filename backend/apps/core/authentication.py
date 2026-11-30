from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

class APIKeyAuthentication(BaseAuthentication):
    """
    Authenticate via a StudioSync API key sent as:
      Authorization: Bearer ss_<key>
    or:
      X-Api-Key: ss_<key>
    """

    def authenticate(self, request):
        key = None
        auth_header = request.META.get("HTTP_AUTHORIZATION", "")
        if auth_header.startswith("Bearer ss_"):
            key = auth_header[len("Bearer "):]
        elif request.META.get("HTTP_X_API_KEY", "").startswith("ss_"):
            key = request.META["HTTP_X_API_KEY"]

        if not key:
            return None

        # API keys are intentionally unavailable on the MUSart deployment:
        # they would otherwise impersonate the administrator without MFA.
        raise AuthenticationFailed("API-key authentication is disabled.")


    def authenticate_header(self, request):
        return 'Bearer realm="StudioSync API"'


from rest_framework_simplejwt.authentication import JWTAuthentication


class TwoFactorJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        from apps.auth.two_factor import token_allowed
        if not token_allowed(user, validated_token):
            raise AuthenticationFailed("Sitzung nicht mehr gültig. Bitte erneut anmelden.")
        return user
