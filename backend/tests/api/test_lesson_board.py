from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from apps.core.models import Family, Student, Studio, Teacher, User
from apps.lessons.models import StudentGoal
from apps.resources.models import Resource

pytestmark = pytest.mark.django_db
BOARD = "/api/lessons/board/"
ENTRIES = f"{BOARD}entries/"
CATEGORIES = f"{BOARD}categories/"
STUDENTS = f"{BOARD}students/"


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def new_student(studio, label):
    user = User.objects.create_user(email=f"{label}@example.test", role="student")
    return Student.objects.create(user=user, studio=studio)


def profile(client, student_id):
    response = client.get(f"{STUDENTS}{student_id}/")
    assert response.status_code == 200, response.data
    return response.data


def categories(client, student_id):
    return {row["key"]: row["id"] for row in profile(client, student_id)["categories"]}


def create_entry(client, student, category, **fields):
    payload = {"title": "Arpeggio", "category": str(category), **fields}
    if student:
        payload["student"] = str(student.pk)
    response = client.post(ENTRIES, payload, format="json")
    assert response.status_code == 201, response.data
    return response.data


def list_entries(client, **params):
    response = client.get(ENTRIES, params)
    assert response.status_code == 200, response.data
    return response.data["results"]


def test_category_default_size_and_custom_size(admin_user, student):
    admin = client_for(admin_user)
    rows = profile(admin, student.pk)["categories"]
    assert rows and all(row["width"] == row["height"] == 2 for row in rows)
    response = admin.post(
        CATEGORIES, {"student": str(student.pk), "name": "Custom"}, format="json"
    )
    assert response.status_code == 201, response.data
    assert response.data["width"] == response.data["height"] == 2
    changed = admin.patch(
        f"{CATEGORIES}{response.data['id']}/", {"width": 1, "height": 3}, format="json"
    )
    assert changed.status_code == 200, changed.data
    assert changed.data["width"] == 1 and changed.data["height"] == 3


def test_private_notes_never_escape_student_family_or_studio_scope(admin_user, student, studio):
    admin = client_for(admin_user)
    own = client_for(student.user)
    peer = client_for(new_student(studio, "peer").user)
    rival = User.objects.create_user(email="rival@example.test", role="admin")
    Studio.objects.create(owner=rival, name="Other")
    foreign_admin = client_for(rival)
    relative = User.objects.create_user(email="relative@example.test", role="parent")
    student.family = Family.objects.create(studio=studio, primary_parent=relative, name="Local")
    student.save(update_fields=["family"])
    parent = client_for(relative)
    staff_categories = categories(admin, student.pk)
    assert str(profile(own, "me")["material_folder"]) == str(student.material_folder.pk)
    assert "privateNotes" not in categories(own, "me")
    private = create_entry(
        admin, student, staff_categories["privateNotes"], title="Scoped private discussion"
    )
    public = create_entry(admin, student, staff_categories["exercises"])
    address = f"{ENTRIES}{private['id']}/"
    assert (
        admin.post(
            f"{address}comments/", {"text": "Private continuation"}, format="json"
        ).status_code
        == 201
    )
    for outsider in (own, peer, parent, foreign_admin):
        assert outsider.get(address).status_code == 404
        assert (
            outsider.post(f"{address}comments/", {"text": "Query"}, format="json").status_code
            == 404
        )
        assert list_entries(outsider, search="Scoped private discussion") == []
        assert outsider.get(f"/api/lessons/goals/{private['id']}/").status_code == 404
    assert foreign_admin.get(f"{STUDENTS}{student.pk}/").status_code == 404
    assert parent.get(f"{STUDENTS}{student.pk}/").status_code == 404
    assert own.get(f"{ENTRIES}{public['id']}/").status_code == 200
    assert peer.get(f"{ENTRIES}{public['id']}/").status_code == 404
    assert (
        admin.patch(
            address, {"category": str(staff_categories["exercises"])}, format="json"
        ).status_code
        == 400
    )
    assert (
        admin.patch(
            f"{CATEGORIES}{staff_categories['privateNotes']}/", {"is_private": False}, format="json"
        ).status_code
        == 400
    )


def test_legacy_goals_keep_identity_and_access(admin_user, student, teacher):
    admin = client_for(admin_user)
    own = client_for(student.user)
    goal = StudentGoal.objects.create(
        student=student,
        teacher=teacher,
        title="Original goal",
        description="Details",
        status="achieved",
        progress_percentage=90,
    )
    existing = own.get(f"{ENTRIES}{goal.pk}/")
    assert existing.status_code == 200, existing.data
    assert existing.data["category_key"] == "shortGoals"
    assert existing.data["progress_percentage"] == 90
    assert existing.data["description"] == "Details"
    assert own.get(f"/api/lessons/goals/{goal.pk}/").status_code == 200
    assert client_for(teacher.user).get(f"{ENTRIES}{goal.pk}/").status_code == 200
    category_id = categories(admin, student.pk)["currentPieces"]
    moved = admin.patch(f"{ENTRIES}{goal.pk}/", {"category": str(category_id)}, format="json")
    assert moved.status_code == 200, moved.data
    assert moved.data["id"] == str(goal.pk)
    assert own.get(f"/api/lessons/goals/{goal.pk}/").data["status"] == "achieved"


