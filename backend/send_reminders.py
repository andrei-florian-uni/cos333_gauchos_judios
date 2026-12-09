"""Email the yahrzeit reminders: the job the Render cron job is to run, twice a day.

Each run finds the yahrzeits that fall tomorrow (in Argentina's time zone)
and are not yet reminded of, and emails every subscriber. The yahrzeit begins
at sunset this evening, so the email invites them to light a candle. Each
email holds its text in English and in Spanish, a link to the record and a
link that stops the reminders. Once every subscriber of a yahrzeit has been
emailed, its `reminder_sent_at` is set, so a later run that day skips it.

The cron job runs twice a day, at 09:00 and 15:00 in Argentina, both before
sunset. The second run sends nothing new; it is there to retry: a yahrzeit
whose email failed for any subscriber is left unmarked, so the afternoon run
emails its subscribers again. The next day's run would not, since it looks
for the next day's yahrzeits.

Before looking, the run refreshes the yahrzeit dates (yahrzeit.refresh), so
the table always reaches ten years ahead.

The emails go through Resend's HTTPS API (Project Design › Application
Architecture). Each carries an idempotency key made from the subscription
and the Hebrew year, which Resend remembers for 24 hours, so the afternoon's
retry does not deliver a second copy to a subscriber whose email went out in
the morning. Settings come from the environment or `backend/.env`:

    DATABASE_URL      the archive's database
    FRONTEND_URL      the site's address, for the links (as in auth.py)
    RESEND_API_KEY    the Resend account's API key
    REMINDER_FROM     the sender, e.g. "Los Gauchos Judíos <recordatorios@example.org>";
                      Resend sends only from a domain verified in the account
    REMINDER_REPLY_TO optional: where replies go, e.g. the team's Gmail address

While RESEND_API_KEY or REMINDER_FROM is missing, the run prints the emails
instead of sending them, and marks nothing as sent.

    python backend/send_reminders.py                   # the cron job: tomorrow's reminders
    python backend/send_reminders.py --dry-run         # print them, send nothing
    python backend/send_reminders.py --date 2027-05-20 # as if today were that day

On Render: the cron job `yahrzeit-reminders`, defined in the repository's
`render.yaml` Blueprint, with root directory `backend`, build command
`pip install -r requirements.txt`, command `python send_reminders.py` and
schedule `0 12,18 * * *` (12:00 and 18:00 UTC, 09:00 and 15:00 in Argentina),
with the settings above in its environment.
"""
import argparse
import html
import os
import sys
from dataclasses import dataclass
from datetime import date, timedelta

import psycopg
import requests
from pyluach import hebrewcal

import db
import tributes_db
import yahrzeit

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
RESEND_URL     = "https://api.resend.com/emails"
RESEND_TIMEOUT = 10                             # seconds to wait for Resend's answer
SITE_NAME      = "Los Gauchos Judíos"

CIVIL_MONTHS_EN = ("January", "February", "March", "April", "May", "June", "July", "August",
                   "September", "October", "November", "December")
CIVIL_MONTHS_ES = ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
                   "septiembre", "octubre", "noviembre", "diciembre")
WEEKDAYS_EN = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
WEEKDAYS_ES = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")
# Months as pyluach numbers them; 12 is Adar I in a leap year.
HEBREW_MONTHS = {1: "Nisan", 2: "Iyar", 3: "Sivan", 4: "Tammuz", 5: "Av", 6: "Elul",
                 7: "Tishrei", 8: "Cheshvan", 9: "Kislev", 10: "Tevet", 11: "Shevat",
                 12: "Adar", 13: "Adar II"}
# Spanish particles stay in lower case when a name carved in capitals is
# written in title case, as on the site (frontend/src/labels.js › PARTICLES).
PARTICLES = {"de", "del", "la", "las", "los", "y", "e", "da", "di", "van", "von"}

