import pytest

from apps.core.design_preferences import COLOR_KEYS, validate_design_preferences
from apps.core.models import User

ME = "/api/core/users/me/"


def payload():
    item = {
        "id": "c1bafc67-1943-48ca-83ca-eba66a5ede72",
        "name": "  Musik  ",
        "base": "light",
        "colors": dict.fromkeys(COLOR_KEYS, "#BADA55"),
        "layout": {"fontSize": "medium", "radius": "high", "shadow": "subtle", "spacing": "compact"},
    }
    return {"revision": 0, "active_id": item["id"], "templates": [item]}


@pytest.mark.parametrize("invalid", [
    "css", "color", "mode", "layout", "duplicate", "missing_active", "too_many", "wrong_type", "stale",
])
def test_design_validation_rejects_bad_data(invalid):
    design = payload()
    item = design["templates"][0]
    if invalid == "css":
        item["colors"]["header"] = "url(https://example.test/x)"
    elif invalid == "color":
        del item["colors"]["text"]
    elif invalid == "mode":
        item["base"] = "auto"
    elif invalid == "layout":
        item["layout"]["radius"] = ["medium"]
    elif invalid == "duplicate":
        design["templates"].append(item)
    elif invalid == "missing_active":
        design["templates"].clear()
    elif invalid == "too_many":
        design["templates"] = [item] * 25
    elif invalid == "wrong_type":
        design["active_id"] = {}
    elif invalid == "stale":
        design["revision"] = 1

    with pytest.raises(ValueError, match="stale_design" if invalid == "stale" else "invalid_design"):
        validate_design_preferences(design, None)


@pytest.mark.django_db
def test_design_remains_private_and_merges_with_older_preferences(student_authenticated_client, authenticated_client, student, student_user, admin_user):
    student_user.preferences = {"appearance": {"theme": "auto", "color_scheme": "teal"}, "language": "de"}
    student_user.save(update_fields=["preferences"])
    design = payload()

    write = student_authenticated_client.patch(ME, {"preferences": {"studiosync_design": design}}, format="json")
    assert write.status_code == 200, write.data
    saved = write.data["preferences"]["studiosync_design"]
    assert saved["revision"] == 1
    assert saved["templates"][0]["name"] == "Musik"
    assert saved["templates"][0]["colors"]["header"] == "#bada55"
    assert write.data["preferences"]["appearance"]["color_scheme"] == "teal"
    assert "studiosync_design" not in authenticated_client.get(ME).data["preferences"]
    assert "studiosync_design" not in authenticated_client.get(f"/api/core/users/{student_user.pk}/").data["preferences"]

    stale = student_authenticated_client.patch(ME, {"preferences": {"studiosync_design": design}}, format="json")
    assert stale.status_code == 400
    assert "stale_design" in stale.data["preferences"]["studiosync_design"]

    change_language = student_authenticated_client.patch(ME, {"preferences": {"language": "en"}}, format="json")
    assert change_language.status_code == 200
    assert change_language.data["preferences"]["studiosync_design"] == saved
    assert User.objects.get(pk=admin_user.pk).preferences.get("studiosync_design") is None


def test_resolution_profiles_preserve_legacy_fallback_and_other_screens():
    design = payload()
    original = design["templates"][0]["layout"].copy()
    template = design["active_id"]
    ipad = template + ":ipad-1194x834"
    desktop = template + ":desktop-1920x1080"
    standard = "standard-dark:desktop-1920x1080"
    design["layout_profiles"] = {ipad: {**original, "fontSize": "small"}}
    stored = validate_design_preferences(design, None)
    next_data = {**stored, "layout_profiles": {**stored["layout_profiles"],
                desktop: {**original, "fontSize": "large", "spacing": "spacious"},
                standard: {**original, "radius": "low"}}}
    updated = validate_design_preferences(next_data, stored)
    assert updated["templates"][0]["layout"] == original
    assert updated["layout_profiles"][ipad] == stored["layout_profiles"][ipad]
    assert updated["layout_profiles"][desktop]["fontSize"] == "large"
    assert updated["layout_profiles"][standard]["radius"] == "low"
    with pytest.raises(ValueError, match="stale_design"):
        validate_design_preferences(next_data, updated)
    old_client = {key: value for key, value in updated.items() if key != "layout_profiles"}
    assert validate_design_preferences(old_client, updated)["layout_profiles"] == updated["layout_profiles"]


@pytest.mark.django_db
def test_profile_preferences_and_active_filter_are_independent(authenticated_client, admin_user):
    design = payload()
    key = design["active_id"] + ":desktop-1920x1080"
    design["layout_profiles"] = {key: design["templates"][0]["layout"].copy()}
    saved = authenticated_client.patch(ME, {"preferences": {"studiosync_design": design}}, format="json")
    assert saved.status_code == 200, saved.data
    result = authenticated_client.patch(ME, {"preferences": {"students_active_only": False}}, format="json")
    assert result.status_code == 200, result.data
    assert result.data["preferences"]["studiosync_design"] == saved.data["preferences"]["studiosync_design"]
    assert authenticated_client.get(ME).data["preferences"]["students_active_only"] is False
    admin_user.refresh_from_db()
    assert admin_user.preferences["students_active_only"] is False