def test_previous_goal_does_not_authorize_the_rest_of_a_students_board(admin_user, student, studio):
    former_user = User.objects.create_user(email="former@example.test", role="teacher")
    former, _ = Teacher.objects.get_or_create(user=former_user, defaults={"studio": studio})
    old = StudentGoal.objects.create(student=student, teacher=former, title="Legacy lesson goal")
    admin = client_for(admin_user)
    private = create_entry(admin, student, categories(admin, student.pk)["privateNotes"])
    address = f"{ENTRIES}{private['id']}/"
    former_client = client_for(former_user)
    previous_profile = profile(former_client, student.pk)
    assert previous_profile["can_manage"] is False
    assert {row["key"] for row in previous_profile["categories"]} == {"shortGoals", "archive"}
    assert [row["id"] for row in list_entries(former_client, student=str(student.pk))] == [
        str(old.pk)
    ]
    assert former_client.get(address).status_code == 404
    assert former_client.get(f"{STUDENTS}{student.pk}/materials/").status_code == 404
    assert (
        former_client.patch(
            f"{ENTRIES}{old.pk}/", {"title": "Edited goal"}, format="json"
        ).status_code
        == 200
    )


def test_student_contributions_and_comment_timestamps(admin_user, student):
    admin = client_for(admin_user)
    own = client_for(student.user)
    configured = categories(admin, student.pk)
    duplicate = create_entry(admin, student, configured["exercises"], title="Teacher exercise")
    older = create_entry(own, None, configured["questions"], title="Question")
    assert older["status"] == "" and older["progress_percentage"] is None
    invalid = own.post(
        ENTRIES, {"category": str(configured["exercises"]), "title": "Extra"}, format="json"
    )
    assert invalid.status_code == 400
    address = f"{ENTRIES}{duplicate['id']}/"
    assert own.patch(address, {"title": "Attempt"}, format="json").status_code == 403
    assert own.delete(address).status_code == 403
    assert not list_entries(admin, status="active")
    comment = own.post(f"{address}comments/", {"text": "Feedback"}, format="json")
    assert comment.status_code == 201, comment.data
    comment_url = f"{address}comments/{comment.data['id']}/"
    assert admin.patch(comment_url, {"text": "Other text"}, format="json").status_code == 404
    assert own.patch(comment_url, {"text": "Updated feedback"}, format="json").status_code == 200
    assert list_entries(admin)[0]["id"] == duplicate["id"]
    assert (
        own.patch(f"{ENTRIES}{older['id']}/", {"description": "Solved"}, format="json").status_code
        == 200
    )
    assert list_entries(admin)[0]["id"] == older["id"]
    assert (
        own.patch(f"{ENTRIES}{older['id']}/", {"archived": True}, format="json").status_code == 400
    )


def test_layout_template_and_category_deletion_keep_existing_data(admin_user, student, studio):
    admin = client_for(admin_user)
    other = new_student(studio, "layout-target")
    personal = admin.post(
        CATEGORIES,
        {
            "student": str(student.pk),
            "name": "Private observation",
            "is_private": True,
            "icon": "music",
        },
        format="json",
    )
    assert personal.status_code == 201, personal.data
    pk = personal.data["id"]
    original = create_entry(admin, student, pk, description="Confidential")
    address = f"{ENTRIES}{original['id']}/"
    assert (
        admin.post(f"{address}comments/", {"text": "Still confidential"}, format="json").status_code
        == 201
    )
    layout = admin.post(
        f"{STUDENTS}{student.pk}/apply-layout/",
        {
            "categories": [{"id": pk, "position": 0, "width": 2, "height": 3, "hidden": True}],
        },
        format="json",
    )
    assert layout.status_code == 200, layout.data
    result = admin.post(
        f"{STUDENTS}{other.pk}/apply-template/", {"source": str(student.pk)}, format="json"
    )
    assert result.status_code == 200, result.data
    copied = next(row for row in result.data if row["name"] == "Private observation")
    assert (
        str(copied["id"]) != str(pk)
        and copied["width"] == 2
        and copied["is_private"]
        and copied["hidden"]
    )
    assert list_entries(admin, student=str(other.pk)) == []
    assert admin.delete(f"{CATEGORIES}{pk}/", {}, format="json").status_code == 409
    assert admin.delete(f"{CATEGORIES}{pk}/", {"confirm": True}, format="json").status_code == 204
    archived = admin.get(address)
    assert (
        archived.data["archived"] and archived.data["comments"][0]["text"] == "Still confidential"
    )
    assert client_for(student.user).get(address).status_code == 404


def test_material_links_follow_live_library_permissions(admin_user, student, studio):
    admin = client_for(admin_user)
    own = client_for(student.user)
    configured = categories(admin, student.pk)
    visible = Resource.objects.create(
        studio=studio, title="Shared", resource_type="pdf", is_public=True
    )
    private = Resource.objects.create(studio=studio, title="Staff only", resource_type="pdf")
    personal = Resource.objects.create(
        studio=studio, folder=student.material_folder, title="Own sheet", resource_type="pdf"
    )
    payload = [str(visible.pk), str(private.pk), str(personal.pk)]
    entry = create_entry(admin, student, configured["materials"], material_ids=payload)
    address = f"{ENTRIES}{entry['id']}/"
    assert len(admin.get(address).data["materials"]) == 3
    assert {str(row["id"]) for row in own.get(address).data["materials"]} == {
        str(visible.pk),
        str(personal.pk),
    }
    assert admin.patch(address, {"material_ids": [str(uuid4())]}, format="json").status_code == 400
    visible.is_public = False
    visible.save(update_fields=["is_public"])
    assert {str(row["id"]) for row in own.get(address).data["materials"]} == {str(personal.pk)}
    assert own.get(f"/api/resources/library/{visible.pk}/").status_code == 404
