from datetime import datetime, timedelta, timezone

import pytest

from apps.lessons.models import Lesson


@pytest.mark.django_db
def test_planning_range_includes_every_lesson_start_on_selected_days(authenticated_client, studio, teacher, student):
    # Berlin spring DST weekend: Saturday midnight UTC+1 to Monday midnight UTC+2.
    start = datetime(2026, 3, 27, 23, tzinfo=timezone.utc)
    end = datetime(2026, 3, 29, 22, tzinfo=timezone.utc)
    def lesson(when):
        return Lesson(studio=studio, teacher=teacher, student=student, status="scheduled",
                      scheduled_start=when, scheduled_end=when + timedelta(minutes=45))
    before = lesson(start - timedelta(minutes=1))
    inside = [lesson(start + timedelta(hours=i)) for i in range(25)]
    last = lesson(end - timedelta(minutes=1))
    after = lesson(end)
    Lesson.objects.bulk_create([before, *inside, last, after])
    response = authenticated_client.get("/api/lessons/", {
        "start_date": start.isoformat(), "start_before": end.isoformat(),
    })
    assert response.status_code == 200, response.data
    assert isinstance(response.data, list)
    assert {str(row["id"]) for row in response.data} == {str(obj.pk) for obj in [*inside, last]}
    invalid = authenticated_client.get("/api/lessons/", {"start_date": end.isoformat(), "start_before": start.isoformat()})
    assert invalid.status_code == 400
