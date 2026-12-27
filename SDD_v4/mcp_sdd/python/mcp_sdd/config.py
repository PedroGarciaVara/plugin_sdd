from functools import lru_cache

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL


class Settings(BaseSettings):
    """Application settings loaded from environment variables.

    Embedding secret values are intentionally not represented here. The app stores
    only the name of the environment variable that contains the provider secret.
    """

    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    explicit_database_url: SecretStr | None = Field(default=None, alias="DATABASE_URL")
    database_host: str = Field(default="localhost", alias="MCP_SDD_DB_HOST")
    database_port: int = Field(default=5432, alias="MCP_SDD_DB_PORT")
    database_name: str | None = Field(default=None, alias="MCP_SDD_DB_NAME")
    database_user: str | None = Field(default=None, alias="MCP_SDD_DB_USER")
    database_password: SecretStr | None = Field(default=None, alias="MCP_SDD_DB_PASSWORD")
    embedding_provider: str = Field(alias="EMBEDDING_PROVIDER")
    embedding_model: str | None = Field(default=None, alias="EMBEDDING_MODEL")
    embedding_api_key_env_var: str | None = Field(default=None, alias="EMBEDDING_API_KEY_ENV_VAR")

    @model_validator(mode="after")
    def validate_database_configuration(self) -> "Settings":
        if (
            self.explicit_database_url
            and self.explicit_database_url.get_secret_value().strip()
        ):
            return self
        missing = []
        if not self.database_name or not self.database_name.strip():
            missing.append("MCP_SDD_DB_NAME")
        if not self.database_user or not self.database_user.strip():
            missing.append("MCP_SDD_DB_USER")
        if not self.database_password or not self.database_password.get_secret_value().strip():
            missing.append("MCP_SDD_DB_PASSWORD")
        if missing:
            raise ValueError(
                "PostgreSQL configuration is incomplete; set DATABASE_URL or "
                f"{', '.join(missing)}"
            )
        return self

    @field_validator("embedding_provider")
    @classmethod
    def normalize_embedding_provider(cls, value: str) -> str:
        provider = value.strip().lower()
        if not provider:
            raise ValueError("EMBEDDING_PROVIDER must not be empty")
        return provider

    @field_validator("embedding_api_key_env_var")
    @classmethod
    def validate_embedding_api_key_env_var(cls, value: str | None) -> str | None:
        if value is None:
            return None
        name = value.strip()
        if not name:
            return None
        if "=" in name or name.startswith(("sk-", "AIza")):
            raise ValueError("EMBEDDING_API_KEY_ENV_VAR must be an environment variable name")
        return name

    @property
    def embedding_api_key(self) -> SecretStr | None:
        """Secret values are deliberately unavailable from Settings."""

        return None

    @property
    def database_url(self) -> str:
        """Return the explicit URL or construct one from local environment values."""

        if (
            self.explicit_database_url
            and self.explicit_database_url.get_secret_value().strip()
        ):
            return self.explicit_database_url.get_secret_value().strip()
        assert self.database_name and self.database_user and self.database_password
        return URL.create(
            "postgresql+psycopg",
            username=self.database_user,
            password=self.database_password.get_secret_value(),
            host=self.database_host.strip() or "localhost",
            port=self.database_port,
            database=self.database_name,
        ).render_as_string(hide_password=False)


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
