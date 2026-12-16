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


@pytest.mark.django_db
def test_shared_absence_review_split_preserves_apple_and_each_quota(authenticated_client, student_authenticated_client, studio, teacher, student):
    from apps.core.models import Family, Student, User
    from apps.lessons.models import LessonParticipant
    now=timezone.now()
    day=timezone.localdate()
    family=Family.objects.create(studio=studio,name="Review family")
    student.family=family
    student.save(update_fields=["family"])
    sibling=Student.objects.create(studio=studio,family=family,
        user=User.objects.create_user(email="review-sibling@example.test",role="student",is_approved=True))
    for member in (student,sibling):
        TeachingContract.objects.create(student=member,contract_start_date=day-timedelta(days=30),
            contract_year_start=day-timedelta(days=30),lesson_minutes=45,monthly_amount=135)
    row=Lesson(studio=studio,teacher=teacher,teaching_family=family,lesson_type="group",
        scheduled_start=now-timedelta(hours=3),scheduled_end=now-timedelta(hours=2),
        status="no_show",ha_finalized_at=now,ha_attendance={"absence_review_required":True,"attendance_seconds":0})
    Lesson.objects.bulk_create([row])
    for member in (student,sibling):
        LessonParticipant.objects.create(lesson=row,student=member,name_snapshot=member.user.get_full_name())
    global_url="/api/lessons/teaching-concept/students/pending-absence-reviews/"
    api=authenticated_client
    queue=api.get(global_url)
    assert queue.status_code==200
    assert [item["id"] for item in queue.data]==[str(row.pk)]
    assert len(queue.data[0]["participants"])==2
    assert student_authenticated_client.get(global_url).status_code==403
    assert lesson_account_response(student)["summary"]["credited"]==0
    first=api.post(url(student),{"lesson_id":str(row.pk),"participant_id":str(student.pk),"reason":"student_cancelled"},format="json")
    assert first.status_code==200, first.data
    assert len(first.data["pending"][0]["participants"])==1
    assert lesson_account_response(student)["summary"]["credited"]==1
    assert lesson_account_response(sibling)["summary"]["credited"]==0
    second=api.post(url(student),{"lesson_id":str(row.pk),"reason":"tracking_error"},format="json")
    assert second.status_code==200,second.data
    row.refresh_from_db()
    assert row.status=="completed"
    assert row.cancelled_at is None
    assert row.participants.get(student=student).status=="student_cancelled"
    assert row.participants.get(student=sibling).status=="completed"
    assert lesson_account_response(student)["summary"]["delivered"]==0
    assert lesson_account_response(sibling)["summary"]["delivered"]==1
    assert api.get(global_url).data==[]
    assert api.post(url(student),{"lesson_id":str(row.pk),"reason":"teacher_cancelled"},format="json").status_code==409


@pytest.mark.django_db
def test_uncertain_tracking_has_no_credit_until_review(authenticated_client, studio, teacher, student):
    now=timezone.now()
    day=timezone.localdate()
    TeachingContract.objects.create(student=student,contract_start_date=day-timedelta(days=30),
        contract_year_start=day-timedelta(days=30),lesson_minutes=45,monthly_amount=135)
    row=Lesson(studio=studio,teacher=teacher,student=student,
        scheduled_start=now-timedelta(hours=3),scheduled_end=now-timedelta(hours=2),
        ha_attendance={"tracking_review_required":True,"error":"History unavailable"})
    Lesson.objects.bulk_create([row])
    assert lesson_account_response(student)["summary"]["credited"]==0
    queue=authenticated_client.get(url(student))
    assert queue.data[0]["tracking_uncertain"]
    result=authenticated_client.post(url(student),{"lesson_id":str(row.pk),"reason":"teacher_cancelled"},format="json")
    assert result.status_code==200,result.data
    row.refresh_from_db()
    assert row.status=="no_show" and row.ha_manual_override
    assert lesson_account_response(student)["summary"]["credited"]==0


@pytest.mark.django_db
def test_group_holiday_review_does_not_consume_quota(authenticated_client, studio, teacher, student):
    from apps.core.models import Family
    from apps.lessons.models import LessonParticipant
    now=timezone.now()
    day=timezone.localdate()
    family=Family.objects.create(studio=studio,name="Holiday family")
    student.family=family
    student.save(update_fields=["family"])
    TeachingContract.objects.create(student=student,contract_start_date=day-timedelta(days=30),
        contract_year_start=day-timedelta(days=30),lesson_minutes=45,monthly_amount=135)
    row=Lesson(studio=studio,teacher=teacher,teaching_family=family,lesson_type="group",
        scheduled_start=now-timedelta(hours=3),scheduled_end=now-timedelta(hours=2),
        status="no_show",ha_finalized_at=now,ha_attendance={"absence_review_required":True,"attendance_seconds":0})
    Lesson.objects.bulk_create([row])
    LessonParticipant.objects.create(lesson=row,student=student,name_snapshot=student.user.get_full_name())
    response=authenticated_client.post(url(student),{"lesson_id":str(row.pk),"reason":"non_teaching_day"},format="json")
    assert response.status_code==200,response.data
    row.refresh_from_db()
    assert row.status=="no_show" and row.cancelled_at is None
    summary=lesson_account_response(student)["summary"]
    assert summary["credited"]==0 and summary["delivered"]==0
    assert row.ha_attendance["group_absence_resolutions"][str(student.pk)]["reason"]=="non_teaching_day"
