"""Database functions for pebbles, candles and yahrzeit reminders.

The tables are in `tributes_schema.sql`. Each function takes an open
connection from `db.connect()`, whose `with` block commits the change; the API
(tributes.py) and the reminder emails (send_reminders.py) call them.

Create the tables once per database, with the sign-in tables they refer to,
and fill in the yahrzeit dates:

    python backend/tributes_db.py
"""
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from uuid import UUID

import psycopg

import auth_db
import db
import yahrzeit

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
SCHEMA          = db.BACKEND_DIR / "tributes_schema.sql"
PEBBLE_INTERVAL = timedelta(days=30)            # one pebble per user per person this often
CANDLE_LIFETIME = timedelta(days=30)            # how long a candle burns
REFUSALS_TO_BLOCK = 5                           # refused messages within MESSAGE_BLOCK that block…
MESSAGE_BLOCK   = timedelta(days=1)             # …a user's messages for this long
TABLES          = ("app_user", "tribute", "subscription", "yahrzeit")

TABLES_READY_SQL = """
    SELECT bool_and(to_regclass(name) IS NOT NULL) AS ready FROM unnest(%s::text[]) AS name
"""
PERSON_SQL = """
    SELECT person.id, person.name_es, person.surname_es, person.name_he, person.surname_he,
           grave.section, grave.row_label, grave.stone_number
      FROM person JOIN grave ON grave.id = person.grave_id
     WHERE person.id = %s
"""
# FOR UPDATE makes a second request of the same user wait until the first one
# commits, so two clicks at once cannot both get past a tribute rule.
LOCK_USER_SQL = "SELECT id, email, display_name FROM app_user WHERE id = %s FOR UPDATE"
BURNING_CANDLES_SQL = """
    SELECT tribute.user_id, app_user.display_name, tribute.created_at
      FROM tribute JOIN app_user ON app_user.id = tribute.user_id
     WHERE tribute.person_id = %s AND tribute.kind = 'candle' AND tribute.status = 'approved'
       AND tribute.created_at > now() - %s
     ORDER BY tribute.created_at DESC
"""
PEBBLES_SQL = """
    SELECT tribute.id, tribute.user_id, app_user.display_name, tribute.relation,
           tribute.message, tribute.created_at, tribute.edited_at
      FROM tribute JOIN app_user ON app_user.id = tribute.user_id
     WHERE tribute.person_id = %s AND tribute.kind = 'pebble' AND tribute.status = 'approved'
     ORDER BY tribute.created_at DESC
"""
# Every pebble counts towards the limit except a rejected one; a removed one
# counts, so that a moderator's removal is no way round the rule.
LAST_PEBBLE_SQL = """
    SELECT created_at, status
      FROM tribute
     WHERE user_id = %s AND person_id = %s AND kind = 'pebble' AND status <> 'rejected'
       AND created_at > now() - %s
     ORDER BY created_at DESC
     LIMIT 1
"""
# A user's refused messages recent enough to block their messages now: a
# block lasts MESSAGE_BLOCK from a refusal that ends a run of
# REFUSALS_TO_BLOCK within MESSAGE_BLOCK, so two spans of it reach back far
# enough. Only a new pebble's refusal is kept (a refused edit saves nothing).
RECENT_REFUSALS_SQL = """
    SELECT created_at
      FROM tribute
     WHERE user_id = %s AND kind = 'pebble' AND status = 'rejected'
       AND created_at > now() - %s
     ORDER BY created_at
"""
OWN_CANDLE_SQL = """
    SELECT max(created_at) AS created_at
      FROM tribute
     WHERE user_id = %s AND person_id = %s AND kind = 'candle' AND status = 'approved'
       AND created_at > now() - %s
"""
ADD_TRIBUTE_SQL = """
    INSERT INTO tribute (person_id, user_id, kind, relation, message, status)
         VALUES (%s, %s, %s, %s, %s, %s)
      RETURNING id, relation, message, created_at, edited_at
"""
OWN_PEBBLE_SQL = """
    SELECT id FROM tribute
     WHERE id = %s AND user_id = %s AND kind = 'pebble' AND status = 'approved'
"""
# An author edits or deletes a pebble only while it is theirs and shown on its
# record (approved): the statement itself checks, so a pebble removed by a
# moderator a moment earlier is never changed.
EDIT_PEBBLE_SQL = """
    UPDATE tribute SET relation = %s, message = %s, edited_at = now()
     WHERE id = %s AND user_id = %s AND kind = 'pebble' AND status = 'approved'
 RETURNING id, relation, message, created_at, edited_at
"""
DELETE_PEBBLE_SQL = """
    DELETE FROM tribute
     WHERE id = %s AND user_id = %s AND kind = 'pebble' AND status = 'approved'
 RETURNING id
"""
# A moderator's removal keeps the row with the status "removed", so the pebble
# still counts towards its author's 30 days (LAST_PEBBLE_SQL) and the author
# can no longer edit or delete it (OWN_PEBBLE_SQL).
REMOVE_PEBBLE_SQL = """
    UPDATE tribute SET status = 'removed'
     WHERE id = %s AND kind = 'pebble' AND status = 'approved'
 RETURNING id
"""
NEXT_YAHRZEIT_SQL = """
    SELECT hebrew_year, hebrew_month, hebrew_day, civil_date
      FROM yahrzeit
     WHERE person_id = %s AND civil_date >= %s
     ORDER BY civil_date
     LIMIT 1
"""
IS_SUBSCRIBED_SQL = "SELECT 1 FROM subscription WHERE user_id = %s AND person_id = %s"
SUBSCRIBE_SQL = """
    INSERT INTO subscription (user_id, person_id, unsubscribe_token)
         VALUES (%s, %s, %s)
    ON CONFLICT (user_id, person_id) DO NOTHING
"""
UNSUBSCRIBE_SQL = "DELETE FROM subscription WHERE user_id = %s AND person_id = %s"
SUBSCRIPTION_BY_TOKEN_SQL = """
    SELECT subscription.person_id, app_user.email
      FROM subscription JOIN app_user ON app_user.id = subscription.user_id
     WHERE subscription.unsubscribe_token = %s
"""
DELETE_BY_TOKEN_SQL = "DELETE FROM subscription WHERE unsubscribe_token = %s RETURNING person_id"


