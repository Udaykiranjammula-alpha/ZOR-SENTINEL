"""FastAPI application factory, lifecycle management, security middleware, and error formatting."""

from __future__ import annotations

import logging
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import alerts, auth, commands, history, processes, telemetry, ws
from app.api.deps import ApiError
from app.config import AppSettings, get_settings
from app.core.origins import is_origin_allowed
from app.core.time_utils import format_utc
from app.models.api import ErrorDetail, ErrorResponse
from app.services.database import DatabaseService
from app.services.diagnostics import DiagnosticsEngine
from app.services.pipeline import TelemetryPipeline
from app.services.power import PowerManagementService
from app.services.security import SecurityService


def _build_error_response(
    status_code: int,
    code: str,
    message: str,
    request: Request,
    details: dict | None = None,
    headers: dict | None = None,
) -> JSONResponse:
    req_id = getattr(request.state, "request_id", f"req_{uuid.uuid4().hex[:12]}")
    payload = ErrorResponse(
        error=ErrorDetail(
            code=code,
            message=message,
            details=details or {},
            request_id=req_id,
            timestamp_utc=format_utc(),
        )
    )
    return JSONResponse(status_code=status_code, content=payload.model_dump(), headers=headers)


def create_app(custom_settings: AppSettings | None = None, start_pipeline: bool = True) -> FastAPI:
    settings = custom_settings or get_settings()
    settings.ensure_directories()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        db = DatabaseService(
            db_path=settings.db_path,
            ring_capacity=settings.memory_ring_capacity,
            default_retention_days=settings.default_retention_days,
        )
        db.connect_and_migrate()
        diagnostics = DiagnosticsEngine(db)
        security = SecurityService(
            db=db,
            session_ttl_hours=settings.session_ttl_hours,
            command_ttl_seconds=settings.command_ttl_seconds,
            rate_limit_attempts=settings.login_rate_limit_attempts,
            rate_limit_window_seconds=settings.login_rate_limit_window_seconds,
        )
        power_service = PowerManagementService(disable_execution=settings.disable_power_execution)
        pipeline = TelemetryPipeline(settings=settings, db=db, diagnostics=diagnostics)

        app.state.settings = settings
        app.state.db = db
        app.state.diagnostics = diagnostics
        app.state.security = security
        app.state.power_service = power_service
        app.state.pipeline = pipeline

        if start_pipeline:
            await pipeline.start()
        try:
            yield
        finally:
            await pipeline.stop()
            db.close()

    app = FastAPI(
        title="ZOR Sentinel Telemetry & Management API",
        version=settings.api_version,
        description="Local-first Windows hardware telemetry, diagnostics, and authorized remote management backend.",
        openapi_url="/api/v1/openapi.json",
        docs_url="/api/v1/docs",
        redoc_url="/api/v1/redoc",
        lifespan=lifespan,
    )

    # Explicit CORS allow-list (never wildcard '*' with credentials)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"],
        expose_headers=["Content-Disposition", "Retry-After"],
    )

    @app.middleware("http")
    async def security_and_limits_middleware(request: Request, call_next):
        request.state.request_id = f"req_{uuid.uuid4().hex[:12]}"

        # Enforce maximum request payload size (both Content-Length and chunked bodies)
        cl = request.headers.get("content-length")
        if cl:
            try:
                if int(cl) > settings.max_request_body_bytes:
                    return _build_error_response(
                        413,
                        "PAYLOAD_TOO_LARGE",
                        f"Request payload exceeds {settings.max_request_body_bytes} bytes limit.",
                        request,
                    )
            except ValueError:
                pass
        elif request.method.upper() in ("POST", "PATCH", "PUT"):
            body = await request.body()
            if len(body) > settings.max_request_body_bytes:
                return _build_error_response(
                    413,
                    "PAYLOAD_TOO_LARGE",
                    f"Request payload exceeds {settings.max_request_body_bytes} bytes limit.",
                    request,
                )

        # Origin validation on mutating HTTP calls
        if request.method.upper() in ("POST", "PATCH", "PUT", "DELETE"):
            origin = request.headers.get("origin")
            if not is_origin_allowed(origin, request.headers, settings):
                return _build_error_response(
                    403,
                    "ORIGIN_FORBIDDEN",
                    f"Origin '{origin}' is not permitted by ZOR Sentinel security policy.",
                    request,
                )

        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    @app.exception_handler(ApiError)
    async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
        return _build_error_response(
            exc.status_code, exc.code, exc.message, request, details=exc.details, headers=exc.headers
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        return _build_error_response(
            422,
            "VALIDATION_ERROR",
            "Request validation failed.",
            request,
            details={"errors": exc.errors()},
        )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
        code = "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR"
        return _build_error_response(exc.status_code, code, str(exc.detail), request)

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logging.getLogger(__name__).exception("Unhandled error on %s", request.url.path)
        return _build_error_response(
            500,
            "INTERNAL_ERROR",
            "An internal backend error occurred.",
            request,
        )

    app.include_router(auth.router)
    app.include_router(telemetry.router)
    app.include_router(processes.router)
    app.include_router(history.router)
    app.include_router(alerts.router)
    app.include_router(commands.router)
    app.include_router(ws.router)

    # Unified production origin: serve built frontend/dist static assets when available
    dist_dir = settings.frontend_dist_dir.resolve()
    index_html = dist_dir / "index.html"
    if settings.serve_frontend and index_html.is_file():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str):
            norm = full_path.lstrip("/")
            if norm == "api" or norm.startswith("api/") or norm == "ws" or norm.startswith("ws/"):
                raise HTTPException(status_code=404, detail="Endpoint not found")
            if norm:
                candidate = (dist_dir / norm).resolve()
                if candidate.is_relative_to(dist_dir) and candidate.is_file():
                    return FileResponse(candidate)
            return FileResponse(index_html)

    return app


app = create_app()
