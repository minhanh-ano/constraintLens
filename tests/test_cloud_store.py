"""Kiểm thử lưu dự án online + đăng nhập Google (Google được giả lập, DB là SQLite tạm)."""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from cloud_store import SessionSigner, Store, create_cloud_router, database_url_from_env


def project(name="Dự án A", tasks=1):
    return {
        "format": "constraintlens-project", "version": 1, "savedAt": "",
        "ir": {"project_name": name, "tasks": [{"id": f"T{i}", "dependencies": []} for i in range(tasks)],
               "members": [{"id": "M1", "name": "An", "avatar": {"kind": "emoji", "emoji": "🌿", "tone": 3}}]},
    }


def fake_google(credential, client_id):
    if credential == "bad-credential":
        raise ValueError("chữ ký sai")
    return {"sub": credential.removeprefix("google-"), "email": "a@example.com", "name": "An", "email_verified": True}


@pytest.fixture
def client(tmp_path):
    app = FastAPI()
    store = Store(f"sqlite:///{tmp_path / 'test.db'}")
    app.include_router(create_cloud_router(store, SessionSigner("bí mật"), "client-id", fake_google))
    return TestClient(app)


def login(client, who="google-user-1"):
    token = client.post("/api/auth/google", json={"credential": who}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_status_reports_storage_and_google(client):
    assert client.get("/api/cloud/status").json() == {"enabled": True, "storage": "sqlite", "google_client_id": "client-id"}


def test_share_link_round_trip_without_login(client):
    created = client.post("/api/projects", json={"project": project()})
    assert created.status_code == 201
    info = created.json()
    loaded = client.get(f"/api/projects/{info['id']}").json()
    assert loaded["project"]["ir"]["members"][0]["avatar"]["emoji"] == "🌿"
    saved = client.put(f"/api/projects/{info['id']}", json={"project": project("Đổi tên"), "base_version": 1}).json()
    assert saved["version"] == 2
    assert client.get(f"/api/projects/{info['id']}").json()["project"]["ir"]["project_name"] == "Đổi tên"


def test_stale_save_is_rejected_unless_forced(client):
    project_id = client.post("/api/projects", json={"project": project()}).json()["id"]
    client.put(f"/api/projects/{project_id}", json={"project": project("B"), "base_version": 1})
    stale = client.put(f"/api/projects/{project_id}", json={"project": project("C"), "base_version": 1})
    assert stale.status_code == 409
    forced = client.put(f"/api/projects/{project_id}", json={"project": project("C"), "base_version": 1, "force": True})
    assert forced.json()["version"] == 3


def test_rejects_non_project_and_unknown_id(client):
    assert client.post("/api/projects", json={"project": {"format": "khác"}}).status_code == 422
    assert client.get("/api/projects/khongco").status_code == 404


def test_google_login_lists_only_my_projects(client):
    me = login(client)
    other = login(client, "google-user-2")
    mine = client.post("/api/projects", json={"project": project("Của tôi", 3)}, headers=me).json()
    assert mine["owned"] is True
    client.post("/api/projects", json={"project": project("Của bạn khác")}, headers=other)
    listed = client.get("/api/projects", headers=me).json()
    assert [(row["name"], row["tasks"], row["members"]) for row in listed] == [("Của tôi", 3, 1)]
    assert client.get("/api/auth/me", headers=me).json()["name"] == "An"


def test_anonymous_project_is_claimed_by_first_logged_in_save(client):
    project_id = client.post("/api/projects", json={"project": project()}).json()["id"]
    me = login(client)
    client.put(f"/api/projects/{project_id}", json={"project": project(), "base_version": 1}, headers=me)
    assert [row["id"] for row in client.get("/api/projects", headers=me).json()] == [project_id]


def test_only_owner_can_delete(client):
    me, other = login(client), login(client, "google-user-2")
    project_id = client.post("/api/projects", json={"project": project()}, headers=me).json()["id"]
    assert client.delete(f"/api/projects/{project_id}", headers=other).status_code == 403
    assert client.delete(f"/api/projects/{project_id}", headers=me).status_code == 204
    assert client.get(f"/api/projects/{project_id}").status_code == 404


def test_bad_google_credential_and_bad_session(client):
    assert client.post("/api/auth/google", json={"credential": "bad-credential"}).status_code == 401
    assert client.get("/api/projects", headers={"Authorization": "Bearer gia.mao"}).status_code == 401


def test_session_tokens_expire_and_resist_tampering():
    signer = SessionSigner("k")
    token = signer.issue(7, now=1000)
    assert signer.read(token, now=2000) == 7
    assert signer.read(token, now=1000 + 31 * 86400) is None
    assert SessionSigner("khác").read(token, now=2000) is None


def test_database_url_choice():
    assert database_url_from_env({"DATABASE_URL": "postgres://u:p@h/db"}) == "postgresql+psycopg://u:p@h/db"
    assert database_url_from_env({"DATABASE_URL": "postgresql://u:p@h/db?sslmode=require"}).startswith("postgresql+psycopg://")
    assert database_url_from_env({"RENDER": "true"}) is None  # Render chưa có Neon: tắt, không lưu vào ổ đĩa tạm
    assert database_url_from_env({}) == "sqlite:///constraintlens.db"


def test_disabled_store_answers_503(tmp_path):
    app = FastAPI()
    app.include_router(create_cloud_router(Store(None), SessionSigner(None), "client-id"))
    client = TestClient(app)
    assert client.get("/api/cloud/status").json() == {"enabled": False, "storage": None, "google_client_id": None}
    assert client.post("/api/projects", json={"project": project()}).status_code == 503
