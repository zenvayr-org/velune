"""VÉLUNE FastAPI app (Phase 4: commerce + auth). Development only; not deployed.

Run: uvicorn app.main:app --reload --port 8000  (from backend/)
OpenAPI: /docs and /openapi.json (disabled when APP_ENV=production).
"""
import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import get_settings
from app.db import make_engine, make_session_factory
from app.errors import ApiError
from app import auth as auth_core
from app.providers import provider_status, validate_startup
from app import catalog_cache, observability
from app.routers import (admin, ai, auth, cart_checkout, customer, media,
                         public, webhooks)

logger = logging.getLogger("velune.api")


def create_app(session_factory=None, settings=None) -> FastAPI:
    settings = settings or get_settings()
    validate_startup(settings)  # fail clearly on security-critical config
    observability.configure_logging(settings)
    is_prod = settings.app_env == "production"

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        engine = None
        if app.state.session_factory is None and settings.database_url:
            engine = make_engine(settings.database_url)
            app.state.session_factory = make_session_factory(engine)
        yield
        if engine is not None:
            await engine.dispose()

    app = FastAPI(
        title="VÉLUNE Store API", version="0.4.0",
        description="Phase 4 commerce + auth API. Payments simulated; "
                    "AI endpoints unavailable until Phase 5.",
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
        lifespan=lifespan)
    app.state.session_factory = session_factory
    app.state.settings = settings
    app.state.mail_outbox = []
    app.state.rate_limiter = auth_core.RateLimiter()

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        request_id = request.headers.get("x-request-id") or uuid.uuid4().hex
        request.state.request_id = request_id
        start = time.perf_counter()
        response = await call_next(request)
        # Admin mutations must never serve stale public catalog data.
        if (request.method not in ("GET", "HEAD")
                and "/admin/" in request.url.path
                and response.status_code < 400):
            catalog_cache.invalidate()
        response.headers["x-request-id"] = request_id
        # Never log bodies/headers: credentials and tokens must stay out of logs.
        # Path only — never query strings (may carry tokens), bodies or
        # headers. Structured fields feed JSON/CloudWatch logs (6.5).
        logger.info("%s %s -> %s (%.0fms) rid=%s", request.method,
                    request.url.path, response.status_code,
                    (time.perf_counter() - start) * 1000, request_id,
                    extra={"request_id": request_id,
                           "method": request.method,
                           "path": request.url.path,
                           "status": response.status_code,
                           "duration_ms": round(
                               (time.perf_counter() - start) * 1000)})
        return response

    def error_body(request: Request, code: str, message: str, details=None) -> dict:
        return {"error": {"code": code, "message": message, "details": details or {},
                          "request_id": getattr(request.state, "request_id", None)}}

    @app.exception_handler(ApiError)
    async def api_error_handler(request: Request, exc: ApiError):
        return JSONResponse(status_code=exc.status,
                            content=error_body(request, exc.code, exc.message, exc.details))

    @app.exception_handler(RequestValidationError)
    async def validation_handler(request: Request, exc: RequestValidationError):
        details = {"fields": [{"loc": [str(p) for p in e["loc"]], "msg": e["msg"]}
                              for e in exc.errors()]}
        return JSONResponse(status_code=422, content=error_body(
            request, "validation_error", "Request validation failed.", details))

    @app.exception_handler(StarletteHTTPException)
    async def http_handler(request: Request, exc: StarletteHTTPException):
        code = {404: "not_found", 405: "method_not_allowed"}.get(exc.status_code, "http_error")
        return JSONResponse(status_code=exc.status_code,
                            content=error_body(request, code, str(exc.detail)))

    @app.exception_handler(Exception)
    async def unhandled_handler(request: Request, exc: Exception):
        logger.exception("unhandled error rid=%s", getattr(request.state, "request_id", None))
        # Optional Sentry (off unless SENTRY_DSN set); event is redacted
        # and correlated by request ID. Never blocks the response.
        await observability.capture_exception(
            settings, exc,
            request_id=getattr(request.state, "request_id", None),
            method=request.method, path=request.url.path)
        return JSONResponse(status_code=500, content=error_body(
            request, "internal_error", "Internal server error."))

    @app.get("/health", tags=["health"])
    async def health():
        # Provider states + missing variable names only; never credentials
        # or raw upstream errors (Phase 6.1).
        return {"status": "ok", "service": "velune-api", "phase": 6,
                "providers": {name: s.public() for name, s in
                              provider_status(settings).items()}}

    @app.get("/ready", tags=["health"])
    async def ready(request: Request):
        factory = getattr(request.app.state, "session_factory", None)
        if factory is None:
            raise ApiError(503, "database_not_configured", "Database is not configured.")
        try:
            async with factory() as session:
                await session.execute(text("SELECT 1"))
        except Exception:
            raise ApiError(503, "database_unavailable", "Database check failed.")
        return {"status": "ready"}

    for router in (public.router, customer.router, cart_checkout.router,
                   admin.router, ai.router, auth.router, media.router,
                   webhooks.router):
        app.include_router(router, prefix="/api/v1")
    # Health/readiness also under /api/v1 for the Next.js proxy allowlist.
    app.add_api_route("/api/v1/health", health, methods=["GET"], tags=["health"])
    app.add_api_route("/api/v1/ready", ready, methods=["GET"], tags=["health"])
    return app


app = create_app()
