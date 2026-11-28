import time

import jwt
from fastapi.testclient import TestClient
from pydantic import SecretStr

from backend.main import create_app

SECRET = "test-secret"
PROJECT = "test-project"


def hosted(mission):
    settings = mission.settings.model_copy(
        update={
            "manus_jwt_secret": SecretStr(SECRET),
            "manus_project_id": PROJECT,
            "manus_oauth_api_url": "https://oauth.example",
            "manus_oauth_portal_url": "https://portal.example",
        }
    )
    return settings, create_app(settings, mission.store, mission.flags, mission.agent)


def token(app_id=PROJECT, open_id="user-1"):
    issued = int(time.time())
    return jwt.encode(
        {
            "openId": open_id,
            "appId": app_id,
            "name": "Demo User",
            "iat": issued,
            "exp": issued + 3600,
        },
        SECRET,
        algorithm="HS256",
    )


def test_hosted_app_requires_a_valid_session(mission):
    _, app = hosted(mission)
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get("/healthz").json() == {"ok": True}
        response = client.get("/api/state")
        assert response.status_code == 401
        assert response.json()["code"] == "auth_required"

        client.cookies.set("webdev_app_session", token(app_id="other-project"))
        assert client.get("/api/state").status_code == 401

        client.cookies.set("webdev_app_session", token())
        assert client.get("/api/state").status_code == 200
        assert client.get("/api/auth/me").json()["user"]["open_id"] == "user-1"


def test_login_redirects_to_manus_portal_with_single_use_state(mission):
    _, app = hosted(mission)
    with TestClient(app, base_url="https://mission.example") as client:
        response = client.get("/api/auth/login", follow_redirects=False)
        assert response.status_code == 302
        location = response.headers["location"]
        assert location.startswith("https://portal.example/app-auth?")
        assert "appId=test-project" in location
        assert "redirectUri=https%3A%2F%2Fmission.example%2Fapi%2Foauth%2Fcallback" in location
        state = response.cookies.get("__Host-oauth_state")
        assert state

        rejected = client.get(
            "/api/oauth/callback?code=abc&state=bad", follow_redirects=False
        )
        assert rejected.status_code == 403
