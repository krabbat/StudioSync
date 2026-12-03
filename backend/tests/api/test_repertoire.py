import pytest
from apps.lessons.board_access import ensure_categories
from apps.lessons.models import RepertoireCreator, RepertoireWork, StudentGoal

@pytest.mark.django_db
def test_repertoire_reused_and_survives_board_entry_removal(authenticated_client, student_authenticated_client, student):
    ensure_categories(student)
    category = student.board_categories.get(key="currentPieces")
    url = "/api/lessons/board/entries/"
    payload = {"student": str(student.pk), "category": str(category.pk), "title": "placeholder", "repertoire_data": {
        "kind":"person","first_name":"Johann Sebastian","last_name":"Bach","title":"Präludium in C"}}
    one = authenticated_client.post(url,payload,format="json")
    assert one.status_code == 201, one.data
    payload["repertoire_data"]["title"] = "PRÄLUDIUM IN C"
    two = authenticated_client.post(url,payload,format="json")
    assert two.status_code == 201, two.data
    assert RepertoireCreator.objects.count() == RepertoireWork.objects.count() == 1
    assert one.data["repertoire"]["id"] == two.data["repertoire"]["id"]
    assert student_authenticated_client.get(f"/api/lessons/board/students/{student.pk}/repertoire/").status_code == 403
    StudentGoal.objects.filter(pk__in=[one.data["id"],two.data["id"]]).delete()
    assert RepertoireWork.objects.count() == 1
