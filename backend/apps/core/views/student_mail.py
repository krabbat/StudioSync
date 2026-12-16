"""Read-only, fail-closed student mail surface. Never use administrator mail actions."""
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.international_email import InternationalEmailField
from apps.core.mail_associations import normalize_address, student_catalog
from apps.core.mail_cache import mailbox_account_key, folder_for_owner, schedule_folder_sync
from apps.core.mail_service import MailFetchError, get_folder_message
from apps.core.models import MailMessageCache, Student, StudentMailAccess, Studio
from apps.core.tenancy import studios_for_request


def exact_address(value):
    # The local part is not casefolded (e.g. ß and ss must not grant the same mailbox).
    local, sep, domain = str(value or "").strip().rpartition("@")
    return local + "@" + domain.lower() if sep and local and domain else ""


def allowed_address(student, address):
    if not address or address.endswith(".invalid"):
        return False
    own = {exact_address(student.user.email), exact_address(student.contact_email)}
    if address not in own:
        return False
    _, by_address = student_catalog(student.studio)
    if set(by_address.get(normalize_address(address), ())) - {str(student.pk)}:
        return False
    if StudentMailAccess.objects.filter(student__studio=student.studio).exclude(student=student).filter(address__iexact=address).exists():
        return False
    # A parent or guardian address is not a student's private mailbox.
    family = student.family
    parent_addresses = [g.get("email", "") for g in student.additional_guardians if isinstance(g, dict)]
    if family:
        parent_addresses.extend([family.billing_email,
            family.primary_parent.email if family.primary_parent_id else "",
            family.secondary_parent.email if family.secondary_parent_id else ""])
        parent_addresses.extend(c.get("email","") for c in (family.contacts or []) if isinstance(c,dict))
    return normalize_address(address) not in {normalize_address(a) for a in parent_addresses if a}


def mailbox(student):
    owner = student.studio.owner
    prefs = owner.preferences if isinstance(owner.preferences, dict) else {}
    config = prefs.get("technical", {})
    if not isinstance(config, dict):
        config = {}
    aliases = {normalize_address(config.get(k)) for k in ("imap_username", "smtp_from_email")}
    aliases = {a for a in aliases if "@" in a}
    return owner, config, aliases


def scope(request):
    if request.user.role != "student":
        raise PermissionDenied()
    student = get_object_or_404(Student.objects.select_related("user","studio__owner","family"),
        user=request.user, is_active=True, studio__in=studios_for_request(request))
    grant = StudentMailAccess.objects.filter(student=student).first()
    owner, config, aliases = mailbox(student)
    address = exact_address(grant.address) if grant else ""
    if not allowed_address(student,address) or normalize_address(address) in aliases or owner.role != "admin":
        address = ""
    return student, address, owner, config, aliases


def authorized_headers(student, address, aliases, correspondent, contacts, manual):
    if not address or exact_address(correspondent) != address:
        return False
    if manual is not None and (not isinstance(manual,list) or {str(value) for value in manual} != {str(student.pk)}):
        return False
    if not isinstance(contacts, list):
        return False
    values = {normalize_address(value) for value in contacts if isinstance(value,str)}
    target = normalize_address(address)
    return target in values and bool(values & aliases) and values <= ({target} | aliases)


def own_mail_rows(student, address, owner, config, folder):
    return MailMessageCache.objects.filter(folder_cache__studio=student.studio,
        folder_cache__owner=owner, folder_cache__account_key=mailbox_account_key(config),
        folder_cache__folder=folder, email__iexact=address).exclude(folder_cache__uidvalidity="").select_related("folder_cache")


def row_allowed(student, address, aliases, row):
    return authorized_headers(student,address,aliases,row.email,row.contact_addresses,row.manual_student_ids)


def studio_folder(portal_folder):
    """The cached folders are the teacher's, not the recipient's."""
    return {"inbox": "sent", "sent": "inbox"}[portal_folder]


def serialize_row(row, config, portal_folder):
    # The cache stores the external correspondent (To for studio sent,
    # From for studio inbox), not both individual RFC822 header fields.
    studio_label = exact_address(config.get("smtp_from_email") or config.get("imap_username"))
    correspondent = row.sender_name or row.email
    sender, recipient = (studio_label, correspondent) if portal_folder == "inbox" else (correspondent, studio_label)
    return {"id":row.pk,"subject":row.subject,"date":row.date,"from":sender,"to":recipient,
            "preview":row.preview,"has_attachment":row.has_attachment}


