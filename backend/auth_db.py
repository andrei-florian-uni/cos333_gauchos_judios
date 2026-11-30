"""Database functions for Google sign-in: users and single-use login codes.

They follow the nonce and user functions of `database.py` in Bob Dondero's
PennyReactViteGoogle example, on the connections of `db.py`. Each takes an open
connection, whose `with` block commits the change.

Create the two tables (auth_schema.sql) in the database named by DATABASE_URL
once, before turning sign-in on:

    python backend/auth_db.py
"""
from uuid import UUID

import psycopg

import db

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
SCHEMA         = db.BACKEND_DIR / "auth_schema.sql"
NONCE_LIFETIME = 120                            # seconds a login code can be exchanged for

# A returning user keeps the same row, and so the same id and admin flag.
PUT_USER_SQL = """
    INSERT INTO app_user (google_sub, email, display_name)
         VALUES (%s, %s, %s)
    ON CONFLICT (google_sub) DO UPDATE
            SET email = EXCLUDED.email, display_name = EXCLUDED.display_name
      RETURNING id
"""
GET_USER_SQL = "SELECT id, email, display_name, is_admin FROM app_user WHERE id = %s"
DELETE_EXPIRED_SQL = """
    DELETE FROM login_nonce WHERE created_at < now() - make_interval(secs => %s)
"""
PUT_NONCE_SQL = "INSERT INTO login_nonce (nonce, user_id) VALUES (%s, %s)"
# Reading and deleting in one statement means a code can never be used twice,
# even by two requests that arrive together.
TAKE_NONCE_SQL = """
    DELETE FROM login_nonce
     WHERE nonce = %s AND created_at >= now() - make_interval(secs => %s)
 RETURNING user_id
"""


def create_tables(conn: psycopg.Connection) -> None:
    """Create the sign-in tables where they are missing."""
    conn.execute(SCHEMA.read_text(encoding="utf-8"))


def put_user(conn: psycopg.Connection, google_sub: str, email: str, display_name: str) -> UUID:
    """Save a user who has just signed in, updating the row of a returning one.

    Args:
        conn: an open connection.
        google_sub: the id Google gives the account.
        email: the account's verified email address.
        display_name: the account's given name.

    Returns:
        The user's id.
    """
    return conn.execute(PUT_USER_SQL, (google_sub, email, display_name)).fetchone()["id"]


def get_user(conn: psycopg.Connection, user_id: str | UUID) -> dict | None:
    """Return a user's id, email, display_name and is_admin, or None if there is no such user."""
    return conn.execute(GET_USER_SQL, (user_id,)).fetchone()


def put_nonce(conn: psycopg.Connection, nonce: str, user_id: UUID) -> None:
    """Save a login code for a user, and clear away the codes that expired unused."""
    conn.execute(DELETE_EXPIRED_SQL, (NONCE_LIFETIME,))
    conn.execute(PUT_NONCE_SQL, (nonce, user_id))


def take_nonce(conn: psycopg.Connection, nonce: str) -> UUID | None:
    """Use up a login code.

    Returns:
        The id of the user it was made for, or None when the code is unknown,
        already used or expired.
    """
    row = conn.execute(TAKE_NONCE_SQL, (nonce, NONCE_LIFETIME)).fetchone()
    return row["user_id"] if row else None


def main() -> None:
    """Create the sign-in tables in the database named by DATABASE_URL."""
    with db.connect() as conn:
        create_tables(conn)
    print("The sign-in tables are in place.")


if __name__ == "__main__":
    main()
