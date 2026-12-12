from io import StringIO
from uuid import uuid4

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from apps.core.models import Studio, User
from apps.lessons.models import TeachingConceptBlock, TeachingConceptProfile
from apps.lessons.teaching_concept_serializers import SharedBlockSerializer, empty_state
from apps.lessons.teaching_library import load_library, stable_id


def catalog():
    manifest, records, sha = load_library()
    return manifest, records, sha


def run(studio, *, apply=False, expected_new=None, expected_count=None, expected_sha=None):
    manifest, _, sha = catalog()
    output = StringIO()
    kwargs = {"studio": studio.pk, "expected_count": expected_count if expected_count is not None else manifest["count"],
              "stdout": output}
    if apply:
        kwargs.update(apply=True, expected_new=expected_new, expected_sha=expected_sha or sha)
    call_command("import_teaching_library", **kwargs)
    return output.getvalue()


def test_catalog_is_complete_and_matches_api():
    manifest, records, sha = catalog()
    assert manifest["count"] == len(records) >= 20
    assert len(sha) == 64
    for _, payload in records:
        serializer = SharedBlockSerializer(data=payload)
        assert serializer.is_valid(), serializer.errors
    studio = uuid4()
    sid = records[0][0]
    assert stable_id(studio, sid) == stable_id(str(studio), sid)
    assert stable_id(studio, sid) != stable_id(uuid4(), sid)


@pytest.mark.django_db
def test_preview_repeat_and_preserve_existing(studio, student):
    count = catalog()[0]["count"]
    profile = TeachingConceptProfile.objects.create(student=student, state=empty_state(), revision=3)
    manual = TeachingConceptBlock.objects.create(studio=studio, title="Manual example", topics=["rhythm:pulse"])
    assert "Preview only" in run(studio)
    assert TeachingConceptBlock.objects.filter(studio=studio).count() == 1
    run(studio, apply=True, expected_new=count)
    assert TeachingConceptBlock.objects.filter(studio=studio).count() == count + 1
    sid = catalog()[1][0][0]
    row = TeachingConceptBlock.objects.get(pk=stable_id(studio.pk, sid))
    row.title = "My edited block"
    row.save(update_fields=["title"])
    assert "preserved: 1" in run(studio, apply=True, expected_new=0)
    row.refresh_from_db()
    manual.refresh_from_db()
    profile.refresh_from_db()
    assert row.title == "My edited block"
    assert manual.title == "Manual example"
    assert profile.revision == 3 and profile.state == empty_state()
    assert TeachingConceptBlock.objects.filter(studio=studio).count() == count + 1


@pytest.mark.django_db
def test_manual_duplicate_and_bad_checksum_block_all_writes(studio):
    count = catalog()[0]["count"]
    payload = catalog()[1][0][1]
    row = TeachingConceptBlock.objects.create(studio=studio, **payload)
    with pytest.raises(CommandError, match="Resolve conflicts"):
        run(studio, apply=True, expected_new=count - 1)
    assert list(TeachingConceptBlock.objects.filter(studio=studio).values_list("pk", flat=True)) == [row.pk]
    row.delete()
    with pytest.raises(CommandError, match="checksum"):
        run(studio, apply=True, expected_new=count, expected_sha="0" * 64)
    with pytest.raises(CommandError, match="New row count"):
        run(studio, apply=True, expected_new=0)
    assert not TeachingConceptBlock.objects.filter(studio=studio).exists()


@pytest.mark.django_db
def test_studio_scope(studio):
    owner = User.objects.create_user(email="library-outside@example.test", role="admin")
    other = Studio.objects.create(owner=owner, name="Outside")
    count = catalog()[0]["count"]
    payload = catalog()[1][0][1]
    foreign = TeachingConceptBlock.objects.create(studio=other, **payload)
    run(studio, apply=True, expected_new=count)
    assert TeachingConceptBlock.objects.filter(studio=studio).count() == count
    assert list(TeachingConceptBlock.objects.filter(studio=other).values_list("pk", flat=True)) == [foreign.pk]
    with pytest.raises(CommandError, match="exactly one studio"):
        call_command("import_teaching_library", only_studio=True, expected_count=count)
