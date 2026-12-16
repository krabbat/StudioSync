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
