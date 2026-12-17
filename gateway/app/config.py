"""Gateway settings, read from environment variables or gateway/.env (see .env.example)."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

# The four platform components, in pipeline order. The slugs match the web app's
# route folders and the contracts/ folders.
COMPONENTS = ("requirement-quality", "story-refinement", "traceability", "effort-estimation")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # The gateway's own database (projects, backlogs, sprints; orchestration runs). Components keep their data in
    # their own databases. DATABASE_URL (in gateway/.env, never committed) names the hosted database (Neon); without
    # it the gateway uses the local one, the platform-db container of docker-compose.yml.
    database_url: str | None = None
    local_database_url: str = "postgresql+psycopg://platform_user:platform-local@localhost:5440/platform_db"
    cors_origins: list[str] = ["http://localhost:3000"]

    requirement_quality_url: str = "http://localhost:8001"
    story_refinement_url: str = "http://localhost:8002"
    traceability_url: str = "http://localhost:8003"
    effort_estimation_url: str = "http://localhost:8004"

    service_timeout_seconds: float = 30.0
    health_timeout_seconds: float = 2.0

    # Sign-in (NFR5, app/auth.py). SESSION_SECRET signs the session cookies (gateway/.env, never committed); without
    # it a random one is made at start-up, so sessions end when the gateway restarts.
    session_secret: str | None = None
    session_hours: int = 12
    # Session cookies are Secure when a request comes over HTTPS (deploy/Caddyfile); true makes them Secure always.
    cookie_secure: bool = False
    allow_signup: bool = True  # anyone may create an account; the first one is the administrator
    # Forgotten passwords: the emailed link opens the web app at WEB_URL and works once, for RESET_MINUTES. Email goes
    # through SMTP_* (gateway/.env); without SMTP_HOST the message is written to the gateway's log instead.
    web_url: str = "http://localhost:3000"
    reset_minutes: int = 30
    smtp_host: str | None = None
    smtp_port: int = 587  # 587 with STARTTLS, or 465 for TLS from the start
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None  # default: SMTP_USER
    smtp_starttls: bool = True
    # The key a component asks for in X-Service-Key, so only the gateway reaches it (the effort service's
    # SERVICE_KEY); none: the component takes calls without one.
    effort_estimation_key: str | None = None

    def component_keys(self) -> dict[str, str]:
        """Base URL -> key, for the components that ask for one."""
        keys = {"effort-estimation": self.effort_estimation_key}
        return {self.component_urls()[slug]: key for slug, key in keys.items() if key}

    @property
    def database(self) -> str:
        """The database to use, with the driver SQLAlchemy needs (hosted providers hand out postgresql:// URLs)."""
        url = self.database_url or self.local_database_url
        for scheme in ("postgresql://", "postgres://"):
            if url.startswith(scheme):
                return "postgresql+psycopg://" + url.removeprefix(scheme)
        return url

    def component_urls(self) -> dict[str, str]:
        """Base URL of each component service, keyed by slug, in pipeline order."""
        urls = [
            self.requirement_quality_url,
            self.story_refinement_url,
            self.traceability_url,
            self.effort_estimation_url,
        ]
        return {slug: url.rstrip("/") for slug, url in zip(COMPONENTS, urls, strict=True)}


@lru_cache
def get_settings() -> Settings:
    return Settings()
