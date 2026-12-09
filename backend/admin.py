"""Admin routes for editing or adding gravestone person records (A3, A4) and
removing pebbles (A5).

    PUT    /admin/persons/<id>          save a person's edited fields
    POST   /admin/graves/<ref>/persons  add a person to a grave (e.g. photo-only)
    DELETE /admin/pebbles/<id>          take a pebble off its record

Every route here requires a signed-in user whose `app_user.is_admin` flag is
true. Saving a person updates PostgreSQL, recomputes derived date ranges and
yahrzeit dates, encodes any new name spellings into `name_vectors` with E1, and
refreshes the worker's in-memory search index and map cache. Removing a pebble
keeps its row with the status "removed" (tributes_db.remove_pebble), so it is
hidden from everyone but still counts towards its author's 30-day limit.

Every error answer carries a `code` beside its English `error`, which the
site translates (frontend/src/locales, `errors.<code>`). A form with fields
to fix also gives, for each field, its message in `fields` and its problem
as a code with any bounds in `field_codes`, e.g.
{"birth_day": {"code": "whole_number", "low": 1, "high": 31}}.
"""
from datetime import date
from functools import wraps
from uuid import UUID

import psycopg
from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import jwt_required

import auth
import date_ranges
import db
import search
import tributes_db
import yahrzeit

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
TEXT_FIELDS = (
    "name_es", "surname_es", "name_he", "surname_he",
    "maiden_name_es", "maiden_name_he",
    "father_name_es", "father_name_he",
    "husband_name_es", "husband_name_he",
    "epitaph",
)

# Integer fields and their (min, max) bounds, matching backend/schema.sql.
INT_BOUNDS = {
    "birth_day": (1, 31),
    "birth_month": (1, 12),
    "birth_year": (1800, 2100),
    "death_day": (1, 31),
    "death_month": (1, 12),
    "death_year": (1850, 2100),
    "death_day_he": (1, 30),
    "death_month_he": (1, 13),
    "death_year_he": (5600, 5799),
    "age_of_death": (0, 130),
}

UPDATE_COLUMNS = TEXT_FIELDS + tuple(INT_BOUNDS) + date_ranges.UPPER_COLUMNS
INSERT_COLUMNS = ("grave_id",) + UPDATE_COLUMNS

# The problems a field can have, as codes, with their English messages; the
# site has its own words for each code (admin.fieldErrors.<code>).
FIELD_MESSAGES = {
    "not_text": "Must be text.",
    "whole_number": "Enter a whole number between {low} and {high}.",
    "out_of_range": "Enter a value between {low} and {high}.",
    "no_such_date": "That date does not exist on the calendar.",
    "no_such_hebrew_date": "That Hebrew date does not exist in the given year.",
    "name_required": "Enter at least one name or surname.",
}

blueprint = Blueprint("admin", __name__, url_prefix="/admin")


# ═════════════════════════════════════════════════════════════════════════════
# ACCESS CONTROL
# ═════════════════════════════════════════════════════════════════════════════
@blueprint.before_request
def require_sign_in():
    """Answer 503 when sign-in is off, before @jwt_required touches JWTManager."""
    if not current_app.config.get("SIGN_IN"):
        return jsonify({"error": "Sign-in is not available.", "code": "sign_in_unavailable"}), 503
    return None


def admin_required(view):
    """Require a valid JWT belonging to an admin user; answer 401 or 403 otherwise."""
    @wraps(view)
    @jwt_required()
    def wrapped(*args, **kwargs):
        """Verify the authenticated user still exists and has admin privileges."""
        user = auth.current_user()
        if user is None:
            return auth.unauthorized("This account no longer exists.", "account_gone")
        if not user["is_admin"]:
            return jsonify({"error": "Admin privileges are required.",
                            "code": "admin_required"}), 403
        return view(*args, **kwargs)
    return wrapped


# ═════════════════════════════════════════════════════════════════════════════
# VALIDATION & HELPERS
# ═════════════════════════════════════════════════════════════════════════════
def parse_optional_int(value, low: int, high: int) -> tuple[int | None, dict | None]:
    """Parse an optional whole number within [low, high].

    Returns:
        (parsed_value, problem), where problem is None or a dict such as
        {"code": "whole_number", "low": 1, "high": 31} (see FIELD_MESSAGES).
        Empty strings and None parse as (None, None).
    """
    if value is None or value == "":
        return None, None
    if isinstance(value, bool):
        return None, {"code": "whole_number", "low": low, "high": high}
    try:
        number = int(str(value).strip())
    except ValueError:
        return None, {"code": "whole_number", "low": low, "high": high}
    if not low <= number <= high:
        return None, {"code": "out_of_range", "low": low, "high": high}
    return number, None