class StudentMailGrantView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    def get_student(self, request, student_id):
        if request.user.role != "admin":
            raise PermissionDenied()
        return get_object_or_404(Student.objects.select_related("user","studio","family"),
            pk=student_id, studio__in=studios_for_request(request).filter(owner=request.user))

    def get(self, request, student_id):
        student = self.get_student(request,student_id)
        grant = StudentMailAccess.objects.filter(student=student).first()
        candidates = sorted({exact_address(student.user.email),exact_address(student.contact_email)} - {""})
        candidates = [a for a in candidates if allowed_address(student,a)]
        return Response({"address":grant.address if grant else "", "candidates":candidates})

    @transaction.atomic
    def put(self, request, student_id):
        student = self.get_student(request,student_id)
        Studio.objects.select_for_update().get(pk=student.studio_id)
        raw = request.data.get("address")
        if raw == "":
            StudentMailAccess.objects.filter(student=student).delete()
            return Response({"address":""})
        address = exact_address(InternationalEmailField().run_validation(raw))
        if request.data.get("confirmed") is not True or not allowed_address(student,address):
            raise ValidationError({"code":"personal_address_required"})
        _, _, aliases = mailbox(student)
        if normalize_address(address) in aliases:
            raise ValidationError({"code":"personal_address_required"})
        StudentMailAccess.objects.update_or_create(student=student,defaults={"address":address})
        return Response({"address":address})


class StudentMailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, message_id=None):
        student,address,owner,config,aliases = scope(request)
        portal_folder = request.query_params.get("folder","inbox")
        if portal_folder not in ("inbox","sent"):
            raise NotFound()
        folder = studio_folder(portal_folder)
        configured = bool(aliases and config.get("imap_host") and config.get("imap_username") and config.get("imap_password"))
        if not address or not configured:
            if message_id is not None:
                raise NotFound()
            return Response({"enabled":bool(address),"configured":configured,"messages":[],"has_more":False,"syncing":False,"reply_to":""})
        qs = own_mail_rows(student,address,owner,config,folder)
        if message_id is not None:
            row = qs.filter(pk=message_id).first()
            if not row or not row_allowed(student,address,aliases,row):
                raise NotFound()
            if row.body_loaded:
                body,attachments = row.body,row.attachments
            else:
                try:
                    data = get_folder_message(config,folder,row.uid,expected_uidvalidity=row.folder_cache.uidvalidity)
                except MailFetchError:
                    raise NotFound()
                if not authorized_headers(student,address,aliases,data.get("email"),data.get("contact_addresses"),row.manual_student_ids):
                    raise NotFound()
                body,attachments = data.get("body",""),data.get("attachments",[])
                # Re-check the current grant and cache row after the network request.
                current = scope(request)
                refreshed = own_mail_rows(student,address,owner,config,folder).filter(pk=row.pk,folder_cache__uidvalidity=row.folder_cache.uidvalidity).first()
                if current[1] != address or current[3] != config or not refreshed or not row_allowed(student,address,aliases,refreshed):
                    raise NotFound()
            return Response({**serialize_row(row, config, portal_folder),"body":body,"attachments":[a for a in attachments if isinstance(a,str)]})
        try:
            offset = int(request.query_params.get("offset","0"))
            if not 0 <= offset <= 1000000:
                raise ValueError()
        except (TypeError,ValueError):
            raise ValidationError({"code":"invalid_page"})
        query = request.query_params.get("q","").strip()[:200].casefold()
        rows = []
        seen = 0
        for row in qs.order_by("-uid").iterator(chunk_size=200):
            if not row_allowed(student,address,aliases,row):
                continue
            if query and query not in (row.subject+" "+row.sender_name+" "+row.preview).casefold():
                continue
            if seen < offset:
                seen += 1
                continue
            rows.append(serialize_row(row, config, portal_folder))
            if len(rows) == 41:
                break
        # Same bounded cache sync as the owner's reader, without force or arbitrary folders.
        cache = folder_for_owner(student.studio,owner,config,folder)
        schedule_folder_sync(cache)
        cache.refresh_from_db()
        reply_to = exact_address(config.get("smtp_from_email") or config.get("imap_username"))
        return Response({"enabled":True,"configured":True,"messages":rows[:40],
                         "has_more":len(rows)>40,"syncing":bool(cache.sync_started_at),
                         "reply_to":reply_to})
