"""Manus OAuth sign-in for the hosted dashboard.

The WebDev platform delivers a signed ``webdev_app_session`` JWT in Preview and
on published non-public sites. We validate that cookie locally (HS256 with the
platform secret, ``appId`` bound to this project) and also implement the full
authorization-code flow so sign-in works on any host.
"""

import base64
import json
import secrets
import time
from urllib.parse import urlencode

import httpx
import jwt

COOKIE_NAME = "webdev_app_session"
STATE_COOKIE = "__Host-oauth_state"
SESSION_SECONDS = 60 * 60 * 24 * 365
EXCHANGE_PATH = "/webdev.v1.WebDevAuthPublicService/ExchangeToken"
USER_INFO_PATH = "/webdev.v1.WebDevAuthPublicService/GetUserInfo"
USER_INFO_WITH_JWT_PATH = "/webdev.v1.WebDevAuthPublicService/GetUserInfoWithJwt"


def configured(settings) -> bool:
    return bool(
        settings.manus_jwt_secret.get_secret_value()
        and settings.manus_project_id
        and settings.manus_oauth_api_url
        and settings.manus_oauth_portal_url
    )


def public_origin(request) -> str:
    proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip()
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host.split(',')[0].strip()}"


def redirect_uri(request) -> str:
    return f"{public_origin(request)}/api/oauth/callback"


def verify_session(token: str, settings) -> dict | None:
    if not token:
        return None
    try:
        payload = jwt.decode(
            token,
            settings.manus_jwt_secret.get_secret_value(),
            algorithms=["HS256"],
            options={"require": ["exp", "iat"]},
        )
    except jwt.PyJWTError:
        return None
    open_id = payload.get("openId")
    if not isinstance(open_id, str) or not open_id:
        return None
    if payload.get("appId") != settings.manus_project_id:
        return None
    return {
        "open_id": open_id,
        "name": payload.get("name") or "Manus user",
        "via": "session",
    }


def identity(request, settings) -> dict | None:
    if not configured(settings):
        return None
    return verify_session(request.cookies.get(COOKIE_NAME, ""), settings)


def session_token(open_id: str, name: str, settings) -> str:
    issued = int(time.time())
    return jwt.encode(
        {
            "openId": open_id,
            "appId": settings.manus_project_id,
            "name": name,
            "iat": issued,
            "exp": issued + SESSION_SECONDS,
        },
        settings.manus_jwt_secret.get_secret_value(),
        algorithm="HS256",
    )


def login_url(request, settings) -> str:
    nonce = secrets.token_urlsafe(24)
    target = redirect_uri(request)
    state = base64.b64encode(
        json.dumps({"redirectUri": target, "nonce": nonce}).encode()
    ).decode()
    request.state.oauth_nonce = nonce
    query = urlencode(
        {
            "appId": settings.manus_project_id,
            "redirectUri": target,
            "state": state,
            "responseType": "code",
        }
    )
    return f"{settings.manus_oauth_portal_url.rstrip('/')}/app-auth?{query}"


def decode_state(state: str) -> dict:
    try:
        value = json.loads(base64.b64decode(state).decode())
        return value if isinstance(value, dict) else {}
    except Exception:
        return {}


def exchange_code(code: str, state: str, settings) -> dict:
    parsed = decode_state(state)
    with httpx.Client(base_url=settings.manus_oauth_api_url.rstrip("/"), timeout=30) as client:
        token = client.post(
            EXCHANGE_PATH,
            json={
                "clientId": settings.manus_project_id,
                "grantType": "authorization_code",
                "code": code,
                "redirectUri": parsed.get("redirectUri", ""),
            },
        )
        token.raise_for_status()
        access_token = token.json().get("accessToken")
        if not access_token:
            raise ValueError("OAuth token response did not include an access token.")
        info = client.post(USER_INFO_PATH, json={"accessToken": access_token})
        info.raise_for_status()
        user = info.json()
    if not user.get("openId"):
        raise ValueError("OAuth user info did not include an openId.")
    return user
