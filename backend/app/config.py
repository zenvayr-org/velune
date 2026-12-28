"""Pydantic settings. Secrets come from backend/.env (git-ignored), never code."""
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore",
        populate_by_name=True
    )

    app_env: str = Field(default="development", alias="APP_ENV")
    # Pooled Neon URL for normal app requests (backend-only).
    database_url: str | None = Field(default=None, alias="DATABASE_URL")
    # Direct (non-pooled) URL for Alembic migrations.
    migration_database_url: str | None = Field(default=None, alias="MIGRATION_DATABASE_URL")
    # Disposable database for tests; tests refuse to run without it.
    test_database_url: str | None = Field(default=None, alias="TEST_DATABASE_URL")

    # --- Phase 4 auth -------------------------------------------------------
    # Allowlisted origin used to build verification/reset links.
    app_origin: str = Field(default="http://localhost:3000", alias="APP_ORIGIN")
    # Ed25519 public key (SPKI PEM, literal \n allowed) verifying the
    # short-lived server-to-server assertions minted by the Next.js server.
    # The private key lives ONLY on the Next.js server (ASSERTION_PRIVATE_KEY).
    assertion_public_key: str | None = Field(
        default=None, alias="ASSERTION_PUBLIC_KEY")
    assertion_issuer: str = Field(default="velune-next", alias="ASSERTION_ISSUER")
    assertion_audience: str = Field(
        default="velune-api", alias="ASSERTION_AUDIENCE")
    # Shared secret authenticating Next.js -> FastAPI internal sign-in calls
    # (credential verification, Google exchange, registration, recovery).
    service_auth_secret: str | None = Field(
        default=None, alias="SERVICE_AUTH_SECRET")
    # Mail: "capture" (dev: in-memory outbox + optional JSONL file, no real
    # sending) or "resend" (server-only adapter, requires RESEND_API_KEY).
    mail_backend: str = Field(default="capture", alias="MAIL_BACKEND")
    mail_from: str = Field(
        default="VÉLUNE <no-reply@localhost>", alias="MAIL_FROM")
    mail_capture_file: str | None = Field(default=None, alias="MAIL_CAPTURE_FILE")
    resend_api_key: str | None = Field(default=None, alias="RESEND_API_KEY")
    # Resend webhook signing secret (whsec_...); webhook route is disabled
    # (503) until set. Verified against the raw body, Svix scheme (6.3).
    resend_webhook_secret: str | None = Field(
        default=None, alias="RESEND_WEBHOOK_SECRET")
    # Outbox delivery attempts before an event is parked as failed.
    mail_max_attempts: int = Field(default=5, alias="MAIL_MAX_ATTEMPTS")
    # Server-side session lifecycle (seconds).
    session_absolute_seconds: int = Field(
        default=7 * 24 * 3600, alias="SESSION_ABSOLUTE_SECONDS")
    session_idle_seconds: int = Field(
        default=24 * 3600, alias="SESSION_IDLE_SECONDS")

    # --- Phase 5 AI inference (optional; store works without models) -------
    ai_model_dir: str | None = Field(default=None, alias="AI_MODEL_DIR")
    ai_inference_threads: int = Field(default=2, alias="AI_INFERENCE_THREADS")
    ai_idle_unload_seconds: int = Field(
        default=0, alias="AI_IDLE_UNLOAD_SECONDS")
    # Phase 5.4 hybrid ranking weights — initial hypotheses, not tuned
    # values (docs/phase-5.md). Missing signals redistribute proportionally.
    rank_weight_visual: float = Field(default=0.30, alias="RANK_WEIGHT_VISUAL")
    rank_weight_history: float = Field(default=0.30, alias="RANK_WEIGHT_HISTORY")
    rank_weight_semantic: float = Field(default=0.20, alias="RANK_WEIGHT_SEMANTIC")
    rank_weight_color: float = Field(default=0.10, alias="RANK_WEIGHT_COLOR")
    rank_weight_popularity: float = Field(
        default=0.10, alias="RANK_WEIGHT_POPULARITY")

    # Phase 5.5 stylist Gemini adapter: server-only, DEFAULT OFF. The key
    # lives only in FastAPI env; the browser/Next.js never sees it.
    gemini_stylist_enabled: bool = Field(
        default=False, alias="GEMINI_STYLIST_ENABLED")
    # Phase 5.6 admin assistant Gemini wording: separate server-only flag,
    # DEFAULT OFF, same key/model/timeout restrictions as the stylist.
    gemini_admin_enabled: bool = Field(
        default=False, alias="GEMINI_ADMIN_ENABLED")
    gemini_api_key: str | None = Field(default=None, alias="GEMINI_API_KEY")
    gemini_model: str = Field(
        default="gemini-3.1-flash-lite", alias="GEMINI_MODEL")
    gemini_timeout_seconds: float = Field(
        default=8.0, alias="GEMINI_TIMEOUT_SECONDS")
    gemini_max_output_tokens: int = Field(
        default=512, alias="GEMINI_MAX_OUTPUT_TOKENS")
    gemini_max_response_chars: int = Field(
        default=8000, alias="GEMINI_MAX_RESPONSE_CHARS")
    gemini_rate_limit_per_minute: int = Field(
        default=10, alias="GEMINI_RATE_LIMIT_PER_MINUTE")

    # --- Phase 6.1/6.2 external providers -----------------------------------
    # Media: "local" (dev adapter, no external writes, default) or
    # "cloudinary" (signed direct uploads; secret stays in FastAPI only).
    # Credentials alone never enable live uploads: MEDIA_BACKEND must be
    # set explicitly to "cloudinary" in a dedicated environment.
    media_backend: str = Field(default="local", alias="MEDIA_BACKEND")
    cloudinary_cloud_name: str | None = Field(
        default=None, alias="CLOUDINARY_CLOUD_NAME")
    cloudinary_api_key: str | None = Field(
        default=None, alias="CLOUDINARY_API_KEY")
    cloudinary_api_secret: str | None = Field(
        default=None, alias="CLOUDINARY_API_SECRET")
    # Server-controlled upload folder prefix inside the Cloudinary account.
    cloudinary_folder: str = Field(default="velune/products",
                                   alias="CLOUDINARY_FOLDER")
    media_max_bytes: int = Field(default=10 * 1024 * 1024,
                                 alias="MEDIA_MAX_BYTES")
    media_max_pixels: int = Field(default=25_000_000,
                                  alias="MEDIA_MAX_PIXELS")
    media_intent_ttl_seconds: int = Field(default=900,
                                          alias="MEDIA_INTENT_TTL_SECONDS")
    # Local adapter storage (git-ignored); never customer portraits.
    media_local_dir: str = Field(default=".local-media", alias="MEDIA_LOCAL_DIR")
    # Observability / checkout modes (6.5 wires Sentry; declared here so
    # provider status is complete from 6.1). Payments stay simulated.
    sentry_dsn: str | None = Field(default=None, alias="SENTRY_DSN")
    sentry_environment: str = Field(default="development",
                                    alias="SENTRY_ENVIRONMENT")
    # Structured logs: "text" (dev) or "json" (one object per line on
    # stdout, ready for later CloudWatch collection; nothing provisioned).
    log_format: str = Field(default="text", alias="LOG_FORMAT")
    # Phase 7.4: tax on (subtotal - discount), basis points; 0 = no tax
    # configured (default). Server-computed only, shown before checkout.
    tax_rate_bps: int = Field(default=0, ge=0, le=10000, alias="TAX_RATE_BPS")
    payment_mode: str = Field(default="simulated", alias="PAYMENT_MODE")
    shipping_mode: str = Field(default="simulated", alias="SHIPPING_MODE")
    # Bounded provider HTTP behaviour (safe/idempotent retries only).
    provider_timeout_seconds: float = Field(default=10.0,
                                            alias="PROVIDER_TIMEOUT_SECONDS")
    provider_max_retries: int = Field(default=2, alias="PROVIDER_MAX_RETRIES")

    @property
    def ranking_weights(self) -> dict[str, float]:
        return {
            "visual": self.rank_weight_visual,
            "history": self.rank_weight_history,
            "semantic": self.rank_weight_semantic,
            "color": self.rank_weight_color,
            "popularity": self.rank_weight_popularity,
        }

    def require(self, name: str) -> str:
        value = getattr(self, name)
        if not value:
            raise RuntimeError(f"Missing required environment variable for '{name}' (see backend/.env.example)")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