DUE_SQL = """
    SELECT yahrzeit.person_id, yahrzeit.hebrew_year, yahrzeit.hebrew_month,
           yahrzeit.hebrew_day, yahrzeit.civil_date,
           subscription.id AS subscription_id, subscription.unsubscribe_token,
           app_user.email, app_user.display_name,
           person.name_es, person.surname_es, person.name_he, person.surname_he,
           grave.section, grave.row_label, grave.stone_number
      FROM yahrzeit
      JOIN subscription ON subscription.person_id = yahrzeit.person_id
      JOIN app_user ON app_user.id = subscription.user_id
      JOIN person ON person.id = yahrzeit.person_id
      JOIN grave ON grave.id = person.grave_id
     WHERE yahrzeit.civil_date = %s AND yahrzeit.reminder_sent_at IS NULL
     ORDER BY yahrzeit.person_id, app_user.email
"""
MARK_SENT_SQL = """
    UPDATE yahrzeit SET reminder_sent_at = now() WHERE person_id = %s AND hebrew_year = %s
"""


@dataclass
class Email:
    """One reminder, ready to send."""
    to: str
    subject: str
    text: str
    html: str
    unsubscribe_url: str
    idempotency_key: str


# ═════════════════════════════════════════════════════════════════════════════
# WRITING THE EMAIL
# ═════════════════════════════════════════════════════════════════════════════
def display_word(word: str, is_first: bool) -> str:
    """Return a word of a name as the site shows it: "GOLDBERG" → "Goldberg", "DE" → "de".

    Words in mixed case are left as carved.
    """
    if not word.isupper() or len(word) < 2:
        return word
    if not is_first and word.lower() in PARTICLES:
        return word.lower()
    return "-".join(part.capitalize() for part in word.split("-"))


def person_name(row: dict) -> str:
    """Return a person's name as the email gives it: the Latin name, or the Hebrew one."""
    latin = " ".join(part for part in (row["name_es"], row["surname_es"]) if part)
    if latin:
        return " ".join(display_word(word, place == 0)
                        for place, word in enumerate(latin.split()))
    return " ".join(part for part in (row["name_he"], row["surname_he"]) if part)


def hebrew_date_text(row: dict) -> str:
    """Return the anniversary's Hebrew date in words: "14 Iyar 5787", "3 Adar I 5784"."""
    month = HEBREW_MONTHS[row["hebrew_month"]]
    if row["hebrew_month"] == 12 and hebrewcal.Year(row["hebrew_year"]).leap:
        month = "Adar I"
    return f"{row['hebrew_day']} {month} {row['hebrew_year']}"


@dataclass
class ReminderText:
    """The words of one reminder, in each language: a greeting, the news, an
    invitation to light a candle (followed by the record's link) and a footer
    (followed by the unsubscribe link)."""
    name: str
    english: list[str]
    spanish: list[str]
    record_url: str
    unsubscribe_url: str


def spoken_dates(day: date) -> tuple[str, str]:
    """Return a civil date in English and in Spanish, with its weekday:
    ("Friday, 21 May 2027", "viernes 21 de mayo de 2027")."""
    english = f"{WEEKDAYS_EN[day.weekday()]}, {day.day} {CIVIL_MONTHS_EN[day.month - 1]} {day.year}"
    spanish = f"{WEEKDAYS_ES[day.weekday()]} {day.day} de {CIVIL_MONTHS_ES[day.month - 1]}"
    return english, f"{spanish} de {day.year}"


