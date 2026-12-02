"""Recipient-specific lesson email content, independent of the browser session."""
from zoneinfo import ZoneInfo
from django.conf import settings
from django.utils import timezone
from apps.lessons.group_titles import lesson_group_title

BERLIN = ZoneInfo("Europe/Berlin")


def _address(person):
    if person is None:
        return ""
    return ", ".join(part for part in (
        getattr(person, "address_line1", ""),
        " ".join(part for part in (getattr(person, "postal_code", ""),
                                   getattr(person, "city", "")) if part),
    ) if part)


def lesson_location(lesson, german):
    if lesson.is_online:
        return "Online"
    explicit = (lesson.location or "").strip()
    if explicit and explicit.casefold() != "main studio":
        return explicit
    if lesson.room_id and lesson.room:
        return lesson.room.name
    if lesson.teaching_family_id:
        address = _address(lesson.teaching_family)
    elif lesson.student_id:
        address = _address(lesson.student)
    else:
        address = lesson.guest_address or ""
    return address or ("Nicht angegeben" if german else "Not specified")


def lesson_email_content(lesson, recipient, *, reminder=False):
    preferences = recipient.preferences or {}
    german = preferences.get("language", "de") != "en"
    start = timezone.localtime(lesson.scheduled_start, BERLIN)
    date = start.strftime("%d.%m.%Y, %H:%M Uhr") if german else start.strftime("%d %b %Y, %H:%M")
    subject = ("Erinnerung an den Unterricht" if reminder else "Neuer Unterrichtstermin") if german else (
        "Lesson reminder" if reminder else "New lesson scheduled")
    if lesson.student_id:
        student_name = lesson.student.user.get_full_name()
        instrument = lesson.student.instrument
    else:
        student_name = (lesson_group_title(lesson) or (lesson.band.name if lesson.band_id else "")
                        or lesson.guest_name or ("Gruppe" if german else "Group"))
        instrument = ""
    instrument = instrument or ("Nicht angegeben" if german else "Not specified")
    context = {
        "lesson_language": "de" if german else "en",
        "recipient_name": recipient.first_name,
        "instructor_name": lesson.teacher.user.get_full_name(),
        "lesson_start_time": date,
        "location": lesson_location(lesson, german),
        "student_name": student_name,
        "instrument": instrument,
        "duration_minutes": lesson.duration_minutes,
        "lesson_url": f"{settings.FRONTEND_BASE_URL}/dashboard/lessons",
    }
    greeting = ("Hallo" if german else "Hello") + " " + recipient.first_name + ","
    intro = ("Zur Erinnerung: Dein nächster Unterrichtstermin." if reminder else "Ein neuer Unterrichtstermin wurde eingetragen.") if german else (
        "This is a reminder of your upcoming lesson." if reminder else "A new lesson has been scheduled.")
    labels = ("Zeit", "Ort", "Schüler", "Lehrkraft", "Instrument", "Dauer") if german else (
        "Time", "Location", "Student", "Instructor", "Instrument", "Duration")
    values = (date, context["location"], student_name, context["instructor_name"],
              instrument, str(lesson.duration_minutes) + (" Minuten" if german else " minutes"))
    context["plain_text"] = "\n".join([greeting, "", intro, ""] + [
        f"{label}: {value}" for label, value in zip(labels, values)
    ] + ["", context["lesson_url"], "", "Bei Fragen wende dich bitte an die Lehrkraft." if german else
         "Please contact your instructor if you have any questions."])
    return subject, context
