"""Personal mail workspace. Studio IMAP remains read-only to portal users."""
import os
from datetime import timedelta
from types import SimpleNamespace
from uuid import UUID
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from django.utils.http import content_disposition_header
from rest_framework import permissions
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.core.models import Studio, Student, User, PortalMail, PortalMailAttachment, PortalMailState
from apps.core.tenancy import studios_for_request
from apps.core.mail_cache import folder_for_owner, schedule_folder_sync
from .family_access import portal_grants, allowed_students
from . import student_mail as sm, family_mail as fm

FOLDERS = {"inbox","sent","drafts","outbox","archive","spam","trash"}


def context(request):
    user = request.user
    family = request.query_params.get("family") == "1" or user.role == "parent"
    if not user.is_active or not user.is_approved:
        raise PermissionDenied()
    if user.role == "admin":
        studios = studios_for_request(request).filter(owner=user, is_active=True)
    elif family and user.role in ("parent","student"):
        grants = portal_grants(user).filter(can_view_communication=True)
        studios = Studio.objects.filter(pk__in=grants.values("family__studio_id"), is_active=True)
    elif user.role == "student":
        studios = Studio.objects.filter(students__user=user, students__is_active=True, is_active=True)
    else:
        raise PermissionDenied()
    pinned = getattr(request,"studio",None)
    if pinned:
        studios = studios.filter(pk=pinned.pk)
    return list(studios.distinct()), family


def recipients(request, studios, family):
    user = request.user
    result = {}
    for studio in studios:
        if user.role != "admin" and studio.owner.is_active:
            result[str(studio.owner_id)] = {"id":str(studio.owner_id),"name":studio.name,
                "address":studio.email,"studio":str(studio.pk)}
        if user.role == "admin" or (studio.settings or {}).get("portal_peer_mail") is True:
            pupils = Student.objects.filter(studio=studio,is_active=True,user__is_active=True,user__is_approved=True).exclude(user=user).select_related("user")
            for pupil in pupils:
                result[str(pupil.user_id)] = {"id":str(pupil.user_id),"name":pupil.user.get_full_name(),"studio":str(studio.pk)}
        if user.role == "admin":
            from apps.core.models import FamilyAccess
            for grant in FamilyAccess.objects.filter(family__studio=studio,family__archived_at__isnull=True,
                    revoked_at__isnull=True,can_view_communication=True,user__is_active=True,user__is_approved=True).select_related("user"):
                result[str(grant.user_id)] = {"id":str(grant.user_id),"name":grant.user.get_full_name(),"studio":str(studio.pk)}
    return result


def internal_rows(request, studios, family):
    visible = Q(sender=request.user) | Q(recipient=request.user,status="sent")
    if family and request.user.role in ("student","parent"):
        # A communication grant covers a member's correspondence with the
        # studio, not that member's private peer conversations or drafts.
        for grant in portal_grants(request.user).filter(can_view_communication=True,family__studio__in=studios).select_related("family__studio"):
            member_ids = allowed_students(grant).values("user_id")
            owner_id = grant.family.studio.owner_id
            visible |= Q(studio_id=grant.family.studio_id,status="sent") & (
                Q(sender_id__in=member_ids,recipient_id=owner_id) |
                Q(sender_id=owner_id,recipient_id__in=member_ids))
    return PortalMail.objects.filter(studio__in=studios).filter(visible).select_related("sender","recipient","studio")


def internal_row(obj,user):
    own = obj.sender_id == user.pk or (obj.recipient_id != user.pk and obj.recipient_id == obj.studio.owner_id)
    folder = {"draft":"drafts","queued":"outbox","sent":"sent" if own else "inbox"}[obj.status]
    return {"id":"i:"+str(obj.pk),"folder":folder,"from":obj.sender.get_full_name(),
        "to":obj.recipient.get_full_name() if obj.recipient else "", "recipient_id":str(obj.recipient_id or ""),
        "sender_id":str(obj.sender_id),"subject":obj.subject,"date":(obj.sent_at or obj.updated_at).isoformat(),
        "preview":obj.body[:150],"has_attachment":obj.files.exists(),"unread":not own,"internal":True}