def field_message(problem: dict) -> str:
    """Return the English message for a field's problem, e.g. "Must be text."."""
    return FIELD_MESSAGES[problem["code"]].format(**problem)


def validate_calendar_dates(cleaned: dict, errors: dict[str, dict]) -> None:
    """Check that any entered civil or Hebrew dates actually exist on the calendar.

    Args:
        cleaned: the parsed fields.
        errors: the problems found so far, by field; any new one is added.
    """
    for kind in ("birth", "death"):
        day = cleaned.get(f"{kind}_day")
        month = cleaned.get(f"{kind}_month")
        year = cleaned.get(f"{kind}_year")
        if day is not None and month is not None:
            try:
                # Use leap year 2000 when year is blank so 29 Feb is still permitted.
                date(year or 2000, month, day)
            except ValueError:
                errors[f"{kind}_day"] = {"code": "no_such_date"}

    he_day = cleaned.get("death_day_he")
    he_month = cleaned.get("death_month_he")
    he_year = cleaned.get("death_year_he")
    if he_year is not None and (he_day is not None or he_month is not None):
        if date_ranges.hebrew_range(he_day, he_month, he_year) is None:
            errors["death_day_he"] = {"code": "no_such_hebrew_date"}


def validate_person_payload(data: dict) -> tuple[dict, dict[str, dict]]:
    """Validate and clean the editable fields of a person record.

    Args:
        data: the JSON object sent by the admin form.

    Returns:
        A tuple of (cleaned_fields, field_problems): each problem a dict with
        a "code" of FIELD_MESSAGES and any bounds, by field.
    """
    cleaned = {}
    errors = {}

    for field in TEXT_FIELDS:
        raw = data.get(field)
        if raw is None:
            cleaned[field] = None
        elif not isinstance(raw, str):
            errors[field] = {"code": "not_text"}
        else:
            cleaned[field] = raw.strip() or None

    for field, (low, high) in INT_BOUNDS.items():
        number, err = parse_optional_int(data.get(field), low, high)
        if err:
            errors[field] = err
        else:
            cleaned[field] = number

    if not errors:
        validate_calendar_dates(cleaned, errors)

    return cleaned, errors


def safe_derive_ranges(cleaned: dict) -> dict:
    """Derive civil ranges and drop any whose years fall outside schema.sql bounds."""
    derived = date_ranges.derive_ranges(cleaned)
    for kind in ("birth", "death"):
        year_col = f"{kind}_year"
        upper_col = f"{kind}_year_upper"
        if year_col not in derived:
            continue
        low, high = INT_BOUNDS[year_col]
        if not (low <= derived[year_col] <= high and low <= derived[upper_col] <= high):
            for part in date_ranges.PARTS:
                derived.pop(f"{kind}_{part}", None)
                derived.pop(f"{kind}_{part}_upper", None)
    return derived


def prepare_person_columns(payload, require_name: bool = False):
    """Validate a JSON payload and compute the full column map for saving.

    Args:
        payload: parsed JSON request body.
        require_name: when True, require at least one Latin or Hebrew name field.

    Returns:
        (columns, None) on success, or (None, (response, status)) on error.
    """
    if not isinstance(payload, dict):
        return None, (jsonify({"error": "Request body must be a JSON object.",
                               "code": "invalid_body"}), 400)

    cleaned, errors = validate_person_payload(payload)
    if require_name and not any(cleaned.get(col) for col in search.NAME_COLUMNS):
        errors["name_es"] = {"code": "name_required"}
    if errors:
        return None, (jsonify({"error": "Some fields need fixing.", "code": "invalid_fields",
                               "fields": {field: field_message(problem)
                                          for field, problem in errors.items()},
                               "field_codes": errors}), 400)

    # Clear derived upper columns first, then recompute from the carved values.
    derived = safe_derive_ranges(cleaned)
    columns = {**cleaned, **{col: None for col in date_ranges.UPPER_COLUMNS}, **derived}
    return columns, None


def find_grave_id(conn: psycopg.Connection, ref: str) -> UUID | None:
    """Resolve a grave reference like 'W-12-4' to its grave UUID, or None."""
    parts = ref.split("-")
    if len(parts) != 3:
        return None
    letter, row_label, stone_text = parts
    sections = {code: section for section, code in db.SECTION_LETTERS.items()}
    if letter not in sections or not (stone_text.isascii() and stone_text.isdigit()):
        return None
    grave = conn.execute(
        db.GRAVE_SQL,
        (sections[letter], row_label, int(stone_text)),
    ).fetchone()
    return grave["id"] if grave is not None else None


