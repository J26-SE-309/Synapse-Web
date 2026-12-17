"""Sign-in and project access (NFR5): accounts, sessions, and no data across projects."""

import asyncio
import re
import time

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app import auth, mailer, tables
from app.api.v1 import accounts
from app.config import get_settings
from app.http import ServiceKeys
from app.main import create_app


@pytest.fixture
def app(client, database):
    """The app without the test administrator: every request signs in for real."""
    client.app.dependency_overrides.pop(auth.current_user)
    with database.begin() as connection:
        connection.execute(delete(tables.User))
    return client.app


def signed_in(app, email: str, name: str = "Someone", password: str = "correct horse") -> TestClient:
    person = TestClient(app)
    response = person.post("/api/v1/auth/register", json={"email": email, "name": name, "password": password})
    assert response.status_code == 201, response.text
    return person


def test_the_first_account_is_the_administrator_and_sessions_come_and_go(app):
    first, second = signed_in(app, "ama@example.org"), signed_in(app, "lakviru@example.org")
    assert first.get("/api/v1/auth/me").json()["is_admin"] and not second.get("/api/v1/auth/me").json()["is_admin"]
    stranger = TestClient(app)
    assert stranger.get("/api/v1/projects").status_code == 401  # nothing without signing in
    assert stranger.get("/health").status_code == 200
    wrong = stranger.post("/api/v1/auth/login", json={"email": "ama@example.org", "password": "guess"})
    assert wrong.status_code == 401
    right = stranger.post("/api/v1/auth/login", json={"email": "AMA@example.org ", "password": "correct horse"})
    assert right.status_code == 200 and "httponly" in right.headers["set-cookie"].lower()
    assert stranger.get("/api/v1/auth/me").json()["email"] == "ama@example.org"
    assert stranger.post("/api/v1/auth/logout").status_code == 204
    assert stranger.get("/api/v1/auth/me").status_code == 401
    again = {"email": "ama@example.org", "name": "Again", "password": "another one"}
    assert TestClient(app).post("/api/v1/auth/register", json=again).status_code == 409


def test_a_forged_or_expired_session_is_refused(app):
    person = signed_in(app, "sathmi@example.org")
    token = person.cookies.get(auth.COOKIE)
    user_id, expires, signature = token.split(".")
    # a fresh client carrying only the forged cookie (setting it again on the same client adds a second cookie
    # beside the genuine one in newer httpx2, and the genuine one would be read)
    forger = TestClient(app)
    forger.cookies.set(auth.COOKIE, f"{int(user_id) + 1}.{expires}.{signature}")  # someone else's account
    assert forger.get("/api/v1/auth/me").status_code == 401
    forger.cookies.clear()
    forger.cookies.set(auth.COOKIE, f"{user_id}.{int(expires) + 3600}.{signature}")  # a longer session
    assert forger.get("/api/v1/auth/me").status_code == 401
    assert person.get("/api/v1/auth/me").status_code == 200  # the genuine session still works
    assert auth.read_token(auth.make_token(7, now=0), now=10 * 24 * 3600) is None  # expired
    assert auth.read_token(auth.make_token(7)) == 7
    assert auth.check_password("correct horse", auth.hash_password("correct horse"))
    assert not auth.check_password("Correct horse", auth.hash_password("correct horse"))


def test_nobody_sees_another_teams_project_through_any_route(app, components):
    owner, other = signed_in(app, "admin@example.org"), signed_in(app, "nikeshala@example.org")
    assert owner.post("/api/v1/projects", json={"id": "TUTOR", "name": "Tutoring"}).status_code == 201
    assert other.post("/api/v1/projects", json={"id": "SHOP", "name": "Shop"}).status_code == 201
    assert [p["id"] for p in other.get("/api/v1/projects").json()] == ["SHOP"]
    assert sorted(p["id"] for p in owner.get("/api/v1/projects").json()) == ["SHOP", "TUTOR"]  # the administrator

    calls = len(components.requests["effort-estimation"])
    for method, path, body in [
        ("GET", "/api/v1/projects/TUTOR", None),
        ("PATCH", "/api/v1/projects/TUTOR", {"name": "Mine now"}),
        ("GET", "/api/v1/projects/TUTOR/stories", None),
        ("GET", "/api/v1/projects/TUTOR/sprints", None),
        ("GET", "/api/v1/projects/TUTOR/members", None),
        ("GET", "/api/v1/effort-estimation/projects/TUTOR/predictions", None),
        ("POST", "/api/v1/effort-estimation/estimate", {"project_id": "TUTOR", "stories": []}),
        ("POST", "/api/v1/pipeline/run", {"project_id": "TUTOR", "requirements": [{"requirement_id": "R1",
                                                                                    "text": "Book a session"}]}),
    ]:
        response = other.request(method, path, json=body)
        assert response.status_code == 404, (path, response.status_code)
        assert "TUTOR" in response.json()["detail"] and "Tutoring" not in response.text
    assert len(components.requests["effort-estimation"]) == calls  # the component was never asked
    # an answer about another team's project (one prediction) is not passed on either
    assert other.get("/api/v1/effort-estimation/predictions/TUTOR-PREDICTION").status_code == 404
    assert owner.get("/api/v1/effort-estimation/predictions/TUTOR-PREDICTION").status_code == 200


