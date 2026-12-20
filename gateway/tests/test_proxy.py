import httpx2

from app import auth


def test_proxy_forwards_method_path_query_and_body(client, components):
    payload = {"project_id": "SYN", "stories": [{"story_id": "S-9", "user_story": "As a tutor..."}]}
    response = client.post("/api/v1/traceability/coverage?verbose=1", json=payload)
    assert response.status_code == 200
    assert response.json()["items"][0]["story_id"] == "S-9"
    forwarded = components.requests["traceability"][-1]
    assert forwarded.method == "POST"
    assert forwarded.url.path == "/api/v1/coverage"
    assert forwarded.url.params["verbose"] == "1"


def test_story_refinement_ai_requests_get_the_long_inference_timeout(client, components):
    response = client.post(
        "/api/v1/story-refinement/ai/generate-context",
        json={"project_id": "SYN"},
    )

    assert response.status_code == 404
    forwarded = components.requests["story-refinement"][-1]
    assert forwarded.extensions["timeout"]["read"] == 190.0


def test_story_refinement_ai_requests_still_require_project_membership(client, components, monkeypatch):
    monkeypatch.setattr(auth, "visible_projects", lambda *_args: {"AUTHORIZED"})
    response = client.post(
        "/api/v1/story-refinement/ai/generate-context",
        json={"project_id": "NOT-AUTHORIZED"},
    )

    assert response.status_code == 404
    assert components.requests["story-refinement"] == []


def test_story_refinement_requirement_list_is_limited_to_visible_projects(client, components, monkeypatch):
    monkeypatch.setattr(auth, "visible_projects", lambda *_args: {"AUTHORIZED"})
    components._respond = lambda *_args: httpx2.Response(
        200,
        json=[
            {"requirement_id": "REQ-1", "project_id": "AUTHORIZED"},
            {"requirement_id": "REQ-2", "project_id": "OTHER"},
        ],
    )

    response = client.get("/api/v1/story-refinement/requirements?validation_status=validated")

    assert response.status_code == 200
    assert response.json() == [{"requirement_id": "REQ-1", "project_id": "AUTHORIZED"}]


def test_story_refinement_requirement_query_rejects_an_unavailable_project(client, components, monkeypatch):
    monkeypatch.setattr(auth, "visible_projects", lambda *_args: {"AUTHORIZED"})

    response = client.get("/api/v1/story-refinement/requirements?project_id=NOT-AUTHORIZED")

    assert response.status_code == 404
    assert components.requests["story-refinement"] == []


def test_proxy_passes_error_statuses_through(client):
    assert client.get("/api/v1/effort-estimation/does-not-exist").status_code == 404


def test_unknown_component_is_not_found(client):
    response = client.get("/api/v1/billing/invoices")
    assert response.status_code == 404
    assert "Unknown component" in response.json()["detail"]


def test_unreachable_component_is_service_unavailable(client, components):
    components.down.add("story-refinement")
    response = client.post("/api/v1/story-refinement/refine", json={})
    assert response.status_code == 503
    assert "story-refinement" in response.json()["detail"]
