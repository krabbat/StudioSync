"""Regression tests for credentials at rest and object-scoped profile photos."""
import importlib
import io
import json
from types import SimpleNamespace

import pytest
from django.core.management import call_command
from django.core import serializers
from django.db import connection
from django.db.migrations.loader import MigrationLoader
from rest_framework.test import APIClient

from apps.billing.models import PaymentReconciliationConfig
from apps.core.models import Family, FamilyAccess, Student, User

SECRETS = {
    "smtp_password": "smtp-fixture-secret-01",
    "imap_password": "imap-fixture-secret-02",
    "icloud_app_password": "icloud-fixture-secret-03",
    "ha_access_token": "ha-fixture-secret-04",
    "sms_auth_token": "sms-fixture-secret-05",
}
PAYPAL = "paypal-fixture-secret-06"


def raw_values(user, config):
    with connection.cursor() as cursor:
        cursor.execute("SELECT preferences FROM users WHERE id = %s", [str(user.pk)])
        prefs = cursor.fetchone()[0]
        cursor.execute("SELECT paypal_secret FROM billing_paymentreconciliationconfig WHERE id = %s", [config.pk])
        secret = cursor.fetchone()[0]
    return json.loads(prefs) if isinstance(prefs, str) else prefs, secret


@pytest.mark.django_db
def test_orm_writes_encrypt_and_reads_decrypt(studio, admin_user, authenticated_client):
    admin_user.preferences = {"technical": {**SECRETS, "smtp_host": "smtp.example.org"}, "theme": "dark"}
    admin_user.save(update_fields=["preferences"])
    config = PaymentReconciliationConfig.objects.create(studio=studio, paypal_secret=PAYPAL)
    prefs, secret = raw_values(admin_user, config)
    assert all(prefs["technical"][key].startswith("ssenc:v1:") for key in SECRETS)
    assert all(value not in json.dumps(prefs) for value in SECRETS.values())
    assert secret.startswith("ssenc:v1:") and PAYPAL not in secret
    assert prefs["theme"] == "dark"
    admin_user.refresh_from_db()
    config.refresh_from_db()
    assert all(admin_user.preferences["technical"][k] == v for k,v in SECRETS.items())
    assert config.paypal_secret == PAYPAL
    res = authenticated_client.get("/api/core/users/me/")
    assert res.status_code == 200
    for key in SECRETS:
        assert key not in res.data["preferences"]["technical"]
        assert res.data["preferences"]["technical"][key+"_set"] is True
    exported = authenticated_client.get("/api/core/gdpr/export-data/")
    assert exported.status_code == 200
    assert all(v.encode() not in exported.content for v in SECRETS.values())
    # Fixture exports must also preserve ciphertext rather than clear credentials.
    fixture = serializers.serialize("json", [admin_user, config])
    assert all(v not in fixture for v in [*SECRETS.values(), PAYPAL])
    assert "ssenc:v1:" in fixture


@pytest.mark.django_db
def test_migrations_convert_existing_plaintext(studio, admin_user):
    config = PaymentReconciliationConfig.objects.create(studio=studio)
    # Historical model states still have the original unencrypted field classes.
    state = MigrationLoader(connection).project_state([
        ("core", "0034_two_factor_settings"),
        ("billing", "0020_reconciliation_rules"),
    ])
    old_user = state.apps.get_model("core", "User")
    old_config = state.apps.get_model("billing", "PaymentReconciliationConfig")
    old_user.objects.filter(pk=admin_user.pk).update(preferences={"technical": SECRETS})
    old_config.objects.filter(pk=config.pk).update(paypal_secret=PAYPAL)
    prefs, secret = raw_values(admin_user, config)
    assert prefs["technical"] == SECRETS and secret == PAYPAL
    editor = SimpleNamespace(connection=connection)
    for module in ("apps.core.migrations.0035_encrypt_integration_preferences",
                   "apps.billing.migrations.0021_encrypt_paypal_secret"):
        migration = importlib.import_module(module)
        migration.forwards(state.apps, editor)
    prefs, secret = raw_values(admin_user, config)
    assert all(prefs["technical"][key].startswith("ssenc:v1:") for key in SECRETS)
    assert secret.startswith("ssenc:v1:")
    admin_user.refresh_from_db()
    config.refresh_from_db()
    assert admin_user.preferences["technical"] == SECRETS
    assert config.paypal_secret == PAYPAL


@pytest.mark.django_db
def test_avatar_access_is_not_public(studio, admin_user, student, student_authenticated_client, authenticated_client, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    folder = tmp_path / "avatars"
    folder.mkdir()
    (folder / "student.jpg").write_bytes(b"test-image")
    student.user.avatar = "avatars/student.jpg"
    student.user.save(update_fields=["avatar"])
    other = User.objects.create_user(email="avatar-other@test.com", password="TestPassword123!",
        role="student", first_name="Other", last_name="Student", is_approved=True)
    Student.objects.create(user=other, studio=studio)
    path = "/media/avatars/student.jpg"
    assert APIClient().get(path).status_code == 401
    c = APIClient()
    c.force_authenticate(other)
    assert c.get(path).status_code == 404
    assert student_authenticated_client.get(path).status_code == 200
    result = authenticated_client.get(path)
    assert result.status_code == 200
    assert result["Cache-Control"] == "private, no-store"
    parent = User.objects.create_user(email="avatar-parent@test.com", password="TestPassword123!",
        role="parent", first_name="Parent", last_name="Test", is_approved=True)
    family = Family.objects.create(studio=studio, name="Avatar family")
    student.family = family
    student.save(update_fields=["family"])
    grant = FamilyAccess.objects.create(family=family, user=parent)
    grant.students.add(student)
    c.force_authenticate(parent)
    assert c.get(path).status_code == 200
    from django.utils import timezone
    grant.revoked_at = timezone.now()
    grant.save(update_fields=["revoked_at"])
    assert c.get(path).status_code == 404
