"""Pebbles, candles and yahrzeit reminders: the API routes of the interaction layer.

    GET    /api/persons/<id>/tributes      public: the record's burning candles, its
                                           pebbles and the next yahrzeit; with an access
                                           token, also what that user has done there
    POST   /api/persons/<id>/pebbles       place a pebble: {"relation": …, "message": …}
    PATCH  /api/pebbles/<id>               edit one's own pebble, with the same body
    DELETE /api/pebbles/<id>               delete one's own pebble
    POST   /api/persons/<id>/candles       light a candle
    POST   /api/persons/<id>/subscription  start the yahrzeit reminder emails
    DELETE /api/persons/<id>/subscription  stop them
    GET    /api/unsubscribe/<token>        public: whose reminders an email's link stops
    POST   /api/unsubscribe/<token>        public: stop them

Every write but unsubscribing needs a signed-in user's access token (see
auth.py). The four that add or change content (placing and editing a pebble,
lighting a candle, starting reminders) also need a Cloudflare Turnstile token,
checked after the access token and before a message goes to the AI Comment
Checker (bot_check.py). The tribute rules are checked
on each post, from created_at, inside one transaction that first locks the
user's row (tributes_db.lock_user):

• one pebble per user per person every 30 days; a rejected pebble does not
  count, and a deleted one is gone, so its author can place another at once;
• one burning candle per user per person; a candle burns for 30 days from its
  creation and cannot be put out early.

A pebble's message passes the AI Comment Checker (message_check.py) when it
is placed and when it is edited, before any database lock is taken, as the
check can take seconds. A refused message is answered 422 (a new pebble is
then kept as rejected); when Claude gives no verdict the answer is 503 and
nothing is saved; and five refusals within a day block the user's messages
for a day (429), without asking Claude. Unsubscribing takes two steps (the
page reads the GET, the button sends the POST), because mail scanners open
the links in emails and would otherwise unsubscribe people.

While the tables are missing (`python backend/tributes_db.py` creates them)
every route answers 503, and while sign-in is off the writes do.

Every error answer carries a `code` beside its English `error` (e.g.
"pebble_limit", "message_refused"), which the site translates
(frontend/src/locales, `errors.<code>`).
"""
import functools
import logging
import secrets
from uuid import UUID

import psycopg
from flask import Blueprint, Flask, current_app, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required, verify_jwt_in_request

import auth_db
import db
import message_check
import tributes_db
import yahrzeit
from auth import masked_email, private_json
from bot_check import bot_check_required
from message_check import CheckerUnavailable, message_passes

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
MAX_MESSAGE_LENGTH = 500                        # characters in a pebble's message
MAX_TOKEN_LENGTH   = 100                        # characters; tokens are 43
# The relations a pebble's author can choose, as stored; the record pane
# (frontend/src/tributes.js › RELATIONS) holds their labels and must agree.
RELATIONS = ("child", "grandchild", "great_grandchild", "other_relative", "family_friend",
             "other")
MESSAGE_REFUSED = "This message cannot be posted. Please change it and try again."
MESSAGE_UNCHECKED = ("Messages can't be checked right now. Please try again in a few minutes, "
                     "or place your pebble without a message.")
MESSAGES_BLOCKED = "Too many messages were refused today. Please try again tomorrow."

logger = logging.getLogger(__name__)
blueprint = Blueprint("tributes", __name__)


class InvalidTribute(ValueError):
    """A pebble whose relation or message cannot be used; answered with status 400."""


class MessagesBlocked(Exception):
    """The user's messages are blocked after too many refusals; answered with status 429.

    Attributes:
        until: when the block ends.
    """

    def __init__(self, until):
        super().__init__(f"messages blocked until {until}")
        self.until = until


# ═════════════════════════════════════════════════════════════════════════════
# HELPERS
# ═════════════════════════════════════════════════════════════════════════════
def sign_in_required(view):
    """Decorate a route like @jwt_required(), but answer 503 while sign-in is off.

    The token checks are only set up when sign-in is on (auth.py), so they
    must not run without it.
    """
    protected = jwt_required()(view)

    @functools.wraps(view)
    def wrapper(*args, **kwargs):
        """Refuse the request while sign-in is off; otherwise check the token and answer."""
        if not current_app.config["SIGN_IN"]:
            return jsonify({"error": "Sign-in is not available.",
                            "code": "sign_in_unavailable"}), 503
        return protected(*args, **kwargs)
    return wrapper