def test_owners_choose_who_else_sees_their_project(app):
    admin, owner, member = (signed_in(app, f"{name}@example.org") for name in ("admin", "owner", "member"))
    assert owner.post("/api/v1/projects", json={"id": "TUTOR", "name": "Tutoring"}).status_code == 201
    assert member.get("/api/v1/projects/TUTOR").status_code == 404
    added = owner.post("/api/v1/projects/TUTOR/members", json={"email": "member@example.org"})
    assert added.status_code == 201 and [m["role"] for m in added.json()] == ["owner", "member"]
    assert member.get("/api/v1/projects/TUTOR").status_code == 200
    assert member.post("/api/v1/projects/TUTOR/members", json={"email": "admin@example.org"}).status_code == 403
    assert owner.post("/api/v1/projects/TUTOR/members", json={"email": "nobody@example.org"}).status_code == 404
    owner_id = added.json()[0]["user_id"]
    assert owner.delete(f"/api/v1/projects/TUTOR/members/{owner_id}").status_code == 409  # its last owner
    member_id = added.json()[1]["user_id"]
    assert owner.delete(f"/api/v1/projects/TUTOR/members/{member_id}").status_code == 200
    assert member.get("/api/v1/projects/TUTOR").status_code == 404
    assert admin.get("/api/v1/projects/TUTOR/members").status_code == 200


def test_behind_the_https_proxy_the_session_cookie_is_secure(app):
    registration = {"email": "ama@example.org", "name": "Ama", "password": "correct horse"}
    plain = TestClient(app).post("/api/v1/auth/register", json=registration)
    assert "secure" not in plain.headers["set-cookie"].lower()  # plain HTTP while developing
    # deploy/Caddyfile ends TLS and says so in X-Forwarded-Proto, which uvicorn reads (FORWARDED_ALLOW_IPS)
    proxied = TestClient(ProxyHeadersMiddleware(app, trusted_hosts="*"))
    https = {"X-Forwarded-Proto": "https"}
    login = proxied.post("/api/v1/auth/login", json=registration, headers=https)
    assert login.status_code == 200 and "; secure" in login.headers["set-cookie"].lower()
    assert "; secure" in proxied.post("/api/v1/auth/logout", headers=https).headers["set-cookie"].lower()


def test_any_gateway_process_with_the_same_secret_accepts_a_session(app, monkeypatch):
    """NFR8: a session is a signed cookie, not a record in one process, so gateways scale out without sticky
    sessions as long as they share SESSION_SECRET."""
    monkeypatch.setattr(get_settings(), "session_secret", "shared-by-every-gateway-process")
    token = signed_in(app, "ama@example.org").cookies.get(auth.COOKIE)
    other = TestClient(create_app())  # another gateway, on the same database
    other.cookies.set(auth.COOKIE, token)
    assert other.get("/api/v1/auth/me").json()["email"] == "ama@example.org"
    # without SESSION_SECRET every process makes its own at start-up, and refuses the others' sessions
    monkeypatch.setattr(get_settings(), "session_secret", None)
    monkeypatch.setattr(auth, "_made_secret", None)
    assert other.get("/api/v1/auth/me").status_code == 401


def _emails(monkeypatch) -> list[tuple[str, str, str]]:
    sent = []
    monkeypatch.setattr(mailer, "send", lambda to, subject, body: sent.append((to, subject, body)) or True)
    return sent


