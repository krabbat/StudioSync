"""Validation for the encrypted, per-user StudioSync design preference."""

import re

MAX_DESIGNS = 24
COLOR_KEYS = {
    "page", "text", "secondaryText", "surface", "surfaceText", "raised",
    "raisedText", "border", "primary", "primaryText", "accent", "selection",
    "selectionText", "header", "headerText", "headerIcon", "navigation",
    "navigationText", "navigationActive", "navigationHighlight", "success",
    "warning", "error", "information",
}
LAYOUT_VALUES = {
    "fontSize": ("small", "medium", "large"),
    "radius": ("low", "medium", "high"),
    "shadow": ("none", "subtle", "normal", "strong"),
    "spacing": ("compact", "normal", "spacious"),
}
HEX_COLOR = re.compile(r"#[a-fA-F0-9]{6}")
DESIGN_ID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")


def validate_design_preferences(data, stored):
    required = {"revision", "active_id", "templates"}
    if not isinstance(data, dict) or not required <= set(data) or set(data) - required - {"layout_profiles"}:
        raise ValueError("invalid_design")
    revision = data["revision"]
    if type(revision) is not int or not 0 <= revision < 2**53 - 1:
        raise ValueError("invalid_design")
    stored_revision = stored.get("revision", 0) if isinstance(stored, dict) else 0
    if stored_revision != revision:
        raise ValueError("stale_design")

    if not isinstance(data["templates"], list) or len(data["templates"]) > MAX_DESIGNS:
        raise ValueError("invalid_design")
    ids = set()
    validated = []
    for template in data["templates"]:
        if not isinstance(template, dict) or set(template) != {"id", "name", "base", "colors", "layout"}:
            raise ValueError("invalid_design")
        key, name, base = template["id"], template["name"], template["base"]
        if not isinstance(key, str) or not DESIGN_ID.fullmatch(key) or key in ids:
            raise ValueError("invalid_design")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 64 or base not in ("light", "dark"):
            raise ValueError("invalid_design")

        colors, layout = template["colors"], template["layout"]
        if not isinstance(colors, dict) or set(colors) != COLOR_KEYS:
            raise ValueError("invalid_design")
        if any(not isinstance(color, str) or not HEX_COLOR.fullmatch(color) for color in colors.values()):
            raise ValueError("invalid_design")
        if not isinstance(layout, dict) or set(layout) != set(LAYOUT_VALUES):
            raise ValueError("invalid_design")
        if any(layout[key] not in choices for key, choices in LAYOUT_VALUES.items()):
            raise ValueError("invalid_design")

        ids.add(key)
        validated.append({
            **template,
            "name": name.strip(),
            "colors": {key: value.lower() for key, value in colors.items()},
        })

    active = data["active_id"]
    if active is not None and (not isinstance(active, str) or active not in ids):
        raise ValueError("invalid_design")
    # Keep profiles when an older client submits the legacy document shape.
    profiles = data.get("layout_profiles", stored.get("layout_profiles", {}) if isinstance(stored, dict) else {})
    if not isinstance(profiles, dict) or len(profiles) > 256:
        raise ValueError("invalid_design")
    valid_profiles = {}
    for key, layout in profiles.items():
        if not isinstance(key, str):
            raise ValueError("invalid_design")
        parts = key.split(":")
        if len(parts) != 2 or not re.fullmatch(r"(ipad|desktop)-[1-9][0-9]{0,4}x[1-9][0-9]{0,4}", parts[1]):
            raise ValueError("invalid_design")
        if parts[0] not in ids and parts[0] not in ("standard-light", "standard-dark", "standard-auto"):
            if "layout_profiles" not in data:
                continue  # Old client deleted a template.
            raise ValueError("invalid_design")
        if not isinstance(layout, dict) or set(layout) != set(LAYOUT_VALUES):
            raise ValueError("invalid_design")
        if any(layout[name] not in choices for name, choices in LAYOUT_VALUES.items()):
            raise ValueError("invalid_design")
        valid_profiles[key] = layout
    return {"revision": revision + 1, "active_id": active, "templates": validated, "layout_profiles": valid_profiles}
