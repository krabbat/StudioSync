from urllib.parse import urlsplit

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.resources.uploads import MIB, validate_upload


def test_pdf_limit_and_existing_other_file_limit():
    # Size checks do not need a large in-memory allocation.
    for name in ("score.pdf", "song.mp3"):
        file = SimpleUploadedFile(name, b"example")
        file.size = 50 * MIB
        validate_upload(file)
        file.size += 1
        with pytest.raises(ValidationError):
            validate_upload(file)


def test_xml_only_accepts_safe_complete_musicxml():
    for name in ("score.xml", "score.musicxml"):
        valid = SimpleUploadedFile(name, b'<?xml version="1.0"?><score-partwise/>')
        validate_upload(valid)
        assert valid.read().startswith(b"<?xml")
        standard = SimpleUploadedFile(name, b'<?xml version="1.0"?><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd"><score-partwise/>')
        validate_upload(standard)
        for content in (
            b"<configuration/>",
            b"<score-partwise>",
            b"<score-partwise/><?xml-stylesheet href='https://example.test/a.xsl'?>",
            b'<!DOCTYPE score-partwise [<!ENTITY x "x">]><score-partwise>&x;</score-partwise>',
            b"<score-partwise/>garbage",
        ):
            with pytest.raises(ValidationError):
                validate_upload(SimpleUploadedFile(name, content))


@pytest.mark.django_db
def test_upload_preserves_title_and_serves_xml_as_attachment(settings, tmp_path, studio, admin_user):
    settings.MEDIA_ROOT = str(tmp_path)
    api = APIClient()
    api.force_authenticate(user=admin_user)
    response = api.post("/api/resources/library/bulk-upload/", {
        "files": [SimpleUploadedFile("ABBA - Mamma Mia.xml", b"<score-partwise/>")],
    }, format="multipart")
    assert response.status_code == 201
    resource = response.data["created"][0]
    assert resource["title"] == "ABBA - Mamma Mia"
    assert resource["is_musicxml"] is True
    media = api.get(urlsplit(resource["file_url"]).path)
    assert media.status_code == 200
    assert media["Content-Disposition"].startswith("attachment")
    assert media["Content-Type"] == "application/octet-stream"
    assert media["X-Content-Type-Options"] == "nosniff"
