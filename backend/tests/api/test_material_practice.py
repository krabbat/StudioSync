from uuid import uuid4

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.core.models import Student, User
from apps.resources.models import MaterialPdfMark, MaterialPlayback, MaterialPracticePair, Resource


pytestmark = pytest.mark.django_db


def client(user):
    result = APIClient()
    result.force_authenticate(user=user)
    return result


def entry(resource, action):
    return f"/api/resources/library/{resource.pk}/{action}/"


@pytest.fixture
def practice_files(settings, tmp_path, studio, student, admin_user):
    settings.MEDIA_ROOT = str(tmp_path)
    return {
        label: Resource.objects.create(
            studio=studio, folder=folder, title=label, uploaded_by=admin_user,
            resource_type=kind, file=SimpleUploadedFile(filename, data), is_public=label == "original",
        )
        for label, folder, kind, filename, data in [
            ("copy", student.material_folder, "pdf", "copy.pdf", b"%PDF-1.6 original"),
            ("original", None, "pdf", "original.pdf", b"%PDF-1.6 original"),
            ("audio", student.material_folder, "audio", "song.mp3", b"sample audio"),
            ("hidden", None, "audio", "hidden.mp3", b"private sample audio"),
        ]
    }


def test_pair_and_playback_are_private_and_recheck_both_files(practice_files, studio, student, admin_user):
    own, admin = client(student.user), client(admin_user)
    pdf, audio = practice_files["copy"], practice_files["audio"]
    pair, position = entry(pdf, "practice-pair"), entry(audio, "playback")
    assert own.put(pair, {"audio": practice_files["hidden"].pk}, format="json").status_code == 404
    assert own.put(pair, {"audio": pdf.pk}, format="json").status_code == 404
    assert own.put(pair, {"audio": audio.pk}, format="json").status_code == 200
    assert own.get(pair).data["audio"]["id"] == str(audio.pk)
    assert admin.get(pair).data == {"audio": None}
    assert own.put(position, {"position": 36.5}, format="json").data == {"position": 36.5}
    assert own.put(position, {"position": "NaN"}, format="json").status_code == 400
    assert admin.get(position).data == {"position": 0}
    assert own.get(entry(pdf, "playback")).status_code == 404

    audio.folder = None
    audio.save(update_fields=["folder"])
    assert own.get(pair).data == {"audio": None}
    assert own.get(position).status_code == 404
    audio.delete()
    assert not MaterialPlayback.objects.exists()
    assert not MaterialPracticePair.objects.exists()


def test_pdf_marks_are_versioned_and_keep_original_bytes(practice_files, studio, student, admin_user, teacher):
    pdf = practice_files["copy"]
    stranger = Student.objects.create(
        studio=studio, user=User.objects.create_user(email="stranger@example.test", role="student"),
    )
    own, admin = client(student.user), client(admin_user)
    marks = entry(pdf, "pdf-marks")
    for actor in [None, stranger.user, teacher.user]:
        denied = client(actor).get(marks)
        assert denied.status_code in {401, 403, 404}
    assert own.get(entry(practice_files["original"], "pdf-marks")).status_code == 404
    assert admin.get(entry(practice_files["original"], "pdf-marks")).status_code == 404
    first = admin.get(marks).data
    author_mark = {"id": str(uuid4()), "page": 2, "kind": "pen", "width": 3,
                   "color": "#000000", "points": [[10, 20], [30, 40]]}
    baseline = {"version": first["version"], "upsert": [], "remove": []}
    assert admin.patch(marks, {**baseline, "upsert": [author_mark]}, format="json").status_code == 204
    assert own.get(marks).data["marks"][0]["can_edit"] is False
    assert own.patch(marks, {**baseline, "upsert": [{**author_mark, "page": 1}]}, format="json").status_code == 403
    assert own.patch(marks, {**baseline, "remove": [author_mark["id"]]}, format="json").status_code == 403
    student_mark = {**author_mark, "id": str(uuid4())}
    assert own.patch(marks, {**baseline, "upsert": [student_mark]}, format="json").status_code == 204
    assert own.patch(marks, {**baseline, "upsert": [{**student_mark, "page": 3}]}, format="json").status_code == 204
    assert admin.patch(marks, {**baseline, "remove": [student_mark["id"]]}, format="json").status_code == 204
    with pdf.file.open("rb") as bytes_file:
        assert bytes_file.read() == b"%PDF-1.6 original"

    pdf.file.save("replacement.pdf", SimpleUploadedFile("replacement.pdf", b"%PDF-1.7 replacement"))
    assert own.get(marks).data["marks"] == []
    assert own.patch(marks, {**baseline, "upsert": [student_mark]}, format="json").status_code == 409
    pdf.delete()
    assert not MaterialPdfMark.objects.exists()


def test_musicxml_requires_score_content_even_for_mxl(settings, tmp_path, admin_user, studio):
    from io import BytesIO
    from zipfile import ZIP_DEFLATED, ZipFile

    settings.MEDIA_ROOT = str(tmp_path)
    score = b'<?xml version="1.0"?><score-partwise version="4.0"></score-partwise>'
    mxl = BytesIO()
    with ZipFile(mxl, "w", ZIP_DEFLATED) as archive:
        archive.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>')
        archive.writestr("score.musicxml", score)

    for name, data, expected in [
        ("export.xml", score, True),
        ("score.musicxml", score, True),
        ("compressed.mxl", mxl.getvalue(), True),
        ("configuration.xml", b"<configuration/>", False),
        ("unrelated.mxl", b"unrelated", False),
        ("entity.musicxml", b'<!DOCTYPE score-partwise [<!ENTITY x "x">]><score-partwise/>', False),
    ]:
        resource = Resource.objects.create(
            studio=studio, title=name, resource_type="other", file=SimpleUploadedFile(name, data),
        )
        result = client(admin_user).get(f"/api/resources/library/{resource.pk}/")
        assert result.status_code == 200 and result.data["is_musicxml"] is expected


def test_reverse_pair_lookup_and_image_scores(practice_files, studio, student, admin_user):
    own, admin = client(student.user), client(admin_user)
    pdf, audio = practice_files["copy"], practice_files["audio"]
    image = Resource.objects.create(
        studio=studio, folder=student.material_folder, title="score image",
        uploaded_by=admin_user, resource_type="image",
        file=SimpleUploadedFile("score.png", b"sample image"),
    )
    reverse = entry(audio, "practice-pair")
    assert own.get(reverse).data == {"pdf": None}
    assert own.put(entry(pdf, "practice-pair"), {"audio": audio.pk}, format="json").status_code == 200
    assert own.get(reverse).data["pdf"]["id"] == str(pdf.pk)
    assert own.put(entry(image, "practice-pair"), {"audio": audio.pk}, format="json").status_code == 200
    assert own.get(reverse).data["pdf"]["id"] == str(image.pk)
    assert admin.get(reverse).data == {"pdf": None}
    assert own.put(entry(pdf, "practice-pair"), {"audio": audio.pk}, format="json").status_code == 200
    assert own.get(reverse).data["pdf"]["id"] == str(pdf.pk)
    assert own.delete(entry(pdf, "practice-pair")).status_code == 204
    assert own.get(reverse).data["pdf"]["id"] == str(image.pk)
    image.folder = None
    image.save(update_fields=["folder"])
    assert own.get(reverse).data == {"pdf": None}
