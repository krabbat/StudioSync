"""Authenticated encryption for integration credentials at the ORM boundary.

The database never receives the plaintext. The application keeps its existing
Python interface; the stable Django SECRET_KEY is held outside PostgreSQL.
"""
import base64
import hashlib
from copy import deepcopy

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import models
from django.db.models.fields.json import KeyTransform

from apps.core.security import SECRET_PREFERENCE_KEYS

PREFIX = "ssenc:v1:"


def _cipher():
    key = hashlib.sha256(("studiosync-integration-secrets-v1:" + settings.SECRET_KEY).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt_secret(value):
    if not value:
        return value
    if not isinstance(value, str):
        raise ValueError("Integration credentials must be strings.")
    if value.startswith(PREFIX):
        # Validate existing ciphertext instead of silently accepting corrupt data.
        decrypt_secret(value)
        return value
    return PREFIX + _cipher().encrypt(value.encode()).decode()


def decrypt_secret(value):
    if isinstance(value, str) and value.startswith(PREFIX):
        try:
            return _cipher().decrypt(value[len(PREFIX):].encode()).decode()
        except InvalidToken as exc:
            raise ValueError("Integration credential cannot be decrypted with the configured key.") from exc
    return value


def transform_preferences(value, transform):
    if not isinstance(value, dict):
        return value
    result = deepcopy(value)
    technical = result.get("technical")
    if isinstance(technical, dict):
        for key in SECRET_PREFERENCE_KEYS:
            if key in technical:
                technical[key] = transform(technical[key])
    return result


class EncryptedPreferencesField(models.JSONField):
    def get_db_prep_value(self, value, connection, prepared=False):
        return super().get_db_prep_value(
            transform_preferences(value, encrypt_secret), connection, prepared
        )

    def from_db_value(self, value, expression, connection):
        value = super().from_db_value(value, expression, connection)
        if isinstance(expression, KeyTransform):
            # A selected JSON subvalue is not the complete preference object.
            # Technical credentials must be loaded through the full field.
            return value
        return transform_preferences(value, decrypt_secret)

    def value_from_object(self, obj):
        # Django fixture/backup serialization must not expose credentials.
        return transform_preferences(super().value_from_object(obj), encrypt_secret)


class EncryptedSecretField(models.TextField):
    def get_prep_value(self, value):
        return encrypt_secret(super().get_prep_value(value))

    def from_db_value(self, value, expression, connection):
        return decrypt_secret(value)

    def value_from_object(self, obj):
        return encrypt_secret(super().value_from_object(obj))
