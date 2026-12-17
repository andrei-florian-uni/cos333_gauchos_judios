"""Google sign-in, after Bob Dondero's PennyReactViteGoogle example.

How a visitor signs in:

1. The site sends the browser to `/login`, which redirects it to Google.
2. The visitor signs in, and Google redirects the browser to `/login/callback`
   with a single-use authorization code.
3. The callback exchanges that code for the visitor's details, saves them, and
   redirects the browser to the page it came from with a nonce: a single-use
   code of our own.
4. The site exchanges the nonce at `/api/gettokens` for two JWTs: an access
   token, sent with each request that needs a signed-in user, and a refresh
   token, which obtains new access tokens at `/api/refreshaccesstoken`.

A route that needs a signed-in user is decorated with `@jwt_required()` and
reads the user's id with `get_jwt_identity()`.

Settings come from the environment or `backend/.env`:

    GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   from the Google Cloud console
    APP_SECRET_KEY   signs the tokens and the session cookie; at least 32 characters
    FRONTEND_URL     the site's address, e.g. http://localhost:5173

While any of them is missing sign-in is off, and the rest of the API works.
"""
import datetime
import json
import logging
import os
import secrets
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import oauthlib.oauth2
import requests
from flask import (Blueprint, Flask, current_app, jsonify, make_response, redirect, request,
                   session)
from flask_jwt_extended import (JWTManager, create_access_token, create_refresh_token,
                                get_jwt_identity, jwt_required)
from werkzeug.middleware.proxy_fix import ProxyFix

import auth_db
import db

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
GOOGLE_DISCOVERY_URL = "https://accounts.google.com/.well-known/openid-configuration"
GOOGLE_TIMEOUT       = 5                        # seconds to wait for each answer from Google
SETTING_NAMES        = ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "APP_SECRET_KEY",
                        "FRONTEND_URL")
MIN_SECRET_LENGTH    = 32                       # characters, as signing with HS256 needs
ACCESS_LIFETIME      = datetime.timedelta(hours=1)
REFRESH_LIFETIME     = datetime.timedelta(days=1)
DEFAULT_PAGE         = "/explore"               # where a visitor returns when no page is known
MAX_PAGE_LENGTH      = 1000                     # characters: it must fit in the session cookie
RETURN_PARAMETERS    = ("nonce", "signin_error")   # what the callback adds to the page's address
SITE_LANGUAGES       = ("es",)                  # the site's ?lang= values besides English

logger = logging.getLogger(__name__)
blueprint = Blueprint("auth", __name__)


class SignInError(Exception):
    """A sign-in that cannot be completed. Its text is the reason shown to the site."""


# ═════════════════════════════════════════════════════════════════════════════
# RETURNING TO THE SITE
# ═════════════════════════════════════════════════════════════════════════════
def safe_page(page: str | None) -> str:
    """Return `page` if it is the path of a page on our site, else DEFAULT_PAGE.

    The callback appends it to FRONTEND_URL, so anything but a path could name
    another website ("@evil.com", ".evil.com") and send the nonce there.
    """
    if not page or len(page) > MAX_PAGE_LENGTH:
        return DEFAULT_PAGE
    # Browsers read "//" and "/\\" at the start as the name of another site.
    is_path = page.startswith("/") and not page.startswith("//")
    if not is_path or "\\" in page or not page.isprintable():
        return DEFAULT_PAGE
    return page


def site_address(page: str, **parameters: str) -> str:
    """Return the address of a page of the site, with parameters added to its query.

    Args:
        page: a path from safe_page, with or without a query of its own, which
            is kept apart from any earlier RETURN_PARAMETERS.
        parameters: the query parameters to add.
    """
    parts = urlsplit(page)
    query = [(name, value) for name, value in parse_qsl(parts.query, keep_blank_values=True)
             if name not in RETURN_PARAMETERS]
    query.extend(parameters.items())
    path = urlunsplit(("", "", parts.path, urlencode(query), ""))
    return current_app.config["FRONTEND_URL"] + path


# ═════════════════════════════════════════════════════════════════════════════
# TALKING TO GOOGLE
# ═════════════════════════════════════════════════════════════════════════════
def google_json(method: str, url: str, **options) -> dict:
    """Send a request to Google and return its JSON answer.

    Raises:
        requests.RequestException: Google cannot be reached, answers with an
            error status or does not answer with JSON.
    """
    response = requests.request(method, url, timeout=GOOGLE_TIMEOUT, **options)
    response.raise_for_status()
    return response.json()


def fetch_userinfo(code: str) -> dict:
    """Exchange an authorization code for the details of the visitor who signed in.

    Args:
        code: the code Google passed to the callback.

    Returns:
        Google's description of the account: sub, email, email_verified,
        given_name and others.

    Raises:
        requests.RequestException, oauthlib.oauth2.OAuth2Error, KeyError:
            Google refused the code or gave an unusable answer.
    """
    provider = google_json("GET", GOOGLE_DISCOVERY_URL)
    client = oauthlib.oauth2.WebApplicationClient(current_app.config["GOOGLE_CLIENT_ID"])
    url, headers, body = client.prepare_token_request(
        provider["token_endpoint"], redirect_url=request.base_url, code=code)
    tokens = google_json("POST", url, headers=headers, data=body,
                         auth=(current_app.config["GOOGLE_CLIENT_ID"],
                               current_app.config["GOOGLE_CLIENT_SECRET"]))
    client.parse_request_body_response(json.dumps(tokens))
    url, headers, body = client.add_token(provider["userinfo_endpoint"])
    return google_json("GET", url, headers=headers, data=body)


