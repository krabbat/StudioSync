"""Legacy unencrypted browser backups are not accessible."""
import pytest
from django.urls import reverse
from rest_framework.test import APIClient


@pytest.mark.django_db
@pytest.mark.parametrize("name,method", [("system-export","get"),("system-import","post")])
def test_legacy_backup_is_disabled(name, method, authenticated_client, student_authenticated_client, teacher_authenticated_client):
    url = reverse(name)
    for client in (authenticated_client, student_authenticated_client, teacher_authenticated_client):
        assert getattr(client, method)(url).status_code == 403
    assert getattr(APIClient(), method)(url).status_code == 401