def reminder_text(row: dict, site: str) -> ReminderText:
    """Write the words of the reminder for one subscriber (the Spanish uses voseo, as the site).

    Args:
        row: a row of DUE_SQL: the yahrzeit, the subscriber and the person.
        site: the site's address, FRONTEND_URL, with no trailing slash.
    """
    name = person_name(row)
    hebrew = hebrew_date_text(row)
    english_date, spanish_date = spoken_dates(row["civil_date"])
    greeting = row["display_name"] or ""
    ref = db.grave_ref(row["section"], row["row_label"], row["stone_number"])
    return ReminderText(
        name=name,
        english=[f"Dear {greeting}," if greeting else "Hello,",
                 f"Tomorrow, {english_date} ({hebrew}), is the yahrzeit of {name}. "
                 "It begins at sunset this evening.",
                 "You may wish to light a candle in their memory on the archive:",
                 f"You receive this email because you asked for yahrzeit reminders for "
                 f"{name}. To stop them:"],
        spanish=[f"Hola, {greeting}:" if greeting else "Hola:",
                 f"Mañana, {spanish_date} ({hebrew}), es el yahrzeit de {name}. "
                 "Comienza hoy al atardecer.",
                 "Si querés, podés encender una vela en su memoria en el archivo:",
                 f"Recibís este correo porque pediste recordatorios del yahrzeit de "
                 f"{name}. Para dejar de recibirlos:"],
        record_url=f"{site}/record/{ref}?person={row['person_id']}",
        unsubscribe_url=f"{site}/unsubscribe/{row['unsubscribe_token']}")


def plain_body(words: ReminderText) -> str:
    """Return the reminder as plain text: English, Spanish, then both footers."""
    english, spanish = words.english, words.spanish
    return "\n\n".join([*english[:3], words.record_url, *spanish[:3], words.record_url, "—",
                         english[3], spanish[3], words.unsubscribe_url])


def html_body(words: ReminderText) -> str:
    """Return the reminder as HTML, with the same words as plain_body."""
    record = html.escape(words.record_url)
    unsubscribe = html.escape(words.unsubscribe_url)
    parts = []
    for language, lines in (("en", words.english), ("es", words.spanish)):
        parts += [f'<p lang="{language}">{html.escape(line)}</p>' for line in lines[:2]]
        parts.append(f'<p lang="{language}">{html.escape(lines[2])} '
                     f'<a href="{record}">{SITE_NAME}</a></p>')
        if language == "en":
            parts.append('<hr style="border:none;border-top:1px solid #d4cbb8">')
    parts.append(f'<p style="color:#6c757d;font-size:13px">{html.escape(words.english[3])} '
                 f'<a href="{unsubscribe}">Unsubscribe</a><br>'
                 f'<span lang="es">{html.escape(words.spanish[3])} '
                 f'<a href="{unsubscribe}">Darse de baja</a></span></p>')
    return ('<div style="font-family:Georgia,serif;font-size:16px;color:#212529">'
            + "".join(parts) + "</div>")


def write_email(row: dict, site: str) -> Email:
    """Write the reminder for one subscriber, in English and then in Spanish.

    Args:
        row: a row of DUE_SQL: the yahrzeit, the subscriber and the person.
        site: the site's address, FRONTEND_URL, with no trailing slash.
    """
    words = reminder_text(row, site)
    return Email(to=row["email"],
                 subject=f"Yahrzeit of {words.name}: tomorrow · Yahrzeit de {words.name}: mañana",
                 text=plain_body(words), html=html_body(words),
                 unsubscribe_url=words.unsubscribe_url,
                 idempotency_key=f"yahrzeit-{row['subscription_id']}-{row['hebrew_year']}")


# ═════════════════════════════════════════════════════════════════════════════
# SENDING
# ═════════════════════════════════════════════════════════════════════════════
def send_with_resend(email: Email, settings: dict[str, str]) -> None:
    """Send one email through Resend's API.

    Raises:
        requests.RequestException: Resend could not be reached or refused the email.
    """
    payload = {"from": settings["REMINDER_FROM"], "to": [email.to], "subject": email.subject,
               "text": email.text, "html": email.html,
               "headers": {"List-Unsubscribe": f"<{email.unsubscribe_url}>"}}
    if settings.get("REMINDER_REPLY_TO"):
        payload["reply_to"] = settings["REMINDER_REPLY_TO"]
    response = requests.post(RESEND_URL, json=payload, timeout=RESEND_TIMEOUT,
                             headers={"Authorization": f"Bearer {settings['RESEND_API_KEY']}",
                                      "Idempotency-Key": email.idempotency_key})
    response.raise_for_status()


