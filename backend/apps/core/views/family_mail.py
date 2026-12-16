"""Read-only family correspondence with explicit grant and correspondent checks."""
from rest_framework import permissions
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.mail_associations import student_catalog, normalize_address, assigned_student_ids
from apps.core.mail_cache import mailbox_account_key, folder_for_owner, schedule_folder_sync
from apps.core.mail_service import MailFetchError, get_folder_message
from apps.core.models import MailMessageCache
from .family_access import portal_grants, allowed_students, mailbox_config
from .student_mail import exact_address, serialize_row, studio_folder


def scopes(request, family_id=None):
    if request.user.role not in ("student", "parent"):
        raise PermissionDenied()
    grants = portal_grants(request.user)
    if family_id:
        grants = grants.filter(family_id=family_id)
    pinned = getattr(request, "studio", None)
    if pinned:
        grants = grants.filter(family__studio_id=pinned.pk)
    result = []
    enabled = False
    for grant in grants.filter(can_view_communication=True).select_related("family__studio__owner"):
        enabled = True
        owner, config = mailbox_config(grant)
        aliases = {normalize_address(config.get(k)) for k in ("imap_username", "smtp_from_email")}
        aliases = {a for a in aliases if "@" in a}
        if not (aliases and config.get("imap_host") and config.get("imap_username") and config.get("imap_password")):
            continue
        catalog, by_address = student_catalog(grant.family.studio)
        ids = {str(pk) for pk in allowed_students(grant).values_list("pk", flat=True)}
        addresses = {address for sid in ids for address in catalog.get(sid, {}).get("addresses", [])}
        if ids and ids == {str(pk) for pk in grant.family.students.values_list("pk", flat=True)}:
            addresses.update(normalize_address(c.get("email")) for c in grant.family.contacts or [] if isinstance(c, dict))
            addresses.add(normalize_address(grant.family.billing_email))
        # Never accept an address also associated with an ungranted pupil.
        addresses = {a for a in addresses if a and a not in aliases and not (set(by_address.get(a, ())) - ids)}
        result.append((grant, owner, config, aliases, addresses, catalog, by_address, ids))
    return enabled, result


def rows_for(scope, folder):
    grant, owner, config, *_ = scope
    return MailMessageCache.objects.filter(folder_cache__studio=grant.family.studio,
        folder_cache__owner=owner, folder_cache__account_key=mailbox_account_key(config),
        folder_cache__folder=folder).exclude(folder_cache__uidvalidity="")


def allowed(scope, row):
    grant, _, _, aliases, addresses, catalog, by_address, ids = scope
    if row.manual_student_ids is not None:
        matched = {str(value) for value in row.manual_student_ids}
    else:
        matched = set(assigned_student_ids(row, catalog, by_address))
    if not matched or not matched.issubset(ids):
        return False
    if not isinstance(row.contact_addresses, list):
        return False
    contacts = {normalize_address(a) for a in row.contact_addresses if isinstance(a, str)}
    correspondent = normalize_address(row.email)
    return bool(correspondent in addresses and correspondent in contacts and contacts & aliases
                and contacts <= addresses | aliases)


class FamilyMailWorkspaceView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, message_id=None, family_id=None):
        enabled, configured_scopes = scopes(request, family_id)
        portal_folder = request.query_params.get("folder", "inbox")
        if portal_folder not in ("inbox", "sent"):
            raise NotFound()
        folder = studio_folder(portal_folder)
        if message_id is not None:
            for scope in configured_scopes:
                row = rows_for(scope, folder).filter(pk=message_id).select_related("folder_cache").first()
                if not row or not allowed(scope, row):
                    continue
                if row.body_loaded:
                    body, attachments = row.body, row.attachments
                else:
                    try:
                        data = get_folder_message(scope[2], folder, row.uid,
                                                  expected_uidvalidity=row.folder_cache.uidvalidity)
                    except MailFetchError:
                        raise NotFound()
                    row.contact_addresses = data.get("contact_addresses", [])
                    row.email = data.get("email", "")
                    if not allowed(scope, row):
                        raise NotFound()
                    body, attachments = data.get("body", ""), data.get("attachments", [])
                    # Re-evaluate the current authorization after the network request.
                    _, current = scopes(request, family_id)
                    verified = False
                    for s in current:
                        if s[0].pk != scope[0].pk or s[2] != scope[2]:
                            continue
                        refreshed = rows_for(s, folder).filter(pk=row.pk,
                            folder_cache__uidvalidity=row.folder_cache.uidvalidity).first()
                        if refreshed and allowed(s, refreshed) and allowed(s, row):
                            verified = True
                            break
                    if not verified:
                        raise NotFound()
                return Response({**serialize_row(row, scope[2], portal_folder), "body": body,
                                 "attachments": [a for a in (attachments or []) if isinstance(a, str)]},
                                headers={"Cache-Control": "private, no-store"})
            raise NotFound()
        try:
            offset = int(request.query_params.get("offset", "0"))
            if not 0 <= offset <= 1000000:
                raise ValueError()
        except (TypeError, ValueError):
            raise ValidationError({"code": "invalid_page"})
        query = request.query_params.get("q", "").strip()[:200].casefold()
        # Merge distinct messages before pagination. A family may have more
        # than one explicit grant; never duplicate a shared message.
        matched = {}
        syncing = False
        replies = set()
        synced = set()
        for scope in configured_scopes:
            grant, owner, config, *_ = scope
            for row in rows_for(scope, folder).order_by("-date", "-pk").iterator(chunk_size=200):
                if row.pk in matched or not allowed(scope, row):
                    continue
                if query and query not in (row.subject + " " + row.sender_name + " " + row.preview).casefold():
                    continue
                matched[row.pk] = (row, config)
            key = (grant.family.studio_id, owner.pk, mailbox_account_key(config))
            if key not in synced:
                cache = folder_for_owner(grant.family.studio, owner, config, folder)
                schedule_folder_sync(cache)
                cache.refresh_from_db()
                syncing = syncing or bool(cache.sync_started_at)
                synced.add(key)
            reply = exact_address(config.get("smtp_from_email") or config.get("imap_username"))
            if reply:
                replies.add(reply)
        ordered = sorted(matched.values(), key=lambda item: (item[0].date, item[0].pk), reverse=True)
        return Response({"enabled": enabled, "configured": bool(configured_scopes),
                         "messages": [serialize_row(row, config, portal_folder) for row, config in ordered[offset:offset+40]],
                         "has_more": len(ordered) > offset+40, "syncing": syncing,
                         "reply_to": next(iter(replies)) if len(replies) == 1 else ""},
                        headers={"Cache-Control": "private, no-store"})
