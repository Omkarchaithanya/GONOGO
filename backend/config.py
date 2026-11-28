from pathlib import Path
from typing import Literal

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    flagsmith_environment_key: SecretStr = SecretStr("")
    flagsmith_org_api_key: SecretStr = SecretStr("")
    flagsmith_api_url: str = "https://api.flagsmith.com/api/v1/"
    flagsmith_experiment_id: int | None = None
    flagsmith_project_id: int | None = None
    gemini_api_key: SecretStr = SecretStr("")
    gemini_model: str = "gemini-3.5-flash-lite"
    llm_provider: Literal["gemini", "openai"] = "gemini"
    openai_api_key: SecretStr = SecretStr("")
    openai_model: str = "gpt-4.1-mini"
    database_url: str = "sqlite:///./gonogo.db"
    manus_jwt_secret: SecretStr = SecretStr("")
    manus_oauth_api_url: str = ""
    manus_oauth_portal_url: str = ""
    manus_project_id: str = ""
    allowed_origins: str = ""
    autonomy_flag: str = "vigil_autonomy"
    enabled_flag: str = "vigil_enabled"
    experiment_flag: str = "vigil_reply_style"
    approval_seconds: int = 600

    @field_validator("flagsmith_experiment_id", "flagsmith_project_id", mode="before")
    @classmethod
    def empty_id_is_unset(cls, value):
        return None if value == "" else value

    def readiness(self):
        return {
            "flagsmith": bool(
                self.flagsmith_environment_key.get_secret_value()
                and self.flagsmith_org_api_key.get_secret_value()
            ),
            "gemini": bool(self.gemini_api_key.get_secret_value()),
            "openai": bool(self.openai_api_key.get_secret_value()),
            "agent": bool(self.agent_key.get_secret_value()),
        }

    @property
    def agent_model(self) -> str:
        return self.openai_model if self.llm_provider == "openai" else self.gemini_model

    @property
    def agent_key(self) -> SecretStr:
        return self.openai_api_key if self.llm_provider == "openai" else self.gemini_api_key

    def agent_identity(self):
        return {"provider": self.llm_provider, "model": self.agent_model}

    @property
    def hosted(self) -> bool:
        return bool(self.manus_jwt_secret.get_secret_value() and self.manus_project_id)
