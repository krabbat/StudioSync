"""Neutral section templates; never copy pupil-specific learning data.

Keep the structural projection backward compatible: the data migration also
uses it to seed the catalogue from previously stored sections.
"""
def structure(parts):
    if not isinstance(parts, list) or not parts or len(parts) > 200:
        return []
    if any(not isinstance(p, dict) or not isinstance(p.get("id"), str)
           or not isinstance(p.get("title"), str) or not p["title"].strip()
           or len(p["title"]) > 200 or p.get("kind") not in ("section", "movement")
           or not isinstance(p.get("bars"), str) or len(p["bars"]) > 100
           or (p.get("parentId") is not None and not isinstance(p["parentId"], str))
           for p in parts):
        return []
    ids = {p["id"]: str(index + 1) for index, p in enumerate(parts)}
    parents = {p["id"]: p.get("parentId") for p in parts}
    if len(ids) != len(parts):
        return []
    result = []
    for p in parts:
        seen = {p["id"]}
        parent = p.get("parentId")
        while parent:
            if parent not in ids or parent in seen:
                return []
            seen.add(parent)
            parent = parents[parent]
        row = {"id": ids[p["id"]], "title": p["title"], "kind": p["kind"], "bars": p["bars"]}
        if p.get("parentId"):
            row["parentId"] = ids[p["parentId"]]
        result.append(row)
    return result


def candidate(student_id, item, parts):
    return {"parts": parts, "source_student": str(student_id), "source_item": item["id"]}


def seed(existing, new):
    # Independent existing versions are not silently promoted to one default.
    if not existing:
        return new
    if existing.get("conflict"):
        return existing
    if existing["parts"] != new["parts"]:
        return {"conflict": True}
    return {"parts": existing["parts"]}


def advance(existing, candidates):
    if not candidates or existing.get("conflict"):
        return existing
    if not existing:
        for new in candidates:
            existing = seed(existing, new)
        return existing
    if not existing.get("source_item"):
        return existing
    # Until first reuse, additions/edits in the original piece complete its
    # template. Once another instance has sections, freeze the shared default.
    for new in candidates:
        if (new["source_student"], new["source_item"]) != (existing["source_student"], existing["source_item"]):
            return {"parts": existing["parts"]}
    return candidates[-1]


# A work's template is append-only. A pupil's local IDs, notes, ratings and
# historical references never become shared data. Keep 0027's helpers intact.
from uuid import NAMESPACE_URL, uuid5


def match_section(rows, part, parent, used):
    return next((row for row in rows
                 if row["id"] not in used and row.get("parentId") == parent
                 and all(row[k] == part[k] for k in ("title", "kind", "bars"))), None)


def merge_sections(template, parts, previous=()):
    """Add missing structural nodes and bind local sections to stable template IDs.

    Local edits/deletions are not broadcasts. Existing mappings take precedence
    over text matching, so corrections do not create a duplicate section.
    """
    rows = [dict(row) for row in (template or {}).get("parts", [])]
    if not structure(parts):
        return {"parts": rows} if rows else (template or {}), parts
    by_local = {p["id"]: p for p in parts}
    previous_ids = {p["id"]: p.get("templateId") for p in previous}
    row_ids = {p["id"] for p in rows}
    local_to_shared, used = {}, set()

    def bind(part):
        local = part["id"]
        if local in local_to_shared:
            return local_to_shared[local]
        parent = bind(by_local[part["parentId"]]) if part.get("parentId") else None
        known = previous_ids.get(local) or part.get("templateId")
        if known in row_ids and known not in used:
            shared = known
        else:
            match = match_section(rows, part, parent, used)
            if match:
                shared = match["id"]
            elif len(rows) < 200 and (not part.get("parentId") or parent):
                shared = str(uuid5(NAMESPACE_URL, "studiosync-section:" + local))
                # Same local ID may occur in imported/legacy copies.
                while shared in row_ids:
                    shared = str(uuid5(NAMESPACE_URL, shared + ":next"))
                row = {"id": shared, **{k: part[k] for k in ("title", "kind", "bars")}}
                if parent:
                    row["parentId"] = parent
                rows.append(row)
                row_ids.add(shared)
            else:
                return None
        local_to_shared[local] = shared
        used.add(shared)
        return shared

    for part in parts:
        bind(part)
    bound = [{**p, **({"templateId": local_to_shared[p["id"]]} if p["id"] in local_to_shared else {})}
             for p in parts]
    return {"parts": rows}, bound


def hydrate_sections(item, template, student_id):
    """Expose newly shared sections on next load, without overwriting local data.

    Seen IDs also remember local deletions. A deleted parent and its descendants
    are not silently restored. Generated local IDs are stable across reads.
    """
    rows = (template or {}).get("parts", [])
    if not rows:
        return item
    parts = [dict(p) for p in item.get("parts", [])]
    if parts and not structure(parts):
        return item
    seen = set(item.get("sectionTemplateSeen", []))
    row_ids = {r["id"] for r in rows}
    local = {p["id"]: p for p in parts}
    mapped, used = {}, set()

    def bind(p):
        if p["id"] in mapped:
            return mapped[p["id"]]
        parent = bind(local[p["parentId"]]) if p.get("parentId") in local else None
        known = p.get("templateId")
        match = (next((r for r in rows if r["id"] == known and known not in used), None)
                 if known in row_ids else None)
        if not match and (not p.get("parentId") or parent):
            match = match_section(rows, p, parent, used | seen)
        shared = match["id"] if match else None
        mapped[p["id"]] = shared
        if shared:
            p["templateId"] = shared
            used.add(shared)
        return shared

    for part in parts:
        bind(part)
    by_shared = {shared: local_id for local_id, shared in mapped.items() if shared}
    # Resolve parents first even when a historical template is out of order.
    remaining = list(rows)
    while remaining and len(parts) < 200:
        progress = False
        for row in remaining[:]:
            shared, parent = row["id"], row.get("parentId")
            if shared in by_shared or shared in seen:
                remaining.remove(row)
                progress = True
                continue
            if parent and parent not in by_shared:
                continue
            new_id = str(uuid5(NAMESPACE_URL, f"studiosync:{student_id}:{item['id']}:{item['workId']}:{shared}"))
            new = {"id": new_id, "templateId": shared, **{k: row[k] for k in ("title", "kind", "bars")},
                   "status": "open", "note": ""}
            if parent:
                new["parentId"] = by_shared[parent]
            parts.append(new)
            by_shared[shared] = new_id
            remaining.remove(row)
            progress = True
            if len(parts) >= 200:
                break
        if not progress:
            break
    return {**item, "parts": parts, "sectionTemplateSeen": sorted(seen | set(by_shared))}