def external_rows(request, family):
    if request.user.role == "admin":
        return {}
    result = {}
    if family:
        _, scopes = fm.scopes(request)
        for scope in scopes:
            grant, owner, config, *_ = scope
            for folder in ("inbox","sent"):
                source = sm.studio_folder(folder)
                cache = folder_for_owner(grant.family.studio,owner,config,source)
                schedule_folder_sync(cache)
                for row in fm.rows_for(scope,source):
                    if fm.allowed(scope,row):
                        result["e:"+str(row.pk)] = (row, config, folder)
    else:
        student,address,owner,config,aliases = sm.scope(request)
        if address and aliases and config.get("imap_host") and config.get("imap_password"):
            for folder in ("inbox","sent"):
                source = sm.studio_folder(folder)
                cache = folder_for_owner(student.studio,owner,config,source)
                schedule_folder_sync(cache)
                for row in sm.own_mail_rows(student,address,owner,config,source):
                    if sm.row_allowed(student,address,aliases,row):
                        result["e:"+str(row.pk)] = (row, config, folder)
    return result


def external_row(ref, value):
    row,config,folder = value
    return {**sm.serialize_row(row,config,folder),"id":ref,"folder":folder,
            "unread":folder=="inbox","internal":False}


def state_rows(user, rows):
    states = {s.reference:s for s in PortalMailState.objects.filter(user=user,reference__in=[r["id"] for r in rows])}
    for row in rows:
        state = states.get(row["id"])
        row["original_folder"] = row["folder"]
        if state and row["folder"] not in ("drafts","outbox"):
            row["folder"] = state.folder or row["folder"]
            row["unread"] = not state.read
    return rows


def find(request, studios, family, ref):
    if ref.startswith("i:"):
        try:
            obj = internal_rows(request,studios,family).filter(pk=UUID(ref[2:])).first()
        except ValueError:
            raise NotFound()
        if obj:
            return obj, internal_row(obj,request.user)
    elif ref.startswith("e:"):
        val = external_rows(request,family).get(ref)
        if val:
            return val, external_row(ref,val)
    raise NotFound()


def response(data):
    return Response(data,headers={"Cache-Control":"private, no-store"})


class PortalMailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self,request):
        studios,family = context(request)
        folder = request.query_params.get("folder","inbox")
        if folder not in FOLDERS:
            raise NotFound()
        rows = [internal_row(obj,request.user) for obj in internal_rows(request,studios,family)]
        rows += [external_row(ref,val) for ref,val in external_rows(request,family).items()] if studios else []
        rows = state_rows(request.user,rows)
        counts = {key:sum(row["folder"]==key for row in rows) for key in FOLDERS}
        query = request.query_params.get("q","").casefold()[:200]
        rows = [row for row in rows if row["folder"]==folder and
            (not query or query in " ".join(str(row.get(k,"")) for k in ("subject","from","to","preview")).casefold())]
        rows.sort(key=lambda row:(row["date"] or "",row["id"]),reverse=True)
        return response({"messages":rows,"counts":counts,"enabled":bool(studios),
            "recipients":list(recipients(request,studios,family).values()),
            "peer_enabled":any((s.settings or {}).get("portal_peer_mail") is True for s in studios),
            "admin":request.user.role=="admin"})

    @transaction.atomic
    def post(self,request):
        studios,family = context(request)
        if not studios:
            raise PermissionDenied()
        action = request.data.get("action","draft")
        if action not in ("draft","queue","send"):
            raise ValidationError("Invalid action")
        # Serialize sends from this account and prevent bulk unsolicited
        # internal delivery. Drafts never count against the sending limit.
        User.objects.select_for_update().get(pk=request.user.pk)
        if action == "send" and request.user.role != "admin" and PortalMail.objects.filter(
                sender=request.user,status="sent",sent_at__gte=timezone.now()-timedelta(hours=1)).count() >= 30:
            raise ValidationError("Message rate limit reached")
        options = recipients(request,studios,family)
        recipient_id = request.data.get("recipient_id","")
        if not isinstance(recipient_id,str):
            raise ValidationError("Invalid recipient")
        target = options.get(str(recipient_id))
        if recipient_id and not target or action!="draft" and not target:
            raise ValidationError("Invalid recipient")
        subject,body = request.data.get("subject",""),request.data.get("body","")
        if not isinstance(subject,str) or not isinstance(body,str) or len(subject)>220 or len(body)>100000:
            raise ValidationError("Invalid message")
        if action!="draft" and (not subject.strip() or not body.strip()):
            raise ValidationError("Subject and message required")
        draft_id = request.data.get("id")
        if draft_id:
            try:
                obj = PortalMail.objects.select_for_update().filter(pk=UUID(str(draft_id)),
                    studio__in=studios,sender=request.user,status__in=("draft","queued")).first()
            except ValueError:
                raise NotFound()
            if not obj:
                raise NotFound()
        else:
            obj = PortalMail(sender=request.user)
        studio = next((s for s in studios if target and str(s.pk)==target["studio"]),studios[0])
        obj.studio=studio
        obj.recipient_id=target["id"] if target else None
        obj.subject=subject
        obj.body=body
        obj.status={"draft":"draft","queue":"queued","send":"sent"}[action]
        obj.sent_at=timezone.now() if action=="send" else None
        uploads=request.FILES.getlist("attachments")
        existing=list(obj.files.values_list("size",flat=True)) if draft_id else []
        if len(uploads)+len(existing)>8 or sum(existing)+sum(x.size for x in uploads)>12*1024*1024 or any(x.size>8*1024*1024 for x in uploads):
            raise ValidationError("Attachments too large")
        obj.save()
        for upload in uploads:
            data=upload.read(8*1024*1024+1)
            if len(data)>8*1024*1024:
                raise ValidationError("Attachment too large")
            PortalMailAttachment.objects.create(message=obj,filename=os.path.basename(upload.name.replace("\\","/"))[:200],
                size=len(data),payload=data)
        return response({"id":str(obj.pk),"status":obj.status})


class PortalMailDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    def get(self,request,reference):
        studios,family=context(request)
        obj,row=find(request,studios,family,reference)
        if row["internal"]:
            data={**row,"body":obj.body,"attachments":[{"id":str(file.pk),"name":file.filename} for file in obj.files.defer("payload")]}
        else:
            original,config,folder=obj
            proxy=SimpleNamespace(user=request.user,studio=getattr(request,"studio",None),query_params={"folder":folder})
            view=fm.FamilyMailWorkspaceView() if family else sm.StudentMailView()
            detail=view.get(proxy,message_id=original.pk).data
            data={**row,"body":detail["body"],"attachments":[{"name":a} for a in detail.get("attachments",[])]}
        PortalMailState.objects.update_or_create(user=request.user,reference=reference,defaults={"read":True})
        return response(data)

    def patch(self,request,reference):
        studios,family=context(request)
        obj,row=find(request,studios,family,reference)
        if row["folder"] in ("drafts","outbox"):
            raise ValidationError("Invalid folder")
        updates = {}
        if "folder" in request.data:
            folder=request.data["folder"]
            if folder not in ("","archive","spam","trash"):
                raise ValidationError("Invalid folder")
            updates["folder"]=folder
        if "read" in request.data:
            if type(request.data["read"]) is not bool:
                raise ValidationError("Invalid read state")
            updates["read"]=request.data["read"]
        if not updates:
            raise ValidationError("No changes")
        PortalMailState.objects.update_or_create(user=request.user,reference=reference,defaults=updates)
        return response({"ok":True})

    @transaction.atomic
    def delete(self,request,reference):
        studios,family=context(request)
        obj,row=find(request,studios,family,reference)
        if not row["internal"] or obj.sender_id!=request.user.pk:
            raise PermissionDenied()
        locked=PortalMail.objects.select_for_update().filter(pk=obj.pk,sender=request.user,status__in=("draft","queued")).first()
        if not locked:
            raise PermissionDenied()
        locked.delete()
        return response({"ok":True})


class PortalMailFileView(APIView):
    permission_classes=[permissions.IsAuthenticated]
    @transaction.atomic
    def delete(self,request,reference,file_id):
        studios,family=context(request)
        obj,row=find(request,studios,family,reference)
        if not row["internal"] or obj.sender_id!=request.user.pk:
            raise PermissionDenied()
        locked=PortalMail.objects.select_for_update().filter(pk=obj.pk,sender=request.user,status__in=("draft","queued")).first()
        if not locked:
            raise PermissionDenied()
        if not locked.files.filter(pk=file_id).delete()[0]:
            raise NotFound()
        return response({"ok":True})

    def get(self,request,reference,file_id):
        studios,family=context(request)
        obj,row=find(request,studios,family,reference)
        if not row["internal"]:
            raise NotFound()
        file=obj.files.filter(pk=file_id).first()
        if not file:
            raise NotFound()
        result=HttpResponse(bytes(file.payload),content_type="application/octet-stream")
        result["Content-Disposition"]=content_disposition_header(True,file.filename)
        result["Cache-Control"]="private, no-store"
        result["X-Content-Type-Options"]="nosniff"
        return result


class PortalMailSettingsView(APIView):
    permission_classes=[permissions.IsAuthenticated]
    def put(self,request):
        if request.user.role!="admin" or type(request.data.get("peer_enabled")) is not bool:
            raise PermissionDenied()
        studios,_=context(request)
        for studio in studios:
            studio.settings={**(studio.settings or {}),"portal_peer_mail":request.data["peer_enabled"]}
            studio.save(update_fields=["settings"])
        return response({"ok":True})
