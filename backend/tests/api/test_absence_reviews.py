from datetime import timedelta
import pytest
from django.utils import timezone
from apps.core.models import TeachingContract
from apps.lessons.models import Lesson
from apps.students.lesson_account import lesson_account_response

def url(student):
    return f"/api/lessons/teaching-concept/students/{student.pk}/absence-reviews/"

@pytest.mark.django_db
def test_pending_absences_keep_quota_and_resolve_once(authenticated_client, student_authenticated_client, studio, teacher, student):
    now = timezone.now()
    day = timezone.localdate()
    TeachingContract.objects.create(student=student, contract_start_date=day-timedelta(days=30),
        contract_year_start=day-timedelta(days=30), lesson_minutes=45, monthly_amount=135)
    def lesson(days, **kwargs):
        start = now - timedelta(days=days)
        return Lesson.objects.create(studio=studio, teacher=teacher, student=student,
            scheduled_start=start, scheduled_end=start+timedelta(minutes=45), status="no_show",
            ha_finalized_at=now, ha_attendance={"attendance_seconds":0}, **kwargs)
    first, second, third, fourth = [lesson(days) for days in (5,4,3,2)]
    api = authenticated_client
    queue = api.get(url(student))
    assert queue.status_code == 200
    assert [row["id"] for row in queue.data] == [str(x.pk) for x in (first,second,third,fourth)]
    summary = lesson_account_response(student)["summary"]
    assert summary["credited"] == 4 and summary["delivered"] == 0
    assert student_authenticated_client.get(url(student)).status_code == 403
    assert api.post(url(student), {"lesson_id":str(first.pk),"reason":"other"}, format="json").status_code == 400
    cases = [(first,"student_cancelled",{},4,0),(second,"teacher_cancelled",{},3,0),
             (third,"tracking_error",{},3,1),(fourth,"other",{"credited":False,"comment":"Sonstiges"},2,1)]
    for row,reason,extra,credited,delivered in cases:
        data={"lesson_id":str(row.pk),"reason":reason,**extra}
        result=api.post(url(student),data,format="json")
        assert result.status_code==200, result.data
        row.refresh_from_db()
        assert row.ha_manual_override and row.ha_attendance["absence_resolution"]["reason"]==reason
        assert row.status == ("completed" if reason == "tracking_error" else "no_show")
        # No cancellation/deletion status is set by reviewing a historic absence.
        assert row.cancelled_at is None
        assert "actor" in row.ha_attendance["absence_resolution"]
        summary=lesson_account_response(student)["summary"]
        assert summary["credited"]==credited and summary["delivered"]==delivered
        assert api.post(url(student),data,format="json").status_code==409
    assert api.get(url(student)).data==[]
    manual = lesson(1, ha_manual_override=True)
    assert api.get(url(student)).data==[]
