"""Forward /api/v1/<component>/<path> to the component's own /api/v1/<path>.

Components add endpoints without touching the gateway: anything under their
slug is passed through unchanged, including the status code and body.

Only for a signed-in account (NFR5), and only for its projects: a project named in the path (.../projects/<id>/...),
in the JSON body (project_id) or in the JSON answer (a top-level project_id, e.g. one prediction) must be one the
account may see, else the answer is 404, as for a project that does not exist. The browser's cookies and any
X-Service-Key it sends stay here; the gateway adds the component's own key (app.http.ServiceKeys).
"""

import json
import re
from typing import Annotated
from urllib.parse import unquote

import httpx2
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from starlette.concurrency import run_in_threadpool

from app import auth
from app.auth import CurrentUser, DbSession
from app.config import get_settings
from app.http import get_http_client

router = APIRouter(tags=["proxy"])

_PROJECT_IN_PATH = re.compile(r"(?:^|/)projects/([^/]+)")
_PRIVATE = {"cookie", "x-service-key"}  # never forwarded to a component

# Headers that describe one hop of the connection, not the message, and must not be forwarded.
_HOP_BY_HOP = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "host",
    "content-length",
}


def _response_header_allowed(name: str) -> bool:
    name = name.lower()
    # The body is already decoded by the client, and CORS is answered by the gateway itself.
    return name not in _HOP_BY_HOP and name != "content-encoding" and not name.startswith("access-control-")


def _named_projects(path: str, body: bytes) -> set[str]:
    """The projects a request names: in its path, or as project_id in its JSON body (an object or a list of them)."""
    named = {unquote(found) for found in _PROJECT_IN_PATH.findall(path)}
    try:
        payload = json.loads(body) if body else None
    except ValueError:
        return named
    for item in payload if isinstance(payload, list) else [payload]:
        if isinstance(item, dict) and isinstance(item.get("project_id"), str):
            named.add(item["project_id"])
    return named


def _answer_project(upstream: httpx2.Response) -> str | None:
    """The project a JSON answer is about (a top-level project_id), if any."""
    if "json" not in upstream.headers.get("content-type", ""):
        return None
    try:
        payload = upstream.json()
    except ValueError:
        return None
    project = payload.get("project_id") if isinstance(payload, dict) else None
    return project if isinstance(project, str) else None


@router.api_route(
    "/{component}/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    include_in_schema=False,
)
async def proxy(
    component: str, path: str, request: Request, client: Annotated[httpx2.AsyncClient, Depends(get_http_client)],
    user: CurrentUser, session: DbSession,
) -> Response:
    base_url = get_settings().component_urls().get(component)
    if base_url is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Unknown component '{component}'")

    body = await request.body()
    visible = await run_in_threadpool(auth.visible_projects, session, user)
    for project_id in sorted(_named_projects(path, body)):
        if visible is not None and project_id not in visible:
            raise auth.not_found(project_id)

    headers = {name: value for name, value in request.headers.items()
               if name.lower() not in _HOP_BY_HOP and name.lower() not in _PRIVATE}
    try:
        upstream = await client.request(
            request.method,
            f"{base_url}/api/v1/{path}",
            params=list(request.query_params.multi_items()),
            content=body,
            headers=headers,
        )
    except httpx2.HTTPError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"The {component} service is not reachable") from None

    answered = _answer_project(upstream)
    if visible is not None and answered is not None and answered not in visible:
        raise auth.not_found(answered)
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        headers={name: value for name, value in upstream.headers.items() if _response_header_allowed(name)},
    )