@dataclass(frozen=True)
class PebbleText:
    """What a pebble's author writes: a relation key (tributes.RELATIONS) and a
    message, each None when left out."""
    relation: str | None = None
    message: str | None = None


# ═════════════════════════════════════════════════════════════════════════════
# SETTING UP
# ═════════════════════════════════════════════════════════════════════════════
def create_tables(conn: psycopg.Connection) -> None:
    """Create the sign-in tables and the tables of this module where they are missing."""
    auth_db.create_tables(conn)
    conn.execute(SCHEMA.read_text(encoding="utf-8"))


def tables_ready(conn: psycopg.Connection) -> bool:
    """True if the database holds the sign-in tables and the tables of this module."""
    return bool(conn.execute(TABLES_READY_SQL, (list(TABLES),)).fetchone()["ready"])


# ═════════════════════════════════════════════════════════════════════════════
# PEOPLE AND USERS
# ═════════════════════════════════════════════════════════════════════════════
def get_person(conn: psycopg.Connection, person_id: UUID) -> dict | None:
    """Return a person's four name columns with their grave's section, row and stone, or None."""
    return conn.execute(PERSON_SQL, (person_id,)).fetchone()


def lock_user(conn: psycopg.Connection, user_id: str | UUID) -> dict | None:
    """Lock a user's row until the transaction ends, and return it (or None if there is none).

    Call it first in every transaction that checks a tribute rule and then
    writes, so that the check and the write are one step for that user.
    """
    return conn.execute(LOCK_USER_SQL, (user_id,)).fetchone()


# ═════════════════════════════════════════════════════════════════════════════
# TRIBUTES
# ═════════════════════════════════════════════════════════════════════════════
def burning_candles(conn: psycopg.Connection, person_id: UUID) -> list[dict]:
    """Return the candles burning for a person, newest first: user_id, display_name, created_at."""
    return conn.execute(BURNING_CANDLES_SQL, (person_id, CANDLE_LIFETIME)).fetchall()


def approved_pebbles(conn: psycopg.Connection, person_id: UUID) -> list[dict]:
    """Return the pebbles shown on a person's record, newest first.

    Each has id, user_id, display_name, relation, message, created_at and edited_at.
    """
    return conn.execute(PEBBLES_SQL, (person_id,)).fetchall()


def last_counted_pebble(conn: psycopg.Connection, user_id: str | UUID,
                        person_id: UUID) -> dict | None:
    """Return the user's last pebble for the person that still counts towards
    the limit (within PEBBLE_INTERVAL, not rejected), or None.

    Returns:
        {"created_at": when it was placed, "status": "approved", or "removed"
        when a moderator took it off the record}, or None when there is none.
    """
    return conn.execute(LAST_PEBBLE_SQL, (user_id, person_id, PEBBLE_INTERVAL)).fetchone()


def block_end(refusals: list[datetime], now: datetime) -> datetime | None:
    """Return when a block on a user's messages ends, or None when they are not blocked.

    REFUSALS_TO_BLOCK refused messages within MESSAGE_BLOCK of each other
    block the user's messages for MESSAGE_BLOCK from the last of them (the
    team's decision D2: five refusals block an account for a day).

    Args:
        refusals: when the user's messages were refused, oldest first.
        now: the current time, with a time zone like the refusals.
    """
    end = None
    for last in range(REFUSALS_TO_BLOCK - 1, len(refusals)):
        first = last - (REFUSALS_TO_BLOCK - 1)
        if refusals[last] - refusals[first] <= MESSAGE_BLOCK:
            end = refusals[last] + MESSAGE_BLOCK
    return end if end is not None and end > now else None


def messages_blocked_until(conn: psycopg.Connection, user_id: str | UUID) -> datetime | None:
    """Return when the block on a user's messages ends, or None when they may write one."""
    rows = conn.execute(RECENT_REFUSALS_SQL, (user_id, 2 * MESSAGE_BLOCK)).fetchall()
    return block_end([row["created_at"] for row in rows], datetime.now(timezone.utc))


