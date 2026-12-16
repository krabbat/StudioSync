from unittest.mock import patch
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
import pytest
from rest_framework.test import APIClient

from apps.core.models import Family, FamilyAccess, Student, User, MailFolderCache, MailMessageCache
from apps.core.mail_cache import mailbox_account_key
from apps.resources.models import Resource, ResourceFolder

pytestmark = pytest.mark.django_db


def client(user):
    api = APIClient()
    api.force_authenticate(user=user)
    return api


def family_setup(studio, student):
    family = Family.objects.create(studio=studio, name="Portal family", billing_email="guardian@example.test")
    student.family = family
    student.save(update_fields=["family"])
    sibling = Student.objects.create(studio=studio, family=family,
        user=User.objects.create_user(email="sibling-family@example.test", role="student", is_approved=True))
    guardian = User.objects.create_user(email="guardian@example.test", role="parent", is_approved=True)
    grant = FamilyAccess.objects.create(user=guardian, family=family, can_view_communication=True)
    grant.students.add(student, sibling)
    return family, sibling, guardian, grant


def test_family_material_library_uses_existing_grants(studio, student, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    family, sibling, guardian, grant = family_setup(studio, student)
    folder = ResourceFolder.objects.create(studio=studio, name="Shared material")
    shared = Resource.objects.create(studio=studio, folder=folder, title="Shared", resource_type="pdf",
        file=SimpleUploadedFile("shared.pdf", b"%PDF-1.6 test", content_type="application/pdf"))
    shared.shared_with_students.add(sibling)
    personal = Resource.objects.create(studio=studio, folder=sibling.material_folder, title="Personal", resource_type="pdf", is_public=True)
    ordinary = Resource.objects.create(studio=studio, title="Inherited root material", resource_type="pdf", inherits_folder_access=True)
    general = ResourceFolder.objects.create(studio=studio, name="General", audience="all")
    selected = ResourceFolder.objects.create(studio=studio, name="Selected", audience="selected")
    selected.shared_students.add(sibling)
    private = ResourceFolder.objects.create(studio=studio, name="Staff only", audience="admin")
    inherited = Resource.objects.create(studio=studio, folder=general, title="Inherited general", resource_type="pdf", inherits_folder_access=True,
        file=SimpleUploadedFile("inherited.pdf", b"%PDF-1.6 test", content_type="application/pdf"))
    selected_file = Resource.objects.create(studio=studio, folder=selected, title="Inherited selected", resource_type="pdf", inherits_folder_access=True)
    private_file = Resource.objects.create(studio=studio, folder=private, title="Private", resource_type="pdf", inherits_folder_access=True)
    unshared = Resource.objects.create(studio=studio, folder=general, title="Not shared", resource_type="pdf", inherits_folder_access=False)
    api = client(guardian)
    root = "/api/resources/library/"
    assert api.get(root+str(shared.pk)+"/").status_code == 200
    assert api.get(root+str(personal.pk)+"/").status_code == 404
    listing = api.get(root, {"family":"1","page_size":200})
    assert listing.status_code == 200, listing.data
    rows = listing.data["results"] if isinstance(listing.data, dict) else listing.data
    assert {row["id"] for row in rows} == {str(r.pk) for r in (shared, ordinary, inherited, selected_file)}
    for row in (ordinary,inherited,selected_file):
        assert api.get(root+str(row.pk)+"/").status_code == 200
    for row in (private_file,unshared):
        assert api.get(root+str(row.pk)+"/").status_code == 404
    assert api.get("/api/resources/folders/"+str(general.pk)+"/").status_code == 200
    assert api.get("/api/resources/folders/"+str(selected.pk)+"/").status_code == 200
    assert api.get("/api/resources/folders/"+str(private.pk)+"/").status_code == 404
    inherited_url = api.get(root+str(inherited.pk)+"/").data["file_url"]
    assert api.get(inherited_url).status_code == 200
    data = api.get(root+str(shared.pk)+"/").data
    assert not data["can_edit"] and not data["can_delete"]
    assert api.get(data["file_url"]).status_code == 200
    assert api.get("/api/resources/folders/"+str(folder.pk)+"/").status_code == 200
    assert api.patch(root+str(shared.pk)+"/", {"title":"Changed"}, format="json").status_code == 403
    assert api.delete(root+str(shared.pk)+"/").status_code == 403
    dual = FamilyAccess.objects.create(user=student.user, family=family)
    dual.students.add(sibling)
    pupil = client(student.user)
    assert pupil.get(root+str(shared.pk)+"/").status_code == 200
    assert pupil.patch(root+str(shared.pk)+"/", {"title":"Changed"}, format="json").status_code in (403,404)
    assert pupil.get(root+str(shared.pk)+"/", {"family":"1"}).data["can_edit"] is False
    grant.students.remove(sibling)
    assert api.get(root+str(selected_file.pk)+"/").status_code == 404
    assert api.get(root+str(inherited.pk)+"/").status_code == 200
    grant.revoked_at = timezone.now()
    grant.save(update_fields=["revoked_at"])
    assert api.get(root+str(shared.pk)+"/").status_code == 404
    assert api.get(data["file_url"]).status_code == 404
    assert api.get(inherited_url).status_code == 404
    assert api.get("/api/resources/public/"+str(personal.pk)+"/").status_code == 404


def test_family_mail_reader_deduplicates_and_denies_foreign_correspondence(studio, student, admin_user):
    family, sibling, guardian, grant = family_setup(studio, student)
    config = {"imap_host":"mail.example.test","imap_username":"teacher@example.test",
              "imap_password":"test","smtp_from_email":"teacher@example.test"}
    admin_user.preferences = {"technical":config}
    admin_user.save(update_fields=["preferences"])
    cache = MailFolderCache.objects.create(studio=studio,owner=admin_user,
        account_key=mailbox_account_key(config),folder="sent",uidvalidity="1")
    def message(uid, address, contacts, **kwargs):
        return MailMessageCache.objects.create(folder_cache=cache,uid=uid,email=address,
            contact_addresses=contacts,subject="Family mail",body="Test",body_loaded=True,**kwargs)
    own = message(1, guardian.email, [guardian.email, config["imap_username"]])
    sibling_mail = message(2, sibling.user.email, [sibling.user.email, config["imap_username"]])
    foreign = message(3, "foreign@example.test", ["foreign@example.test", config["imap_username"]])
    mixed = message(4, guardian.email, [guardian.email, config["imap_username"], "foreign@example.test"])
    excluded = message(5, guardian.email, [guardian.email, config["imap_username"]], manual_student_ids=[])
    incoming_to_studio = MailFolderCache.objects.create(studio=studio,owner=admin_user,
        account_key=mailbox_account_key(config),folder="inbox",uidvalidity="1")
    reply = MailMessageCache.objects.create(folder_cache=incoming_to_studio,uid=1,email=guardian.email,
        contact_addresses=[guardian.email,config["imap_username"]],subject="Family reply",body="Reply",body_loaded=True)
    api = client(guardian)
    url = "/api/core/family-mail/"
    with patch("apps.core.views.family_mail.schedule_folder_sync"):
        result = api.get(url)
        assert result.status_code == 200, result.data
        assert {r["id"] for r in result.data["messages"]} == {own.pk, sibling_mail.pk}
        assert all(r["from"] == config["smtp_from_email"] for r in result.data["messages"])
        outgoing = api.get(url, {"folder":"sent"})
        assert [r["id"] for r in outgoing.data["messages"]] == [reply.pk]
        assert outgoing.data["messages"][0]["from"] == guardian.email
        assert outgoing.data["messages"][0]["to"] == config["smtp_from_email"]
    assert api.get(url+str(reply.pk)+"/", {"folder":"sent"}).data["body"] == "Reply"
    assert api.get(url+str(reply.pk)+"/").status_code == 404
    for row in (foreign,mixed,excluded):
        assert api.get(url+str(row.pk)+"/").status_code == 404
    assert api.get(url+str(own.pk)+"/").data["body"] == "Test"
    assert api.get(url+str(own.pk)+"/", {"folder":"sent"}).status_code == 404
    assert api.post("/api/core/mail/send/",{}).status_code == 403
    grant.can_view_communication = False
    grant.save(update_fields=["can_view_communication"])
    assert api.get(url).data["enabled"] is False
    assert api.get(url+str(own.pk)+"/").status_code == 404