def sign_in_user(code: str) -> str:
    """Complete a sign-in: save the visitor and make the nonce for their tokens.

    Args:
        code: the authorization code Google passed to the callback.

    Returns:
        The nonce.

    Raises:
        SignInError: Google could not confirm the visitor, or their email
            address is not verified.
    """
    try:
        userinfo = fetch_userinfo(code)
        google_sub, email = userinfo["sub"], userinfo["email"]
    except (requests.RequestException, oauthlib.oauth2.OAuth2Error, KeyError) as error:
        # Only the kind of error is logged: its text could hold the code or a token.
        logger.warning("Google sign-in failed: %s", type(error).__name__)
        raise SignInError("failed") from error
    if userinfo.get("email_verified") is not True:
        raise SignInError("unverified")
    name = userinfo.get("given_name") or userinfo.get("name") or ""
    nonce = secrets.token_urlsafe(32)
    with db.connect() as conn:
        user_id = auth_db.put_user(conn, google_sub, email, name)
        auth_db.put_nonce(conn, nonce, user_id)
    return nonce


# ═════════════════════════════════════════════════════════════════════════════
# ROUTES  —  the browser visits these
# ═════════════════════════════════════════════════════════════════════════════
@blueprint.before_request
def require_settings():
    """Answer 503 to every route here while sign-in is off."""
    if not current_app.config["SIGN_IN"]:
        return jsonify({"error": "Sign-in is not available.", "code": "sign_in_unavailable"}), 503
    return None


@blueprint.get("/login")
def login():
    """GET /login?originalurl=/explore: redirect the browser to Google's sign-in page.

    `originalurl` is the path to return to. It is kept in the session cookie
    with a random state, which Google passes back to the callback, so that the
    callback accepts only a sign-in that this browser started. Google is
    asked to show its account chooser every time (`prompt=select_account`),
    so a visitor whose browser is signed in to Google can still pick another
    account, and someone who has just signed out is not signed straight back
    in with the same one.
    """
    try:
        provider = google_json("GET", GOOGLE_DISCOVERY_URL)
        endpoint = provider["authorization_endpoint"]
    except (requests.RequestException, KeyError) as error:
        logger.warning("Google could not be reached: %s", type(error).__name__)
        page = safe_page(request.args.get("originalurl"))
        return redirect(site_address(page, signin_error="failed"))
    session["state"] = secrets.token_urlsafe(32)
    session["page"] = safe_page(request.args.get("originalurl"))
    client = oauthlib.oauth2.WebApplicationClient(current_app.config["GOOGLE_CLIENT_ID"])
    return redirect(client.prepare_request_uri(
        endpoint, redirect_uri=request.base_url + "/callback",
        scope=["openid", "email", "profile"], state=session["state"],
        prompt="select_account"))


@blueprint.get("/login/callback")
def callback():
    """GET /login/callback: finish a sign-in and return the browser to the site.

    The page it returns to gets `nonce` in its query or, when the sign-in did
    not succeed, `signin_error`: cancelled, unverified or failed.
    """
    expected = session.pop("state", None)
    page = safe_page(session.pop("page", None))
    state = request.args.get("state", "")
    # Compared as bytes: compare_digest refuses text that is not ASCII.
    if expected is None or not secrets.compare_digest(expected.encode(), state.encode()):
        return redirect(site_address(DEFAULT_PAGE, signin_error="failed"))
    if request.args.get("error") == "access_denied":
        return redirect(site_address(page, signin_error="cancelled"))
    code = request.args.get("code")
    if not code:
        return redirect(site_address(page, signin_error="failed"))
    try:
        nonce = sign_in_user(code)
    except SignInError as error:
        return redirect(site_address(page, signin_error=str(error)))
    return redirect(site_address(page, nonce=nonce))


@blueprint.get("/logoutapp")
def logoutapp():
    """GET /logoutapp[?lang=es]: redirect to the site's page that discards the tokens.

    JWTs cannot be invalidated, so signing out means that the browser drops them.
    The page opens in the language the visitor was reading (one of
    SITE_LANGUAGES, else English).
    """
    session.clear()
    language = request.args.get("lang", "")
    if language in SITE_LANGUAGES:
        return redirect(site_address("/logout", lang=language))
    return redirect(site_address("/logout"))


# ═════════════════════════════════════════════════════════════════════════════
# API ROUTES  —  the site's code calls these
# ═════════════════════════════════════════════════════════════════════════════
def masked_email(email: str) -> str:
    """Return an email address with only its first letter and domain shown: e***@gmail.com."""
    name, _, domain = email.partition("@")
    return f"{name[:1]}***@{domain}"