def own_burning_candle(conn: psycopg.Connection, user_id: str | UUID,
                       person_id: UUID) -> object | None:
    """Return when the user lit the candle still burning for the person, or None."""
    row = conn.execute(OWN_CANDLE_SQL, (user_id, person_id, CANDLE_LIFETIME)).fetchone()
    return row["created_at"]


def add_pebble(conn: psycopg.Connection, person_id: UUID, user_id: str | UUID,
               text: PebbleText, status: str = "approved") -> dict:
    """Save a pebble.

    Args:
        conn: an open connection.
        person_id: the person it is for.
        user_id: its author.
        text: its relation and message.
        status: "approved", or "rejected" for a message the checker refused.

    Returns:
        Its id, relation, message, created_at and edited_at.
    """
    return conn.execute(ADD_TRIBUTE_SQL, (person_id, user_id, "pebble", text.relation,
                                          text.message, status)).fetchone()


def add_candle(conn: psycopg.Connection, person_id: UUID, user_id: str | UUID) -> dict:
    """Light a candle; return the tribute row (id, created_at, …), which burns from created_at."""
    return conn.execute(ADD_TRIBUTE_SQL,
                        (person_id, user_id, "candle", None, None, "approved")).fetchone()


def own_pebble_exists(conn: psycopg.Connection, pebble_id: UUID, user_id: str | UUID) -> bool:
    """True if the pebble is shown on its record and the user placed it."""
    return conn.execute(OWN_PEBBLE_SQL, (pebble_id, user_id)).fetchone() is not None


def edit_pebble(conn: psycopg.Connection, pebble_id: UUID, user_id: str | UUID,
                text: PebbleText) -> dict | None:
    """Change the relation and message of a user's own pebble, setting edited_at.

    Returns:
        The pebble, or None when it is not the user's or no longer shown.
    """
    return conn.execute(EDIT_PEBBLE_SQL,
                        (text.relation, text.message, pebble_id, user_id)).fetchone()


def delete_pebble(conn: psycopg.Connection, pebble_id: UUID, user_id: str | UUID) -> bool:
    """Delete a user's own pebble, which then stops counting towards the limit.

    Returns:
        True if it was deleted; False when it is not the user's or no longer shown.
    """
    return conn.execute(DELETE_PEBBLE_SQL, (pebble_id, user_id)).fetchone() is not None


def remove_pebble(conn: psycopg.Connection, pebble_id: UUID) -> bool:
    """Take a pebble off its record as a moderator (A5), keeping it as "removed".

    Returns:
        True if a pebble shown on a record was removed; False if there is no
        such pebble or it was already hidden (removed or rejected).
    """
    return conn.execute(REMOVE_PEBBLE_SQL, (pebble_id,)).fetchone() is not None


# ═════════════════════════════════════════════════════════════════════════════
# YAHRZEIT REMINDERS
# ═════════════════════════════════════════════════════════════════════════════
def next_yahrzeit(conn: psycopg.Connection, person_id: UUID, today: date) -> dict | None:
    """Return a person's next yahrzeit falling on or after `today`, or None if none is known.

    It has hebrew_year, hebrew_month, hebrew_day and civil_date.
    """
    return conn.execute(NEXT_YAHRZEIT_SQL, (person_id, today)).fetchone()


def is_subscribed(conn: psycopg.Connection, user_id: str | UUID, person_id: UUID) -> bool:
    """True if the user gets reminders of the person's yahrzeit."""
    return conn.execute(IS_SUBSCRIBED_SQL, (user_id, person_id)).fetchone() is not None


def subscribe(conn: psycopg.Connection, user_id: str | UUID, person_id: UUID, token: str) -> None:
    """Start reminders of a person's yahrzeit for a user; a second call changes nothing."""
    conn.execute(SUBSCRIBE_SQL, (user_id, person_id, token))


def unsubscribe(conn: psycopg.Connection, user_id: str | UUID, person_id: UUID) -> None:
    """Stop a user's reminders of a person's yahrzeit."""
    conn.execute(UNSUBSCRIBE_SQL, (user_id, person_id))


def subscription_by_token(conn: psycopg.Connection, token: str) -> dict | None:
    """Return the person_id and the user's email of the subscription with this token, or None."""
    return conn.execute(SUBSCRIPTION_BY_TOKEN_SQL, (token,)).fetchone()


def unsubscribe_by_token(conn: psycopg.Connection, token: str) -> bool:
    """Delete the subscription with this token; True if there was one."""
    return conn.execute(DELETE_BY_TOKEN_SQL, (token,)).fetchone() is not None


def main() -> None:
    """Create the tables in the database named by DATABASE_URL and fill in the yahrzeit dates."""
    url = db.database_url()
    with db.connect(url) as conn:
        create_tables(conn)
        count = yahrzeit.refresh(conn)
    print(f"The tribute and reminder tables are in place in {db.describe_database(url)}, "
          f"with {count} yahrzeit dates.")


if __name__ == "__main__":
    main()