def viewer_id() -> str | None:
    """Return the id of the user whose access token came with the request, or None.

    A request without a token is answered for everyone; an expired or invalid
    token is answered with a 401, so the site renews it and asks again.
    """
    if not current_app.config["SIGN_IN"]:
        return None
    verify_jwt_in_request(optional=True)
    return get_jwt_identity()


def iso(moment) -> str | None:
    """Return a date or time in ISO 8601 form, or None for None."""
    return moment.isoformat() if moment is not None else None


def not_found(what: str = "person"):
    """Answer 404 for a person, pebble or reminder that does not exist (or is not the user's).

    The code is "person_not_found", "pebble_not_found" or "reminder_not_found".
    """
    return jsonify({"error": f"No such {what}.", "code": f"{what}_not_found"}), 404


def account_gone():
    """Answer 401 for a token whose user no longer exists."""
    return jsonify({"error": "This account no longer exists.", "code": "account_gone"}), 401


def read_pebble() -> tributes_db.PebbleText:
    """Read a pebble's relation and message from the request's JSON body.

    Both are optional: a relation is one of RELATIONS, and a message is text
    of up to MAX_MESSAGE_LENGTH characters, stripped of surrounding spaces.

    Returns:
        The relation and the message, each None when not given.

    Raises:
        InvalidTribute: the body is not a JSON object, or a value cannot be used.
    """
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise InvalidTribute("The request must be a JSON object.")
    relation = body.get("relation") or None
    if relation is not None and relation not in RELATIONS:
        raise InvalidTribute(f"relation must be one of {', '.join(RELATIONS)}")
    message = body.get("message") or ""
    if not isinstance(message, str):
        raise InvalidTribute("message must be text")
    message = message.strip()
    if len(message) > MAX_MESSAGE_LENGTH:
        raise InvalidTribute(f"message must be at most {MAX_MESSAGE_LENGTH} characters")
    return tributes_db.PebbleText(relation, message or None)


def refuse_if_blocked(conn: psycopg.Connection, user_id: str) -> None:
    """Stop a request whose user may not write messages for now.

    Raises:
        MessagesBlocked: too many of the user's messages were refused lately
            (tributes_db.messages_blocked_until).
    """
    until = tributes_db.messages_blocked_until(conn, user_id)
    if until is not None:
        raise MessagesBlocked(until)


def pebble_limit(last: dict):
    """Answer 409 for a pebble placed within 30 days of the user's last one there.

    Args:
        last: the pebble that counts towards the limit (tributes_db.last_counted_pebble).

    Returns:
        The answer, with `next_pebble_at`, when the user may place another.
    """
    return jsonify({"error": "You placed a pebble here in the last 30 days.",
                    "code": "pebble_limit",
                    "next_pebble_at": iso(last["created_at"]
                                          + tributes_db.PEBBLE_INTERVAL)}), 409


def message_verdict(text: tributes_db.PebbleText) -> bool:
    """Ask the AI Comment Checker whether a pebble's message may be published.

    Call it with no database connection open: the check can take seconds.

    Returns:
        True when the pebble has no message or its message passes, False
        when the message is refused.

    Raises:
        CheckerUnavailable: Claude gave no verdict (message_check.py).
    """
    if text.message is None:
        return True
    return message_passes(text.message, text.relation)


def pebble_json(pebble: dict, author_name: str, mine: bool) -> dict:
    """Return what the record shows of a pebble.

    Args:
        pebble: a tribute row with id, relation, message, created_at and edited_at.
        author_name: its author's first name.
        mine: whether the user asking placed it, which lets them edit and delete it.
    """
    return {"id": str(pebble["id"]), "name": author_name, "relation": pebble["relation"],
            "message": pebble["message"], "created_at": iso(pebble["created_at"]),
            "edited_at": iso(pebble["edited_at"]), "mine": mine}


def person_json(person: dict) -> dict:
    """Return a person's id, four name columns and grave reference, for the unsubscribe page."""
    return {"person_id": str(person["id"]),
            "name_es": person["name_es"], "surname_es": person["surname_es"],
            "name_he": person["name_he"], "surname_he": person["surname_he"],
            "ref": db.grave_ref(person["section"], person["row_label"], person["stone_number"])}


