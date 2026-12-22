import json
from typing import Annotated

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Civic Vigilance API"
    environment: str = "development"
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_secret_key: str = ""
    supabase_jwks_url: str = ""
    database_url: str = ""
    run_embedded_worker: bool = True
    worker_threads: int = 4  # AI and publishing jobs processed at the same time
    db_pool_size: int = 10
    public_base_url: str = "http://localhost:8000"
    app_deep_link: str = "civicvigilance://"
    token_encryption_key: str = ""
    # Media (Cloudinary preferred; Supabase Storage is the fallback)
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""
    # Also keep each untouched upload (several MB each, with GPS metadata) in a private bucket
    keep_original_images: bool = False
    # AI
    anthropic_api_key: str = ""
    ai_model: str = "claude-sonnet-5-5"
    ai_provider: str = "auto"  # auto | gemini | anthropic | none
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    # X (Twitter) OAuth 2.0 app + official account
    x_client_id: str = ""
    x_client_secret: str = ""
    x_redirect_uri: str = ""
    official_x_access_token: str = ""
    official_x_refresh_token: str = ""
    # Shown on the public legal and help pages
    publisher_name: str = ""
    support_email: str = ""
    publisher_address: str = ""
    grievance_officer_name: str = ""  # required by the IT Rules, 2021
    grievance_officer_email: str = ""
    play_store_url: str = ""
    # The public website (delete-account page) is always allowed to call the API, whatever CORS_ORIGINS says.
    site_origin: str = "https://civic-web-page.vercel.app"
    cors_origins: Annotated[list[str], NoDecode] = ["*"]

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_origins(cls, v):
        """Accepts a JSON list, a comma-separated string or one address; ignores quotes and trailing slashes."""
        if isinstance(v, str):
            v = v.strip()
            try:
                v = json.loads(v)
            except ValueError:
                v = v.split(",")
            if isinstance(v, str):
                v = [v]
        return [str(o).strip().strip("\"'").rstrip("/") for o in v if str(o).strip()]

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"


settings = Settings()