def user_summary(user: dict) -> dict:
    """Return what the site shows of a user: first name, masked email and admin flag."""
    return {"name": user["display_name"], "email": masked_email(user["email"]),
            "is_admin": user["is_admin"]}


def private_json(data: dict):
    """Answer with JSON that no browser or proxy may store."""
    response = make_response(jsonify(data))
    response.headers["Cache-Control"] = "no-store"
    return response


def current_user() -> dict | None:
    """Return the app_user row of the token's user, or None if it no longer exists."""
    with db.connect() as conn:
        return auth_db.get_user(conn, get_jwt_identity())


def unauthorized(message: str, code: str):
    """Answer 401: the visitor has to sign in (again).

    Args:
        message: the reason, in English.
        code: the reason as a code the site translates, e.g. "account_gone".
    """
    return jsonify({"error": message, "code": code}), 401


@blueprint.get("/api/gettokens")
def get_tokens():
    """GET /api/gettokens?nonce=…: exchange a nonce for tokens.

    Returns:
        {"user": {...}, "access_token": ..., "refresh_token": ...} (see
        user_summary), or status 400 when the nonce is missing, unknown, used
        or expired.
    """
    with db.connect() as conn:
        user_id = auth_db.take_nonce(conn, request.args.get("nonce", ""))
        user = auth_db.get_user(conn, user_id) if user_id else None
    if user is None:
        return jsonify({"error": "The sign-in code is not valid.", "code": "invalid_code"}), 400
    identity = str(user["id"])
    return private_json({"user": user_summary(user),
                         "access_token": create_access_token(identity=identity),
                         "refresh_token": create_refresh_token(identity=identity)})


@blueprint.post("/api/refreshaccesstoken")
@jwt_required(refresh=True)
def refresh_access_token():
    """POST /api/refreshaccesstoken: a new access token, for a refresh token."""
    user = current_user()
    if user is None:
        return unauthorized("This account no longer exists.", "account_gone")
    return private_json({"access_token": create_access_token(identity=str(user["id"]))})


@blueprint.get("/api/getuserinfo")
@jwt_required()
def get_userinfo():
    """GET /api/getuserinfo: the signed-in user (see user_summary)."""
    user = current_user()
    if user is None:
        return unauthorized("This account no longer exists.", "account_gone")
    return private_json(user_summary(user))


# ═════════════════════════════════════════════════════════════════════════════
# SETTING UP
# ═════════════════════════════════════════════════════════════════════════════
def read_settings() -> dict[str, str] | None:
    """Return the sign-in settings from the environment, or None if they cannot be used.

    The log names the settings at fault, never their values.
    """
    settings = {name: os.environ.get(name, "").strip() for name in SETTING_NAMES}
    missing = [name for name, value in settings.items() if not value]
    if missing:
        logger.warning("Sign-in is off: %s not set", ", ".join(missing))
        return None
    if len(settings["APP_SECRET_KEY"]) < MIN_SECRET_LENGTH:
        logger.error("Sign-in is off: APP_SECRET_KEY is under %d characters", MIN_SECRET_LENGTH)
        return None
    settings["FRONTEND_URL"] = settings["FRONTEND_URL"].rstrip("/")
    parts = urlsplit(settings["FRONTEND_URL"])
    if parts.scheme not in ("http", "https") or not parts.netloc or parts.path:
        logger.error("Sign-in is off: FRONTEND_URL is not an address like https://example.com")
        return None
    return settings


def set_up_tokens(application: Flask) -> None:
    """Set up the JWTs, with every token problem answered as a JSON 401."""
    application.config["JWT_SECRET_KEY"] = application.secret_key
    application.config["JWT_ACCESS_TOKEN_EXPIRES"] = ACCESS_LIFETIME
    application.config["JWT_REFRESH_TOKEN_EXPIRES"] = REFRESH_LIFETIME
    manager = JWTManager(application)
    manager.unauthorized_loader(
        lambda _reason: unauthorized("Sign in to continue.", "sign_in_needed"))
    manager.invalid_token_loader(
        lambda _reason: unauthorized("The token is not valid.", "invalid_token"))
    manager.expired_token_loader(
        lambda _header, _payload: unauthorized("The token has expired.", "token_expired"))


def init_auth(application: Flask) -> None:
    """Add sign-in to the application, turned off while its settings are missing."""
    settings = read_settings()
    application.config["SIGN_IN"] = settings is not None
    application.register_blueprint(blueprint)
    if settings is None:
        return
    application.secret_key = settings["APP_SECRET_KEY"]
    application.config.update({name: settings[name] for name in
                               ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "FRONTEND_URL")})
    application.config.update(
        SESSION_COOKIE_SAMESITE="Lax",          # sent when Google redirects back, not cross-site
        SESSION_COOKIE_SECURE=settings["FRONTEND_URL"].startswith("https://"))
    set_up_tokens(application)
    # Render ends HTTPS before Flask and says so in X-Forwarded-Proto; without
    # this, the callback address sent to Google would begin with http://.
    application.wsgi_app = ProxyFix(application.wsgi_app, x_for=0, x_proto=1, x_host=0)