def yahrzeit_json(row: dict | None) -> dict | None:
    """Return a yahrzeit row's civil date and Hebrew date, or None for None."""
    if row is None:
        return None
    return {"civil_date": iso(row["civil_date"]), "hebrew_year": row["hebrew_year"],
            "hebrew_month": row["hebrew_month"], "hebrew_day": row["hebrew_day"]}


def viewer_summary(conn: psycopg.Connection, viewer: str, person_id: UUID) -> dict | None:
    """Return what a signed-in user has done on a person's record, or None if they no longer exist.

    Returns:
        The user's first name and masked email; when their candle there goes
        out (None when none burns); when they can next place a pebble there
        (None when they can now); whether a moderator removed the pebble that
        stops them; and whether they get the yahrzeit reminders.
    """
    user = auth_db.get_user(conn, viewer)
    if user is None:
        return None
    candle = tributes_db.own_burning_candle(conn, viewer, person_id)
    pebble = tributes_db.last_counted_pebble(conn, viewer, person_id)
    return {"name": user["display_name"], "email": masked_email(user["email"]),
            "candle_burns_until": iso(candle + tributes_db.CANDLE_LIFETIME) if candle else None,
            "next_pebble_at": (iso(pebble["created_at"] + tributes_db.PEBBLE_INTERVAL)
                               if pebble else None),
            # A moderator removed it: it still counts, so the record says why.
            "pebble_removed": pebble is not None and pebble["status"] == "removed",
            "subscribed": tributes_db.is_subscribed(conn, viewer, person_id)}


# ═════════════════════════════════════════════════════════════════════════════
# ROUTES  —  reading
# ═════════════════════════════════════════════════════════════════════════════
@blueprint.before_request
def require_tables():
    """Answer 503 to every route here while the tables are missing."""
    if not current_app.config["TRIBUTES"]:
        return jsonify({"error": "Pebbles, candles and reminders are not available.",
                        "code": "tributes_unavailable"}), 503
    return None


@blueprint.errorhandler(InvalidTribute)
def bad_tribute(error: InvalidTribute):
    """Answer an InvalidTribute with status 400 and its message as JSON."""
    return jsonify({"error": str(error), "code": "invalid_pebble"}), 400


@blueprint.errorhandler(MessagesBlocked)
def messages_blocked(error: MessagesBlocked):
    """Answer a blocked user with status 429 and when the block ends."""
    return jsonify({"error": MESSAGES_BLOCKED, "code": "messages_blocked",
                    "blocked_until": iso(error.until)}), 429


@blueprint.errorhandler(CheckerUnavailable)
def message_unchecked(_error: CheckerUnavailable):
    """Answer a message Claude gave no verdict on with status 503; nothing was saved."""
    return jsonify({"error": MESSAGE_UNCHECKED, "code": "message_unchecked"}), 503


@blueprint.get("/api/persons/<uuid:person_id>/tributes")
def get_tributes(person_id: UUID):
    """GET /api/persons/<id>/tributes: what a person's record shows beside the photos.

    Returns:
        {"sign_in": whether visitors can sign in,
         "candles": {"count": candles burning, "names": the first names of
                     those who lit them, newest first, leaving out the user's own},
         "pebbles": [the pebbles shown, newest first (see pebble_json)],
         "yahrzeit": the next yahrzeit (see yahrzeit_json), or None when the
                     person has no known date of death,
         "me": for a signed-in user, see viewer_summary; otherwise None}
    """
    viewer = viewer_id()
    with db.connect() as conn:
        if tributes_db.get_person(conn, person_id) is None:
            return not_found()
        candles = tributes_db.burning_candles(conn, person_id)
        pebbles = tributes_db.approved_pebbles(conn, person_id)
        upcoming = tributes_db.next_yahrzeit(conn, person_id, yahrzeit.argentina_today())
        me = viewer_summary(conn, viewer, person_id) if viewer else None
    return private_json({
        "sign_in": current_app.config["SIGN_IN"],
        "candles": {"count": len(candles),
                    "names": [candle["display_name"] for candle in candles
                              if str(candle["user_id"]) != viewer]},
        "pebbles": [pebble_json(pebble, pebble["display_name"], str(pebble["user_id"]) == viewer)
                    for pebble in pebbles],
        "yahrzeit": yahrzeit_json(upcoming),
        "me": me,
    })