def print_email(email: Email) -> None:
    """Print an email instead of sending it."""
    print("─" * 72)
    print(f"  To: {email.to}\n  Subject: {email.subject}")
    print("─" * 72)
    print(email.text)


def read_settings() -> tuple[str, dict[str, str] | None]:
    """Return the site's address, and the sending settings or None when sending is off.

    Raises:
        SystemExit: FRONTEND_URL is not set, so the links could not be written.
    """
    db.load_environment()
    site = os.environ.get("FRONTEND_URL", "").strip().rstrip("/")
    if not site:
        raise SystemExit("FRONTEND_URL is not set: add it to backend/.env or the environment")
    names = ("RESEND_API_KEY", "REMINDER_FROM", "REMINDER_REPLY_TO")
    settings = {name: os.environ.get(name, "").strip() for name in names}
    if not settings["RESEND_API_KEY"] or not settings["REMINDER_FROM"]:
        return site, None
    return site, settings


# ═════════════════════════════════════════════════════════════════════════════
# RUN
# ═════════════════════════════════════════════════════════════════════════════
def send_due_reminders(conn: psycopg.Connection, today: date, site: str,
                       settings: dict[str, str] | None) -> tuple[int, int]:
    """Email every subscriber of the yahrzeits falling the day after `today`.

    A yahrzeit is marked as reminded, and committed, as soon as all of its
    subscribers have been emailed; one that failed for anyone stays unmarked,
    and the idempotency keys keep a second run from emailing the others again.

    Args:
        conn: an open connection.
        today: the day the reminders are sent; the yahrzeits fall the day after.
        site: the site's address, for the links.
        settings: the sending settings, or None to print the emails instead.

    Returns:
        How many emails were sent (or printed) and how many failed.
    """
    rows = conn.execute(DUE_SQL, (today + timedelta(days=1),)).fetchall()
    sent = failed = 0
    by_yahrzeit = {}
    for row in rows:
        by_yahrzeit.setdefault((row["person_id"], row["hebrew_year"]), []).append(row)
    for (person_id, hebrew_year), subscribers in by_yahrzeit.items():
        all_sent = True
        for row in subscribers:
            email = write_email(row, site)
            if settings is None:
                print_email(email)
                sent += 1
                continue
            try:
                send_with_resend(email, settings)
                sent += 1
            except requests.RequestException as error:
                # Only the kind of error: its text could hold the address or the key.
                print(f"  [WARN] a reminder could not be sent: {type(error).__name__}",
                      file=sys.stderr)
                failed += 1
                all_sent = False
        if settings is not None and all_sent:
            conn.execute(MARK_SENT_SQL, (person_id, hebrew_year))
            conn.commit()
    return sent, failed


def main() -> None:
    """Refresh the yahrzeit dates, then send (or print) tomorrow's reminders."""
    parser = argparse.ArgumentParser(description="Email tomorrow's yahrzeit reminders.")
    parser.add_argument("--date", type=date.fromisoformat,
                        help="the day to send for, as YYYY-MM-DD; today in Argentina by default")
    parser.add_argument("--dry-run", action="store_true", help="print the emails, send nothing")
    args = parser.parse_args()

    site, settings = read_settings()
    if args.dry_run:
        settings = None
    elif settings is None:
        print("RESEND_API_KEY or REMINDER_FROM is not set, so the emails are printed, not sent.")
    today = args.date or yahrzeit.argentina_today()
    with db.connect() as conn:
        if not tributes_db.tables_ready(conn):
            raise SystemExit("The reminder tables are missing: run python backend/tributes_db.py")
        dates_held = yahrzeit.refresh(conn)
        conn.commit()
        sent, failed = send_due_reminders(conn, today, site, settings)
    verb = "sent" if settings is not None else "printed"
    print(f"Yahrzeit reminders for {today + timedelta(days=1)}: {sent} {verb}, {failed} failed "
          f"({dates_held} yahrzeit dates held).")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