def test_a_forgotten_password_is_reset_once_through_the_emailed_link(app, monkeypatch):
    sent = _emails(monkeypatch)
    elsewhere = signed_in(app, "ama@example.org")  # a session on another device
    stranger = TestClient(app)
    for email in ("AMA@example.org ", "nobody@example.org"):  # the same answer whether or not the account exists
        answer = stranger.post("/api/v1/auth/forgot", json={"email": email})
        assert answer.status_code == 202 and answer.json() == {"detail": accounts.FORGOT_ANSWER}
    assert [(to, subject) for to, subject, _ in sent] == [("ama@example.org", "Reset your Synapse password")]
    token = re.search(r"/reset-password#token=([\w-]+)", sent[0][2]).group(1)  # after '#': never sent to a server
    stranger.post("/api/v1/auth/forgot", json={"email": "ama@example.org"})
    assert len(sent) == 1  # at most one email a minute

    assert stranger.post("/api/v1/auth/reset", json={"token": token, "password": "short"}).status_code == 422
    time.sleep(1)  # sessions are timed in whole seconds: the other one started before the reset
    reset = stranger.post("/api/v1/auth/reset", json={"token": token, "password": "a new password"})
    assert reset.status_code == 200 and reset.json()["email"] == "ama@example.org"
    assert stranger.get("/api/v1/auth/me").status_code == 200  # signed in by the reset
    assert elsewhere.get("/api/v1/auth/me").status_code == 401  # every older session ended
    again = stranger.post("/api/v1/auth/reset", json={"token": token, "password": "yet another one"})
    assert again.status_code == 400 and again.json()["detail"] == accounts.RESET_REFUSED  # once only
    def login(password: str) -> int:
        return TestClient(app).post("/api/v1/auth/login", json={"email": "ama@example.org",
                                                                "password": password}).status_code

    assert login("correct horse") == 401 and login("a new password") == 200


def test_a_reset_link_expires_and_a_made_up_one_is_refused(app, monkeypatch):
    sent = _emails(monkeypatch)
    monkeypatch.setattr(get_settings(), "reset_minutes", 0)
    signed_in(app, "lakviru@example.org")
    stranger = TestClient(app)
    stranger.post("/api/v1/auth/forgot", json={"email": "lakviru@example.org"})
    token = re.search(r"#token=([\w-]+)", sent[0][2]).group(1)
    for attempt in (token, "x" * 43):  # expired, and never issued
        answer = stranger.post("/api/v1/auth/reset", json={"token": attempt, "password": "a new password"})
        assert answer.status_code == 400


def test_without_smtp_the_reset_email_goes_to_the_log(monkeypatch, caplog):
    monkeypatch.setattr(get_settings(), "smtp_host", None)
    with caplog.at_level("WARNING", logger="app.mailer"):
        assert mailer.send("ama@example.org", "Reset your Synapse password", "the link") is False
    assert "not sent" in caplog.text and "the link" in caplog.text


def test_new_accounts_can_be_closed_after_the_first(app, monkeypatch):
    monkeypatch.setattr(get_settings(), "allow_signup", False)
    signed_in(app, "admin@example.org")  # the administrator can always be made
    closed = TestClient(app).post("/api/v1/auth/register", json={"email": "late@example.org", "name": "Late",
                                                                 "password": "correct horse"})
    assert closed.status_code == 403


def test_only_the_gateway_holds_the_service_key_and_never_forwards_the_browsers_cookies(client, components):
    seen = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(200, json={})

    async def call(url: str):
        async with httpx2.AsyncClient(transport=httpx2.MockTransport(handler),
                                      auth=ServiceKeys({"http://effort:8004": "s3cret"})) as http:
            await http.get(url)

    asyncio.run(call("http://effort:8004/api/v1/models"))
    asyncio.run(call("http://quality:8001/api/v1/analyze"))
    assert seen[0].headers["x-service-key"] == "s3cret" and "x-service-key" not in seen[1].headers

    client.get("/api/v1/effort-estimation/models", headers={"X-Service-Key": "forged", "Cookie": "synapse_session=x"})
    forwarded = components.requests["effort-estimation"][-1]
    assert "cookie" not in forwarded.headers and forwarded.headers.get("x-service-key") != "forged"