def encode_new_spellings(conn: psycopg.Connection, person: dict) -> None:
    """Encode any new name spellings from `person` with E1 and save them to `name_vectors`."""
    displays = set()
    for column in search.NAME_COLUMNS:
        for word in search.name_words(person.get(column) or ""):
            displays.add(word["display"])
    if not displays:
        return

    existing = {
        row["spelling"]
        for row in conn.execute(
            "SELECT spelling FROM name_vectors WHERE spelling = ANY(%s)",
            (list(displays),),
        )
    }
    missing = sorted(displays - existing)
    if not missing:
        return

    vectors = current_app.config["SEARCH_INDEX"].encoder.encode(missing)
    for spelling, vector in zip(missing, vectors):
        literal = "[" + ",".join(f"{float(val):.8f}" for val in vector) + "]"
        conn.execute(
            "INSERT INTO name_vectors (spelling, embedding) VALUES (%s, %s::vector) "
            "ON CONFLICT (spelling) DO NOTHING",
            (spelling, literal),
        )


def sync_after_person_write(conn: psycopg.Connection, person: dict) -> None:
    """Update name vectors and yahrzeit dates after inserting or editing a person."""
    encode_new_spellings(conn, person)
    if current_app.config.get("TRIBUTES"):  # the yahrzeit table exists (tributes.py)
        yahrzeit.refresh(conn)


def refresh_archive_cache() -> None:
    """Reload the worker's in-memory search index and map cache when configured."""
    reload_archive = current_app.config.get("RELOAD_ARCHIVE")
    if reload_archive is not None:
        reload_archive()


# ═════════════════════════════════════════════════════════════════════════════
# ROUTES
# ═════════════════════════════════════════════════════════════════════════════
@blueprint.put("/persons/<person_id>")
@admin_required
def update_person_route(person_id: str):
    """PUT /admin/persons/<person_id>: update a person's fields and refresh the cache."""
    try:
        UUID(person_id)
    except ValueError:
        return jsonify({"error": "Person not found.", "code": "person_not_found"}), 404

    columns, error_response = prepare_person_columns(request.get_json(silent=True))
    if error_response is not None:
        return error_response

    assignments = ", ".join(f"{col} = %s" for col in UPDATE_COLUMNS)
    values = [columns[col] for col in UPDATE_COLUMNS] + [person_id]

    try:
        with db.connect() as conn:
            updated = conn.execute(
                f"UPDATE person SET {assignments} WHERE id = %s RETURNING *",
                values,
            ).fetchone()
            if updated is None:
                return jsonify({"error": "Person not found.", "code": "person_not_found"}), 404
            sync_after_person_write(conn, updated)
    except psycopg.errors.CheckViolation:
        return jsonify({"error": "One or more date values are outside the allowed range.",
                        "code": "date_out_of_range"}), 400

    refresh_archive_cache()
    return jsonify({"person": dict(updated)})


@blueprint.post("/graves/<ref>/persons")
@admin_required
def create_person_route(ref: str):
    """POST /admin/graves/<ref>/persons: add a new person to a grave and refresh the cache."""
    columns, error_response = prepare_person_columns(
        request.get_json(silent=True), require_name=True,
    )
    if error_response is not None:
        return error_response

    col_names = ", ".join(INSERT_COLUMNS)
    placeholders = ", ".join(["%s"] * len(INSERT_COLUMNS))

    try:
        with db.connect() as conn:
            grave_id = find_grave_id(conn, ref)
            if grave_id is None:
                return jsonify({"error": "Grave not found.", "code": "grave_not_found"}), 404
            values = [grave_id] + [columns[col] for col in UPDATE_COLUMNS]
            created = conn.execute(
                f"INSERT INTO person ({col_names}) VALUES ({placeholders}) RETURNING *",
                values,
            ).fetchone()
            sync_after_person_write(conn, created)
    except psycopg.errors.CheckViolation:
        return jsonify({"error": "One or more date values are outside the allowed range.",
                        "code": "date_out_of_range"}), 400

    refresh_archive_cache()
    return jsonify({"person": dict(created)}), 201


@blueprint.delete("/pebbles/<uuid:pebble_id>")
@admin_required
def remove_pebble_route(pebble_id: UUID):
    """DELETE /admin/pebbles/<id>: take a pebble, with its message, off its record (A5).

    The pebble is kept with the status "removed" rather than deleted, so its
    author cannot place another at once to get round the 30-day rule.

    Returns:
        204 once removed; 404 when no pebble with that id is shown on a
        record; 503 while the tribute tables are missing.
    """
    if not current_app.config.get("TRIBUTES"):
        return jsonify({"error": "Pebbles, candles and reminders are not available.",
                        "code": "tributes_unavailable"}), 503
    with db.connect() as conn:
        removed = tributes_db.remove_pebble(conn, pebble_id)
    if not removed:
        return jsonify({"error": "No such pebble.", "code": "pebble_not_found"}), 404
    return "", 204
