"""FastAPI application for the Synapse API gateway."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx2
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__, auth, db
from app.api import health
from app.api.v1 import accounts, backlog, pipeline, projects, proxy
from app.config import get_settings
from app.http import ServiceKeys


def create_app(transport: httpx2.AsyncBaseTransport | None = None) -> FastAPI:
    """Build the app. Tests pass a mock transport instead of calling real services."""
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if db.database_ok():  # the tables are created or updated before the first request
            db.migrate()
        async with httpx2.AsyncClient(transport=transport, timeout=settings.service_timeout_seconds,
                                      auth=ServiceKeys(settings.component_keys())) as client:
            app.state.http_client = client
            yield

    app = FastAPI(title="Synapse API Gateway", version=__version__, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,  # the session cookie (NFR5)
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(health.router)
    # The gateway's own endpoints must be registered before the catch-all proxy route. Everything but the health
    # check and signing in needs a signed-in account, and a project's routes need access to it (NFR5).
    app.include_router(accounts.router, prefix="/api/v1")
    app.include_router(pipeline.router, prefix="/api/v1")
    app.include_router(projects.router, prefix="/api/v1")
    app.include_router(backlog.router, prefix="/api/v1", dependencies=[Depends(auth.project_member)])
    app.include_router(proxy.router, prefix="/api/v1")
    return app


app = create_app()
