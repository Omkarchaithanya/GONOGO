import asyncio
import hmac
import json
import secrets
from contextlib import asynccontextmanager, nullcontext
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import urlparse

from alembic import command
from alembic.config import Config
from fastapi import BackgroundTasks, FastAPI, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from starlette.middleware.trustedhost import TrustedHostMiddleware

from backend import auth
from backend.agent import Agent
from backend.clients import FlagsmithClient, ServiceError
from backend.config import ROOT, Settings
from backend.db import Store, digest, now
from backend.instance import single_instance
from backend.preflight import safe_error
from backend.service import Conflict, Mission


class ProviderInput(BaseModel):
    provider: Literal["gemini", "openai"]


class AgentTestInput(BaseModel):
    message: str = Field(min_length=1, max_length=4000)

    @field_validator("message")
    @classmethod
    def non_blank_message(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Enter a question for the live provider test.")
        return value


class LeadInput(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    company: str = Field(min_length=1, max_length=100)
    segment: Literal["smb", "enterprise"] = "smb"
    message: str = Field(min_length=1, max_length=4000)
    idempotency_key: str = Field(min_length=8, max_length=100)


class ProposalInput(BaseModel):
    action: Literal[
        "launch",
        "stop_experiment",
        "set_autonomy",
        "resume",
        "deliver",
        "rollout",
        "adopt_experiment",
    ]
    lead_id: str | None = None
    mode: Literal["observe", "assist", "act"] | None = None
    variant: Literal["value_led"] = "value_led"


class ApprovalInput(BaseModel):
    fingerprint: str = Field(min_length=64, max_length=64)


def create_app(settings=None, store=None, flags=None, agent=None):
    settings = settings or Settings()
    supplied_store = store is not None
    store = store or Store(settings.database_url)
    flags = flags or FlagsmithClient(settings)
    agent = agent or Agent(settings)

    @asynccontextmanager
    async def lifespan(app):
        needs_lock = not supplied_store and settings.database_url.startswith("sqlite")
        with single_instance() if needs_lock else nullcontext():
            try:
                if not supplied_store:
                    config = Config(str(ROOT / "alembic.ini"))
                    config.set_main_option("script_location", str(ROOT / "backend/migrations"))
                    config.attributes["database_url"] = settings.database_url
                    command.upgrade(config, "head")
                app.state.mission = Mission(store, settings, flags, agent)
                yield
            finally:
                flags.close()
                store.engine.dispose()

    app = FastAPI(
        title="GoNoGo · Vigil",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )
    app.add_middleware(
        TrustedHostMiddleware,
        allowed_hosts=["*"] if settings.hosted else ["localhost", "127.0.0.1", "[::1]"],
    )

    secure_cookies = settings.hosted
    auth_exempt = {
        "/api/health",
        "/healthz",
        "/api/auth/login",
        "/api/auth/me",
        "/api/auth/logout",
        "/api/oauth/callback",
    }

    def session(request):
        token = request.cookies.get("gonogo_session", "")
        value = store.get("session:" + digest(token)) if token else None
        if value and datetime.fromisoformat(value["expires_at"]) > datetime.now(timezone.utc):
            return value
        return None

    @app.middleware("http")
    async def protect(request, call_next):
        if request.url.path.startswith("/api/"):
            origin = request.headers.get("origin")
            hosts = {
                request.headers.get("host", ""),
                request.headers.get("x-forwarded-host", ""),
            }
            extra = {item.strip() for item in settings.allowed_origins.split(",") if item.strip()}
            if origin and urlparse(origin).netloc not in hosts and origin not in extra:
                return JSONResponse({"detail": "Cross-origin API requests are not allowed."}, status_code=403)
            if (
                not settings.hosted
                and request.client
                and request.client.host not in {"127.0.0.1", "::1", "testclient"}
            ):
                return JSONResponse(
                    {"detail": "This sandbox accepts local connections only."}, status_code=403
                )
            if request.url.path not in auth_exempt:
                user = auth.identity(request, settings)
                if auth.configured(settings) and not user:
                    return JSONResponse(
                        {
                            "detail": "Sign in with Manus to open Mission Control.",
                            "code": "auth_required",
                            "login_url": "/api/auth/login",
                        },
                        status_code=401,
                    )
            if request.method not in {"GET", "HEAD", "OPTIONS"} and request.url.path not in {
                "/api/auth/logout",
                "/api/oauth/callback",
            }:
                value = session(request)
                if not value or not hmac.compare_digest(
                    request.headers.get("x-csrf-token", ""), value["csrf"]
                ):
                    return JSONResponse(
                        {"detail": "Refresh the session and try again.", "code": "csrf_expired"},
                        status_code=403,
                    )
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        if not settings.hosted:
            response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = (
            "camera=(), microphone=(), geolocation=(), payment=()"
        )
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        response.headers["X-Permitted-Cross-Domain-Policies"] = "none"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif request.url.path.startswith("/assets/"):
            response.headers["Cache-Control"] = (
                "public, max-age=31536000, immutable"
            )
        else:
            response.headers["Cache-Control"] = "no-cache"
        if request.url.path == "/" or request.url.path.endswith(".html"):
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; script-src 'self'; "
                "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                "font-src 'self'; connect-src 'self'; "
                "frame-ancestors 'self' https://*.manus.im https://manus.im "
                "https://*.manus.computer https://*.manus.space https://*.manus.place; "
                "base-uri 'none'; form-action 'self'"
            )
        return response

    @app.exception_handler(Conflict)
    async def conflict_handler(_, exc):
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @app.exception_handler(ServiceError)
    async def service_handler(_, exc):
        return JSONResponse({"detail": safe_error(exc)}, status_code=503)

    @app.exception_handler(Exception)
    async def unexpected_handler(_, exc):
        # Provider exceptions may contain request URLs or keys; never send them to the browser.
        return JSONResponse(
            {"detail": f"{type(exc).__name__}: operation failed. Check service configuration."},
            status_code=503,
        )

    @app.get("/healthz")
    def healthz():
        return {"ok": True}

    @app.get("/api/auth/login")
    def login(request: Request):
        if not auth.configured(settings):
            return RedirectResponse("/", status_code=302)
        target = auth.login_url(request, settings)
        response = RedirectResponse(target, status_code=302)
        response.set_cookie(
            auth.STATE_COOKIE,
            request.state.oauth_nonce,
            max_age=600,
            httponly=True,
            secure=True,
            samesite="none",
            path="/",
        )
        return response

    @app.get("/api/oauth/callback")
    def oauth_callback(request: Request):
        code = request.query_params.get("code", "")
        state = request.query_params.get("state", "")
        expected = request.cookies.get(auth.STATE_COOKIE, "")
        parsed = auth.decode_state(state)
        if (
            not code
            or not state
            or not expected
            or not hmac.compare_digest(parsed.get("nonce", ""), expected)
        ):
            return JSONResponse({"detail": "Invalid or expired sign-in attempt."}, status_code=403)
        try:
            user = auth.exchange_code(code, state, settings)
        except Exception:
            return JSONResponse({"detail": "Manus sign-in could not be completed."}, status_code=502)
        response = RedirectResponse("/", status_code=302)
        response.delete_cookie(auth.STATE_COOKIE, path="/")
        response.set_cookie(
            auth.COOKIE_NAME,
            auth.session_token(user["openId"], user.get("name") or "", settings),
            max_age=auth.SESSION_SECONDS,
            httponly=True,
            secure=True,
            samesite="none",
            path="/",
        )
        store.audit("auth.login", open_id=user["openId"])
        return response

    @app.post("/api/auth/logout")
    def logout():
        response = JSONResponse({"ok": True})
        response.delete_cookie(auth.COOKIE_NAME, path="/")
        response.delete_cookie("gonogo_session", path="/")
        return response

    @app.get("/api/auth/me")
    def me(request: Request):
        user = auth.identity(request, settings)
        return {
            "authenticated": bool(user),
            "auth_required": auth.configured(settings),
            "user": {"name": user["name"], "open_id": user["open_id"]} if user else None,
            "login_url": "/api/auth/login",
        }

    @app.get("/api/health")
    def health():
        services = settings.readiness()
        return {
            "configured": services["flagsmith"] and services["agent"],
            "services": services,
            "provider": settings.llm_provider,
            "model": settings.agent_model,
            "mode": "hosted" if settings.hosted else "local sandbox",
            "auth": auth.configured(settings),
        }

    @app.get("/api/session")
    def current_session(request: Request, response: Response):
        user = auth.identity(request, settings)
        existing = session(request)
        if existing:
            return {
                "csrf": existing["csrf"],
                "user": {"name": user["name"]} if user else None,
            }
        token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        store.put(
            "session",
            "session:" + digest(token),
            {
                "csrf": csrf,
                "created_at": now(),
                "expires_at": (datetime.now(timezone.utc) + timedelta(hours=8)).isoformat(),
            },
        )
        response.set_cookie(
            "gonogo_session",
            token,
            httponly=True,
            secure=secure_cookies,
            samesite="none" if secure_cookies else "strict",
            max_age=28800,
        )
        return {"csrf": csrf, "user": {"name": user["name"]} if user else None}

    @app.get("/api/connections")
    def connections():
        return app.state.mission.connections()

    @app.post("/api/connections/check")
    def check_connections():
        return app.state.mission.check_flagsmith()

    @app.post("/api/agent/provider")
    def choose_provider(data: ProviderInput):
        return app.state.mission.choose_provider(data.provider)

    @app.post("/api/agent/test")
    def test_agent(data: AgentTestInput):
        return app.state.mission.test_agent(data.message)

    @app.get("/api/state")
    def state():
        return app.state.mission.state()

    @app.post("/api/leads")
    def lead(data: LeadInput):
        return app.state.mission.ingest(data.model_dump())

    @app.post("/api/leads/{key}/draft")
    def draft(key: str):
        return app.state.mission.draft(key)

    @app.post("/api/preflight")
    def preflight():
        return app.state.mission.preflight()

    @app.post("/api/proposals")
    def propose(data: ProposalInput):
        return app.state.mission.propose(data.model_dump(exclude_none=True))

    @app.post("/api/approvals/{key}/approve")
    def approve(key: str, data: ApprovalInput):
        return app.state.mission.approve(key, data.fingerprint)

    @app.post("/api/approvals/{key}/reject")
    def reject(key: str):
        return app.state.mission.reject(key)

    @app.post("/api/emergency-stop")
    def emergency_stop(background: BackgroundTasks):
        control = app.state.mission.stop_local()
        background.add_task(app.state.mission.sync_stop, control["revision"])
        return control

    @app.post("/api/leads/{key}/exposure")
    def exposure(key: str):
        return app.state.mission.exposure(key)

    @app.post("/api/leads/{key}/demo-request")
    def conversion(key: str):
        return app.state.mission.conversion(key)

    @app.post("/api/experiments/{ident}/refresh")
    def refresh(ident: int):
        return app.state.mission.refresh(ident)

    @app.get("/api/brief")
    def brief():
        return app.state.mission.brief()

    @app.get("/api/events")
    async def events(request: Request):
        async def stream():
            latest = await asyncio.to_thread(store.events, 1)
            latest_id = latest[0]["id"] if latest else 0
            last_event_id = request.headers.get("last-event-id")
            try:
                cursor = max(0, int(last_event_id)) if last_event_id else latest_id
            except (TypeError, ValueError):
                cursor = latest_id
            # A restarted/reset local database can have a smaller sequence than
            # a browser's reconnect cursor. Replaying its retained events is safe.
            if cursor > latest_id:
                cursor = 0
            yield f"retry: 3000\nevent: ready\ndata: {json.dumps({'cursor': cursor, 'connected_at': now()})}\n\n"
            last_heartbeat = asyncio.get_running_loop().time()
            while not await request.is_disconnected():
                # DB I/O runs in a worker thread so a remote database never
                # stalls other requests sharing this event loop.
                updates = await asyncio.to_thread(store.events_after, cursor, 100)
                for event in updates:
                    cursor = event["id"]
                    payload = json.dumps(event, ensure_ascii=False, separators=(",", ":"))
                    yield f"id: {cursor}\nevent: activity\ndata: {payload}\n\n"
                    yield f"event: update\ndata: {json.dumps({'cursor': cursor})}\n\n"
                current_time = asyncio.get_running_loop().time()
                if not updates and current_time - last_heartbeat >= 15:
                    yield ": heartbeat\n\n"
                    last_heartbeat = current_time
                await asyncio.sleep(1 if settings.database_url.startswith("sqlite") else 2)

        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"},
        )

    dist = ROOT / "frontend/dist"
    if dist.exists():
        app.mount("/", StaticFiles(directory=dist, html=True), name="dashboard")
    else:

        @app.get("/")
        def build_needed():
            return {
                "message": "Build frontend with npm run build in frontend/, then restart. Or use Vite on port 5173."
            }

    return app


app = create_app()
