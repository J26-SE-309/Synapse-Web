"""The shared HTTP client the gateway uses to call the component services."""

import httpx2
from fastapi import Request


def get_http_client(request: Request) -> httpx2.AsyncClient:
    """FastAPI dependency: the client created once at start-up (see main.lifespan)."""
    return request.app.state.http_client


class ServiceKeys(httpx2.Auth):
    """Adds X-Service-Key to every call to a component that asks for one (Settings.component_keys), so only the
    gateway reaches it (NFR5)."""

    def __init__(self, keys: dict[str, str]) -> None:
        self.keys = keys

    def auth_flow(self, request: httpx2.Request):
        url = str(request.url)
        for base, key in self.keys.items():
            if url == base or url.startswith(base + "/"):
                request.headers["X-Service-Key"] = key
        yield request