# ═════════════════════════════════════════════════════════════════════════════
# ROUTES  —  pebbles and candles
# ═════════════════════════════════════════════════════════════════════════════
@blueprint.post("/api/persons/<uuid:person_id>/pebbles")
@sign_in_required
@bot_check_required
def place_pebble(person_id: UUID):
    """POST /api/persons/<id>/pebbles: place a pebble on a person's record.

    The 30-day rule is read first, so that a pebble which could not be
    saved never waits for (or pays for) a message check. The message is then
    checked with no lock held, and the 30-day rule, read again under the
    user's lock, and the save follow in one short transaction.

    Returns:
        201 with the pebble (see pebble_json); 409 with `next_pebble_at` when
        the user placed one there in the last 30 days; 422 when the message is
        refused, the pebble then being kept as rejected; 429 while the user's
        messages are blocked; 503 when Claude gives no verdict.
    """
    text = read_pebble()
    with db.connect() as conn:
        if text.message is not None:
            refuse_if_blocked(conn, get_jwt_identity())
        last = tributes_db.last_counted_pebble(conn, get_jwt_identity(), person_id)
        if last is not None:
            return pebble_limit(last)
    passes = message_verdict(text)
    with db.connect() as conn:
        user = tributes_db.lock_user(conn, get_jwt_identity())
        if user is None:
            return account_gone()
        if tributes_db.get_person(conn, person_id) is None:
            return not_found()
        # Read again under the lock: another request may have placed one meanwhile.
        last = tributes_db.last_counted_pebble(conn, user["id"], person_id)
        if last is not None:
            return pebble_limit(last)
        if not passes:
            tributes_db.add_pebble(conn, person_id, user["id"], text, status="rejected")
            return jsonify({"error": MESSAGE_REFUSED, "code": "message_refused"}), 422
        pebble = tributes_db.add_pebble(conn, person_id, user["id"], text)
    return jsonify(pebble_json(pebble, user["display_name"], True)), 201


@blueprint.patch("/api/pebbles/<uuid:pebble_id>")
@sign_in_required
@bot_check_required
def change_pebble(pebble_id: UUID):
    """PATCH /api/pebbles/<id>: change the relation and message of one's own pebble.

    Its created_at stays, so an edit does not restart the 30 days.

    Returns:
        The pebble (see pebble_json); 404 when it is not the user's or no
        longer shown; 422 when the new message is refused, nothing changing;
        429 while the user's messages are blocked; 503 when Claude gives no
        verdict.
    """
    text = read_pebble()
    user_id = get_jwt_identity()
    with db.connect() as conn:
        user = auth_db.get_user(conn, user_id)
        if user is None or not tributes_db.own_pebble_exists(conn, pebble_id, user_id):
            return not_found("pebble")
        if text.message is not None:
            refuse_if_blocked(conn, user_id)
    if not message_verdict(text):
        return jsonify({"error": MESSAGE_REFUSED, "code": "message_refused"}), 422
    with db.connect() as conn:
        # Checked again: the pebble may have been deleted or removed meanwhile.
        if not tributes_db.own_pebble_exists(conn, pebble_id, user_id):
            return not_found("pebble")
        pebble = tributes_db.edit_pebble(conn, pebble_id, text)
    return jsonify(pebble_json(pebble, user["display_name"], True))


@blueprint.delete("/api/pebbles/<uuid:pebble_id>")
@sign_in_required
def remove_pebble(pebble_id: UUID):
    """DELETE /api/pebbles/<id>: delete one's own pebble; 204, or 404 when it is not the user's."""
    with db.connect() as conn:
        if not tributes_db.own_pebble_exists(conn, pebble_id, get_jwt_identity()):
            return not_found("pebble")
        tributes_db.delete_pebble(conn, pebble_id)
    return "", 204


@blueprint.post("/api/persons/<uuid:person_id>/candles")
@sign_in_required
@bot_check_required
def light_candle(person_id: UUID):
    """POST /api/persons/<id>/candles: light a candle on a person's record.

    Returns:
        201 with {"burns_until": …}; 409 with `burns_until` while the user's
        candle there is still burning.
    """
    with db.connect() as conn:
        user = tributes_db.lock_user(conn, get_jwt_identity())
        if user is None:
            return account_gone()
        if tributes_db.get_person(conn, person_id) is None:
            return not_found()
        lit_at = tributes_db.own_burning_candle(conn, user["id"], person_id)
        if lit_at is not None:
            return jsonify({"error": "Your candle here is still burning.",
                            "code": "candle_burning",
                            "burns_until": iso(lit_at + tributes_db.CANDLE_LIFETIME)}), 409
        candle = tributes_db.add_candle(conn, person_id, user["id"])
    return jsonify({"burns_until": iso(candle["created_at"] + tributes_db.CANDLE_LIFETIME)}), 201


