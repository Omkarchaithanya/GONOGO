import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from pydantic import SecretStr

from backend.agent import Agent, Draft
from backend.clients import ServiceError
from backend.config import Settings
from backend.service import Conflict, Mission


def test_connection_checks_are_read_only(mission):
    result = mission.check_flagsmith()
    assert result["flagsmith"]["last_check"]["status"] == "CONNECTED"
    assert all(call[0] == "GET" for call in mission.flags.calls)
    assert "test-key" not in json.dumps(result)
    assert not mission.flags.exposures


def test_provider_selection_persists_and_blocks_running(mission):
    result = mission.choose_provider("openai")
    assert result["provider"] == "openai"
    mission.settings.llm_provider = "gemini"
    Mission(mission.store, mission.settings, mission.flags, mission.agent)
    assert mission.settings.llm_provider == "openai"
    mission.flags.exp["status"] = "running"
    with pytest.raises(Conflict):
        mission.choose_provider("gemini")


def test_provider_switch_blocked_while_drafting(mission):
    mission.store.put("lead", "busy", {"id": "busy", "status": "DRAFTING"})
    with pytest.raises(Conflict):
        mission.choose_provider("openai")


def test_agent_probe_has_no_delivery_or_events(mission):
    assert mission.test_agent("Does the product offer a trial?")["agent"]["last_test"]["status"] == "CONNECTED"
    assert not mission.store.list("lead")
    assert not mission.flags.exposures and not mission.flags.conversions
    mission.agent.fail = True
    result = mission.test_agent("Can I request a demo?")["agent"]["last_test"]
    assert result["status"] == "ERROR"
    assert "private provider detail" not in result["detail"]


@pytest.mark.parametrize("provider", ["gemini", "openai"])
def test_missing_selected_key_never_falls_back(provider):
    settings = Settings(
        _env_file=None,
        llm_provider=provider,
        openai_api_key="",
        gemini_api_key="",
    )
    if provider == "gemini":
        settings.openai_api_key = SecretStr("unused")
    else:
        settings.gemini_api_key = SecretStr("unused")
    with pytest.raises(ServiceError, match="not configured"):
        Agent(settings).draft({"message": "Trial?"}, "control")


def test_openai_structured_adapter_and_refusal(monkeypatch):
    factory = MagicMock()
    client = factory.return_value.__enter__.return_value
    draft = Draft(reply="A trial is available.", fact_ids=["trial"], action="reply", escalation_reason="")
    client.responses.parse.return_value = SimpleNamespace(status="completed", output_parsed=draft)
    monkeypatch.setattr("backend.agent.OpenAI", factory)
    agent = Agent(Settings(_env_file=None, llm_provider="openai", openai_api_key="test"))
    assert agent.draft({"message": "Trial?"}, "control") == draft.model_dump()
    kwargs = client.responses.parse.call_args.kwargs
    assert kwargs["store"] is False and kwargs["text_format"] is Draft
    assert kwargs["model"] == "gpt-4.1-mini"
    client.responses.parse.return_value = SimpleNamespace(status="completed", output_parsed=None)
    with pytest.raises(ServiceError):
        agent.draft({"message": "Trial?"}, "control")
    client.responses.create.return_value = SimpleNamespace(status="completed", output_text="source")
    assert agent.patch("source", "finding") == "source"


def test_gemini_adapter(monkeypatch):
    factory = MagicMock()
    client = factory.return_value.__enter__.return_value
    payload = dict(reply="A trial is available.", fact_ids=["trial"], action="reply", escalation_reason="")
    client.models.generate_content.return_value = SimpleNamespace(text=json.dumps(payload))
    monkeypatch.setattr("backend.agent.genai.Client", factory)
    agent = Agent(Settings(_env_file=None, gemini_api_key="test"))
    assert agent.draft({"message": "Trial?"}, "control") == payload
    assert client.models.generate_content.call_args.kwargs["model"] == "gemini-3.5-flash-lite"
