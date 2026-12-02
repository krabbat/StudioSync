"""Translate known system-generated notifications without rewriting stored content.

User-authored message bodies, names and unrecognised custom notifications are
preserved. New lesson notifications carry an offset-aware timestamp; historical
strings without an offset or year retain the recorded date and time.
"""
import re
from datetime import datetime
from zoneinfo import ZoneInfo

BERLIN = ZoneInfo("Europe/Berlin")
MONTHS = ("January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December")
SHORT_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
GERMAN_MONTHS = ("Januar", "Februar", "März", "April", "Mai", "Juni", "Juli",
                 "August", "September", "Oktober", "November", "Dezember")

# Exact titles, scoped to the notification type; never replace arbitrary text.
TITLES = {
    "welcome": {"Welcome": "Willkommen", "Welcome to StudioSync!": "Willkommen bei StudioSync!"},
    "lesson_scheduled": {"New Lesson Scheduled": "Neuer Unterrichtstermin", "Lesson Scheduled": "Unterricht geplant"},
    "lesson_reminder": {"Upcoming Lesson Reminder": "Unterrichtserinnerung", "Lesson Reminder": "Unterrichtserinnerung"},
    "lesson_cancelled": {"Lesson Cancelled": "Unterricht abgesagt"},
    "new_student": {"New Student": "Neuer Schüler", "New Student Assigned": "Neuer Schüler zugewiesen",
                    "New Student Registration": "Neue Schülerregistrierung"},
    "new_message": {"New Message": "Neue Nachricht"},
    "payment_received": {"Payment Received": "Zahlung erhalten"},
    "payment_due": {"Payment Due": "Zahlung fällig"},
    "document_pending": {"Document Requires Signature": "Dokument zur Unterschrift",
                         "Document Pending Signature": "Dokument wartet auf Unterschrift"},
    "document_signed": {"Document Signed": "Dokument unterschrieben"},
    "system_update": {"System Update": "Systemaktualisierung", "New Feature Available": "Neue Funktion verfügbar"},
    "inventory_request": {"Inventory Request": "Inventaranfrage"},
    "room_reserved": {"Practice Room Reserved": "Übungsraum reserviert"},
    "instructor_request": {"Instructor Role Requested": "Lehrerrolle beantragt", "Instructor Role Request": "Anfrage zur Lehrerrolle"},
}


def recipient_language(user):
    preferences = getattr(user, "preferences", None)
    return "en" if isinstance(preferences, dict) and preferences.get("language") == "en" else "de"


def format_date(value, language):
    local = value.astimezone(BERLIN)
    if language == "de":
        return local.strftime("%d.%m.%Y, %H:%M Uhr")
    return f"{local.day:02d} {SHORT_MONTHS[local.month - 1]} {local.year}, {local:%H:%M}"


def lesson_date_text(value, language):
    """Format an ISO timestamp or translate a known legacy date literally."""
    try:
        date = datetime.fromisoformat(value)
        if date.tzinfo is not None and date.utcoffset() is not None:
            return format_date(date, language)
    except ValueError:
        pass
    if language != "de":
        return value
    match = re.fullmatch(r"([A-Za-z]+) (\d{1,2}) at (\d{1,2}):(\d{2}) (AM|PM)", value)
    if match and match[1] in MONTHS:
        month, day, hour, minute, meridiem = match.groups()
        if 1 <= int(day) <= 31 and 1 <= int(hour) <= 12 and 0 <= int(minute) < 60:
            hour24 = int(hour) % 12 + (12 if meridiem == "PM" else 0)
            return f"{int(day)}. {GERMAN_MONTHS[MONTHS.index(month)]}, {hour24:02d}:{minute} Uhr"
    match = re.fullmatch(r"(\d{1,2}):(\d{2}) (AM|PM)", value)
    if match and 1 <= int(match[1]) <= 12 and 0 <= int(match[2]) < 60:
        hour24 = int(match[1]) % 12 + (12 if match[3] == "PM" else 0)
        return f"{hour24:02d}:{match[2]} Uhr"
    return value