# ═════════════════════════════════════════════════════════════════════════════
# ROUTES  —  yahrzeit reminders
# ═════════════════════════════════════════════════════════════════════════════
@blueprint.post("/api/persons/<uuid:person_id>/subscription")
@sign_in_required
@bot_check_required
def start_reminders(person_id: UUID):
    """POST /api/persons/<id>/subscription: email the user the day before each yahrzeit.

    Returns:
        {"subscribed": True, "email": the masked address the emails go to};
        409 when the person has no known yahrzeit.
    """
    with db.connect() as conn:
        user = tributes_db.lock_user(conn, get_jwt_identity())
        if user is None:
            return account_gone()
        if tributes_db.get_person(conn, person_id) is None:
            return not_found()
        if tributes_db.next_yahrzeit(conn, person_id, yahrzeit.argentina_today()) is None:
            return jsonify({"error": "No yahrzeit date is known for this person.",
                            "code": "no_yahrzeit"}), 409
        tributes_db.subscribe(conn, user["id"], person_id, secrets.token_urlsafe(32))
    return jsonify({"subscribed": True, "email": masked_email(user["email"])})


@blueprint.delete("/api/persons/<uuid:person_id>/subscription")
@sign_in_required
def stop_reminders(person_id: UUID):
    """DELETE /api/persons/<id>/subscription: stop the user's reminders; 204."""
    with db.connect() as conn:
        tributes_db.unsubscribe(conn, get_jwt_identity(), person_id)
    return "", 204


def find_subscription(conn: psycopg.Connection, token: str) -> tuple[dict, dict] | None:
    """Return the subscription with this unsubscribe token and its person, or None."""
    if len(token) > MAX_TOKEN_LENGTH:
        return None
    subscription = tributes_db.subscription_by_token(conn, token)
    if subscription is None:
        return None
    return subscription, tributes_db.get_person(conn, subscription["person_id"])


@blueprint.get("/api/unsubscribe/<token>")
def unsubscribe_details(token: str):
    """GET /api/unsubscribe/<token>: whose reminders an email's link stops.

    Returns:
        {"person": see person_json, "email": the masked address}, or 404 when
        the link is not valid or its reminders were already stopped.
    """
    with db.connect() as conn:
        found = find_subscription(conn, token)
    if found is None:
        return not_found("reminder")
    subscription, person = found
    return private_json({"person": person_json(person),
                         "email": masked_email(subscription["email"])})


@blueprint.post("/api/unsubscribe/<token>")
def unsubscribe(token: str):
    """POST /api/unsubscribe/<token>: stop the reminders an email's link names.

    Returns:
        {"unsubscribed": True, "person": see person_json}, or 404 as for the GET.
    """
    with db.connect() as conn:
        found = find_subscription(conn, token)
        if found is None:
            return not_found("reminder")
        tributes_db.unsubscribe_by_token(conn, token)
    return private_json({"unsubscribed": True, "person": person_json(found[1])})


# ═════════════════════════════════════════════════════════════════════════════
# SETTING UP
# ═════════════════════════════════════════════════════════════════════════════
def init_tributes(application: Flask) -> None:
    """Add the routes to the application, answering 503 while the tables are missing.

    Also records in MESSAGE_CHECK whether the AI Comment Checker has its key.
    Call it after auth.init_auth, which sets SIGN_IN.
    """
    try:
        with db.connect() as conn:
            ready = tributes_db.tables_ready(conn)
    except (psycopg.Error, RuntimeError) as error:
        logger.warning("The tribute tables could not be checked: %s", type(error).__name__)
        ready = False
    if not ready:
        logger.warning("Pebbles, candles and reminders are off: "
                       "run python backend/tributes_db.py to create their tables")
    application.config["TRIBUTES"] = ready
    application.config["MESSAGE_CHECK"] = message_check.is_configured()
    if ready and not application.config["MESSAGE_CHECK"]:
        logger.warning("Pebble messages are refused (503) until %s is set; "
                       "pebbles without a message still work", message_check.KEY_SETTING)
    application.register_blueprint(blueprint)
