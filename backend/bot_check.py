"""Bot checks on the writes that add content (Project Design › Bot Prevention).

The site asks Cloudflare Turnstile, in its invisible mode, for a one-time
token just before it places a pebble, edits one, lights a candle or starts
reminders, and sends the token in the X-Turnstile-Token header. The routes
decorated with @bot_check_required ask Cloudflare's siteverify service
whether the token is genuine before doing anything else:

• a missing, malformed or refused token is answered 403, with the code
  `bot_check_failed`;
• when Cloudflare cannot be reached in time, the write is refused with 503
  and the code `bot_check_unavailable`, so a failure never lets a write
  through unchecked.

The site writes both out from its locale files (`errors.<code>`).

Each token works once and for five minutes, so the site asks for a new one
for every write. The routes check the sign-in first (tributes.py ›
sign_in_required wraps this decorator), so a request refused only because its
access token had expired leaves the Turnstile token unspent for the site's
retry. It also runs before the AI Comment Checker (message_check.py), which the
pebble routes call inside, so a bot cannot spend the site's Anthropic credit.

The check needs one setting, from the environment or `backend/.env`:

    TURNSTILE_SECRET_KEY   the secret key of the site's Turnstile widget

Without it the check is off: every write goes through as before, the start-up
log says so and `/health` shows `"bot_check": false`. Cloudflare's test
secret keys (https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
always pass or always fail, for local work and tests.
"""
import functools
import logging
import os

import requests
from flask import Flask, current_app, jsonify, request

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
SITEVERIFY_URL   = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
TOKEN_HEADER     = "X-Turnstile-Token"          # the header the site sends the token in
MAX_TOKEN_LENGTH = 2048                         # characters; Cloudflare's own limit
TIMEOUT_SECONDS  = 5                            # how long to wait for Cloudflare
SECRET_SETTING   = "TURNSTILE_SECRET_KEY"

CHECK_FAILED = "We could not confirm that this came from a person. Please try again."
CHECK_UNAVAILABLE = "The check against automated posting is not working just now. " \
                    "Please try again in a minute."

logger = logging.getLogger(__name__)


class BotCheckUnavailable(RuntimeError):
    """Cloudflare could not be asked, or gave an answer that cannot be read."""


# ═════════════════════════════════════════════════════════════════════════════
# CHECKING A TOKEN
# ═════════════════════════════════════════════════════════════════════════════
def token_passes(token: str, secret: str) -> bool:
    """Ask Cloudflare whether a Turnstile token is genuine and unused.

    The visitor's IP address is not sent: Cloudflare saw it when it issued
    the token, and the check does not need it.

    Args:
        token: the token the site sent.
        secret: the widget's secret key.

    Returns:
        True if Cloudflare accepts the token; False if it refuses it (forged,
        expired, already used, or issued for another site).

    Raises:
        BotCheckUnavailable: Cloudflare could not be reached in time, or its
            answer was not the JSON it promises.
    """
    try:
        response = requests.post(SITEVERIFY_URL, data={"secret": secret, "response": token},
                                 timeout=TIMEOUT_SECONDS)
        response.raise_for_status()
        answer = response.json()
    except (requests.RequestException, ValueError) as error:
        raise BotCheckUnavailable(type(error).__name__) from error
    if not isinstance(answer, dict):
        raise BotCheckUnavailable("unexpected answer")
    if answer.get("success") is True:
        return True
    # A wrong secret key is our fault, not the visitor's: log it loudly.
    codes = answer.get("error-codes") or []
    if any(code in ("missing-input-secret", "invalid-input-secret") for code in codes):
        logger.error("Turnstile refused the secret key: check %s", SECRET_SETTING)
    return False


def read_token() -> str | None:
    """Return the Turnstile token sent with the request, or None if there is no usable one."""
    token = request.headers.get(TOKEN_HEADER, "").strip()
    if not token or len(token) > MAX_TOKEN_LENGTH:
        return None
    return token


def bot_check_required(view):
    """Decorate a route so that it answers only requests carrying a genuine Turnstile token.

    Put it below the sign-in decorator, so the sign-in is checked first.
    While the check is off (no secret key) the route answers as if undecorated.
    """
    @functools.wraps(view)
    def wrapper(*args, **kwargs):
        """Check the request's Turnstile token, then answer as the route does."""
        secret = current_app.config.get("TURNSTILE_SECRET")
        if not secret:
            return view(*args, **kwargs)
        token = read_token()
        try:
            passed = token is not None and token_passes(token, secret)
        except BotCheckUnavailable as error:
            logger.warning("Turnstile could not be asked: %s", error)
            return jsonify({"error": CHECK_UNAVAILABLE, "code": "bot_check_unavailable"}), 503
        if not passed:
            return jsonify({"error": CHECK_FAILED, "code": "bot_check_failed"}), 403
        return view(*args, **kwargs)
    return wrapper


# ═════════════════════════════════════════════════════════════════════════════
# SETTING UP
# ═════════════════════════════════════════════════════════════════════════════
def init_bot_check(application: Flask) -> None:
    """Read the secret key and record whether the check is on (BOT_CHECK, for /health).

    Call it after db.load_environment(), so a key in backend/.env is seen.
    The log never shows the key itself.
    """
    secret = os.environ.get(SECRET_SETTING, "").strip()
    application.config["TURNSTILE_SECRET"] = secret or None
    application.config["BOT_CHECK"] = bool(secret)
    if not secret:
        logger.warning("The bot check is off: %s not set", SECRET_SETTING)