def notification_text(kind, title, message, language):
    """Return display text only. Never change recipients or stored records."""
    german = language == "de"
    translated_title = TITLES.get(kind, {}).get(title, title) if german else title

    if kind == "new_message":
        match = re.fullmatch(r"New Message from (.+)", title, re.DOTALL)
        if german and match:
            translated_title = f"Neue Nachricht von {match[1]}"
        return translated_title, message

    if kind == "lesson_scheduled" and title in TITLES[kind]:
        match = re.fullmatch(r"Your (.*?) lesson is scheduled for (.+)", message)
        if match:
            date = lesson_date_text(match[2], language)
            message = (f"Dein Unterricht ({match[1]}) ist für {date} geplant." if german
                       else f"Your {match[1]} lesson is scheduled for {date}")
        else:
            match = re.fullmatch(r"Lesson with (.*?) scheduled for (.+)", message)
            if match:
                name = "einer Gruppe" if german and match[1] == "a group" else match[1]
                date = lesson_date_text(match[2], language)
                message = (f"Unterricht mit {name} ist für {date} geplant." if german
                           else f"Lesson with {name} scheduled for {date}")
    elif kind == "lesson_reminder" and title in TITLES[kind]:
        match = re.fullmatch(r"Your (.*?) lesson is (tomorrow at|coming up on) (.+)", message)
        if match:
            date = lesson_date_text(match[3], language)
            prefix = "morgen um " if match[2] == "tomorrow at" else "am "
            message = (f"Dein Unterricht ({match[1]}) findet {prefix}{date} statt." if german
                       else f"Your {match[1]} lesson is {match[2]} {date}")
        else:
            match = re.fullmatch(r"Lesson with (.*?) (tomorrow at|coming up on) (.+)", message)
            if match:
                date = lesson_date_text(match[3], language)
                prefix = "morgen um " if match[2] == "tomorrow at" else "am "
                message = (f"Unterricht mit {match[1]} findet {prefix}{date} statt." if german
                           else f"Lesson with {match[1]} {match[2]} {date}")
    elif german:
        # Only recognised, exact system templates. Captured values are data.
        patterns = {
            ("new_student", "New Student Assigned"): (
                r"(.+) has been added to your students", r"\1 wurde deinen Schülern hinzugefügt."),
            ("new_student", "New Student Registration"): (
                r"New student (.+) has registered and is pending approval\.", r"\1 hat sich registriert und wartet auf Freigabe."),
            ("document_pending", "Document Requires Signature"): (
                r"Please review and sign: (.+)", r"Bitte prüfen und unterschreiben: \1"),
            ("instructor_request", "Instructor Role Requested"): (
                r"(.+) has requested to be an instructor\.", r"\1 hat die Lehrerrolle beantragt."),
            ("system_update", "New Feature Available"): (
                r"Check out the new calendar view!", r"Entdecke die neue Kalenderansicht!"),
        }
        pattern = patterns.get((kind, title))
        if pattern and re.fullmatch(pattern[0], message, re.DOTALL):
            message = re.sub(pattern[0], pattern[1], message, count=1, flags=re.DOTALL)
    return translated_title, message


def time_ago(created, now, language):
    seconds = max(0, int((now - created).total_seconds()))
    if seconds < 60:
        return "Gerade eben" if language == "de" else "Just now"
    if seconds < 3600:
        amount, de_unit, en_unit = seconds // 60, "Minute", "minute"
    elif seconds < 86400:
        amount, de_unit, en_unit = seconds // 3600, "Stunde", "hour"
    elif seconds < 7 * 86400:
        amount, de_unit, en_unit = seconds // 86400, "Tag", "day"
    else:
        local = created.astimezone(BERLIN)
        return (local.strftime("%d.%m.%Y") if language == "de"
                else f"{local.day:02d} {SHORT_MONTHS[local.month - 1]} {local.year}")
    if language == "de":
        plural = {"Minute": "Minuten", "Stunde": "Stunden", "Tag": "Tagen"}
        return f"Vor {amount} {de_unit if amount == 1 else plural[de_unit]}"
    return f"{amount} {en_unit}{'' if amount == 1 else 's'} ago"
