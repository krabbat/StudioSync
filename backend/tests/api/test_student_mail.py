from unittest.mock import patch
import pytest
from rest_framework.test import APIClient
from apps.core.models import MailFolderCache, MailMessageCache, Student, User
from apps.core.mail_cache import mailbox_account_key

@pytest.mark.django_db
def test_student_mail_scope_and_revocation(authenticated_client,student_authenticated_client,studio,student,admin_user):
    config={"imap_host":"mail.example.com","imap_username":"teacher@example.com","imap_password":"test","smtp_from_email":"teacher@example.com"}
    admin_user.preferences={"technical":config}
    admin_user.save(update_fields=["preferences"])
    other_user=User.objects.create_user(email="other@example.com",password="testpass123",role="student",is_approved=True)
    other,_=Student.objects.get_or_create(user=other_user,defaults={"studio":studio})
    other.studio=studio
    other.save()
    other_client=APIClient()
    other_client.force_authenticate(user=other_user)
    grant="/api/core/student-mail-grants/"+str(student.pk)+"/"
    endpoint="/api/core/student-mail/"
    address=student.user.email
    assert student_authenticated_client.get(endpoint).data["enabled"] is False
    assert student_authenticated_client.put(grant,{"address":address,"confirmed":True},format="json").status_code==403
    assert authenticated_client.put(grant,{"address":address,"confirmed":True},format="json").status_code==200
    assert authenticated_client.put("/api/core/student-mail-grants/"+str(other.pk)+"/",{"address":other_user.email,"confirmed":True},format="json").status_code==200
    cache=MailFolderCache.objects.create(studio=studio,owner=admin_user,account_key=mailbox_account_key(config),folder="sent",uidvalidity="1")
    def message(uid,correspondent,contacts,**kwargs):
        return MailMessageCache.objects.create(folder_cache=cache,uid=uid,email=correspondent,contact_addresses=contacts,
            subject="Private message",body="private body",body_loaded=True,attachments=["test.pdf"],**kwargs)
    own=message(1,address,[address,"teacher@example.com"])
    foreign=message(2,other_user.email,[other_user.email,"teacher@example.com"])
    ambiguous=message(3,address,[address,other_user.email,"teacher@example.com"])
    excluded=message(4,address,[address,"teacher@example.com"],manual_student_ids=[])
    received_cache=MailFolderCache.objects.create(studio=studio,owner=admin_user,account_key=mailbox_account_key(config),folder="inbox",uidvalidity="1")
    sent_by_pupil=MailMessageCache.objects.create(folder_cache=received_cache,uid=1,email=address,
        contact_addresses=[address,"teacher@example.com"],subject="Pupil reply",body="Reply",body_loaded=True)
    with patch("apps.core.views.student_mail.schedule_folder_sync"):
        result=student_authenticated_client.get(endpoint)
        assert result.status_code==200,result.data
        assert [m["id"] for m in result.data["messages"]]==[own.pk]
        assert [m["id"] for m in other_client.get(endpoint).data["messages"]]==[foreign.pk]
        assert result.data["messages"][0]["from"]=="teacher@example.com"
        assert result.data["messages"][0]["to"]==address
        outgoing=student_authenticated_client.get(endpoint,{"folder":"sent"})
        assert [m["id"] for m in outgoing.data["messages"]]==[sent_by_pupil.pk]
        assert outgoing.data["messages"][0]["from"]==address
        assert outgoing.data["messages"][0]["to"]=="teacher@example.com"
    assert student_authenticated_client.get(endpoint+str(sent_by_pupil.pk)+"/",{"folder":"sent"}).data["body"]=="Reply"
    assert student_authenticated_client.get(endpoint+str(sent_by_pupil.pk)+"/").status_code==404
    assert student_authenticated_client.get(endpoint+str(own.pk)+"/").data["attachments"]==["test.pdf"]
    for row in [foreign,ambiguous,excluded]:
        assert student_authenticated_client.get(endpoint+str(row.pk)+"/").status_code==404
    assert other_client.get(endpoint+str(own.pk)+"/").status_code==404
    assert student_authenticated_client.get(endpoint+str(own.pk)+"/",{"folder":"sent"}).status_code==404
    assert student_authenticated_client.get("/api/core/mail/cache/folders/inbox/").status_code==403
    assert student_authenticated_client.post("/api/core/mail/send/",{}).status_code==403
    assert authenticated_client.put(grant,{"address":""},format="json").status_code==200
    assert student_authenticated_client.get(endpoint+str(own.pk)+"/").status_code==404
