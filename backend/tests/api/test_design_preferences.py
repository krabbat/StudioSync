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
