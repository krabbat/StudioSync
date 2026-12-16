from unittest.mock import patch
import pytest
from rest_framework.test import APIClient
from django.core.files.uploadedfile import SimpleUploadedFile
from apps.core.models import Family, FamilyAccess, Student, User, PortalMail, PortalMailState

pytestmark=pytest.mark.django_db
URL="/api/core/portal-mail/"


def client(user):
    c=APIClient()
    c.force_authenticate(user=user)
    return c


def test_private_mail_delivery_and_folder_states(studio, student, admin_user):
    pupil=client(student.user)
    admin=client(admin_user)
    with patch("apps.core.views.portal_mail.external_rows",return_value={}):
        page=pupil.get(URL).data
        assert {r["id"] for r in page["recipients"]}=={str(admin_user.pk)}
        draft=pupil.post(URL,{"recipient_id":str(admin_user.pk),"subject":"Test","body":"Hello","action":"draft",
            "attachments":[SimpleUploadedFile("test.txt",b"example")]},format="multipart")
        assert draft.status_code==200,draft.data
        ref="i:"+draft.data["id"]
        assert admin.get(URL+ref+"/").status_code==404
        assert pupil.get(URL,{"folder":"drafts"}).data["messages"][0]["id"]==ref
        result=pupil.post(URL,{"id":draft.data["id"],"recipient_id":str(admin_user.pk),"subject":"Test","body":"Hello","action":"send"},format="json")
        assert result.status_code==200,result.data
        assert admin.get(URL).data["messages"][0]["id"]==ref
        detail=admin.get(URL+ref+"/").data
        assert detail["body"]=="Hello"
        assert admin.get(URL+ref+"/files/"+detail["attachments"][0]["id"]+"/").content==b"example"
        assert pupil.patch(URL+ref+"/",{"folder":"archive"},format="json").status_code==200
        assert pupil.get(URL,{"folder":"archive"}).data["messages"][0]["id"]==ref
        assert admin.get(URL).data["messages"][0]["id"]==ref
        assert pupil.delete(URL+ref+"/").status_code==403


def test_peer_permission_and_family_correspondence(studio, student, admin_user):
    other=Student.objects.create(studio=studio,user=User.objects.create_user(email="portal-peer@example.test",role="student",is_approved=True))
    family=Family.objects.create(studio=studio,name="Family")
    student.family=family
    student.save(update_fields=["family"])
    parent=User.objects.create_user(email="portal-parent@example.test",role="parent",is_approved=True)
    grant=FamilyAccess.objects.create(user=parent,family=family,can_view_communication=True)
    grant.students.add(student)
    pupil,peer,guardian,admin=map(client,(student.user,other.user,parent,admin_user))
    payload={"recipient_id":str(other.user_id),"subject":"Hello","body":"Private","action":"send"}
    with patch("apps.core.views.portal_mail.external_rows",return_value={}):
        assert pupil.post(URL,payload,format="json").status_code==400
        assert pupil.put(URL+"settings/",{"peer_enabled":True},format="json").status_code==403
        assert admin.put(URL+"settings/",{"peer_enabled":True},format="json").status_code==200
        result=pupil.post(URL,payload,format="json")
        assert result.status_code==200,result.data
        ref="i:"+result.data["id"]
        assert peer.get(URL+ref+"/").status_code==200
        assert guardian.get(URL+ref+"/").status_code==404
        assert admin.get(URL+ref+"/").status_code==404
        to_studio=pupil.post(URL,{**payload,"recipient_id":str(admin_user.pk)},format="json")
        assert to_studio.status_code==200
        studio_ref="i:"+to_studio.data["id"]
        assert guardian.get(URL+studio_ref+"/").status_code==200
        grant.can_view_communication=False
        grant.save(update_fields=["can_view_communication"])
        assert guardian.get(URL+studio_ref+"/").status_code==404
