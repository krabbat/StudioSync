import pytest
from apps.core.models import Student, StudentProspect, TeachingContract, User

@pytest.mark.django_db
def test_prospect_conversion_is_separate_and_admin_only(authenticated_client, student_authenticated_client, studio):
    url = "/api/students/prospects/"
    count = Student.objects.count()
    users = User.objects.count()
    response = authenticated_client.post(url, {"first_name":"Test","last_name":"Prospect","status":"inquiry","instrument":"Klavier","notes":"Test note"}, format="json")
    assert response.status_code == 201, response.data
    item = response.data["id"]
    assert Student.objects.count() == count
    assert User.objects.count() == users
    assert student_authenticated_client.get(url).status_code == 403
    assert student_authenticated_client.get(url + item + "/").status_code == 403
    assert authenticated_client.get("/api/students/stats/").data["inquiries"] == 1
    assert authenticated_client.post(url + item + "/convert/").status_code == 400
    assert authenticated_client.patch(url + item + "/", {"status":"trial"}, format="json").status_code == 200
    assert authenticated_client.get("/api/students/stats/").data["trial_students"] == 1
    result = authenticated_client.post(url + item + "/convert/")
    assert result.status_code == 201, result.data
    student = Student.objects.get(pk=result.data["id"])
    assert student.notes == "Test note"
    assert not student.user.has_usable_password()
    assert not TeachingContract.objects.filter(student=student).exists()
    assert not StudentProspect.objects.filter(pk=item).exists()
    assert authenticated_client.post(url + item + "/convert/").status_code == 404
