from fastapi.testclient import TestClient

from backend.main import create_app


def test_local_session_csrf_and_host(mission):
    app = create_app(mission.settings, mission.store, mission.flags, mission.agent)
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get("/api/state").status_code == 200
        result = client.get("/api/session")
        assert "HttpOnly" in result.headers["set-cookie"]
        csrf = result.json()["csrf"]
        assert client.get("/api/session").json()["csrf"] == csrf
        assert client.post("/api/emergency-stop", json={}).status_code == 403
        assert (
            client.post(
                "/api/emergency-stop",
                json={},
                headers={"X-CSRF-Token": csrf, "origin": "https://attacker.example"},
            ).status_code
            == 403
        )
        assert client.post("/api/emergency-stop", json={}, headers={"X-CSRF-Token": csrf}).status_code == 200
        assert client.get("/api/state").json()["control"]["blocked"]
        assert client.get("/api/health", headers={"host": "attacker.example"}).status_code == 400
        client.cookies.clear()
        assert client.post("/api/agent/test", headers={"X-CSRF-Token": csrf}).json()["code"] == "csrf_expired"
        assert client.get("/api/session").json()["csrf"] != csrf


def test_validation_and_live_flow_via_http(mission):
    app = create_app(mission.settings, mission.store, mission.flags, mission.agent)
    with TestClient(app, base_url="http://localhost") as client:
        csrf = client.get("/api/session").json()["csrf"]
        client.headers["X-CSRF-Token"] = csrf
        assert client.post("/api/leads", json={}).status_code == 422
        assert client.post("/api/preflight").status_code == 200
        proposal = client.post("/api/proposals", json={"action": "launch"}).json()
        result = client.post(
            f"/api/approvals/{proposal['id']}/approve", json={"fingerprint": proposal["fingerprint"]}
        )
        assert result.json()["status"] == "EXECUTED"
        from conftest import lead_data

        lead = client.post("/api/leads", json=lead_data()).json()
        assert lead["status"] == "DRAFT"
        proposal = client.post("/api/proposals", json={"action": "deliver", "lead_id": lead["id"]}).json()
        assert (
            client.post(
                f"/api/approvals/{proposal['id']}/approve", json={"fingerprint": proposal["fingerprint"]}
            ).json()["status"]
            == "EXECUTED"
        )
        assert client.post(f"/api/leads/{lead['id']}/exposure").status_code == 200
        assert client.post(f"/api/leads/{lead['id']}/demo-request").status_code == 200
        assert client.get("/api/brief").json()["counts"]["demo_requests"] == 1


def test_http_can_propose_binding_for_zero_exposure_running_experiment(mission):
    mission.flags.exp["status"] = "running"
    mission.flags.raw = {
        "results": {
            "as_of": "2026-11-26T12:00:00+00:00",
            "last_error_at": None,
            "payload": {"metrics": [{"metric_id": 2, "variants": {}}]},
        }
    }
    app = create_app(mission.settings, mission.store, mission.flags, mission.agent)
    with TestClient(app, base_url="http://localhost") as client:
        csrf = client.get("/api/session").json()["csrf"]
        proposal = client.post(
            "/api/proposals",
            json={"action": "adopt_experiment"},
            headers={"X-CSRF-Token": csrf},
        )

    assert proposal.status_code == 200
    assert proposal.json()["action"] == "adopt_experiment"
    assert proposal.json()["status"] == "PENDING"
