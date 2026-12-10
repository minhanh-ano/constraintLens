"""
Lưu dự án lên mạng (mức 1: chia sẻ bằng link) và đăng nhập Google (tuỳ chọn).

- Có DATABASE_URL (PostgreSQL trên Neon): lưu thật, dữ liệu còn sau khi máy chủ khởi động lại.
- Không có DATABASE_URL khi chạy trên máy cá nhân: dùng file SQLite `constraintlens.db`.
- Không có DATABASE_URL khi chạy trên Render: TẮT lưu online (ổ đĩa Render bị xoá mỗi lần
  deploy, lưu vào đó sẽ mất dữ liệu). Giao diện tự rơi về lưu trong trình duyệt.

Dự án được lưu nguyên văn dưới dạng JSON đúng định dạng file "Xuất file"
(frontend/src/persistence.ts), cột JSONB trên PostgreSQL.

Đăng nhập Google chỉ bật khi có GOOGLE_CLIENT_ID. Máy chủ kiểm tra ID token Google,
rồi cấp phiên đăng nhập riêng (ký HMAC bằng SESSION_SECRET), gửi qua header Authorization.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, create_engine, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

PROJECT_FORMAT = "constraintlens-project"
PROJECT_VERSION = 1
MAX_PROJECT_BYTES = 1_500_000  # đủ cho vài trăm việc + ảnh avatar nhỏ đã nén
SESSION_DAYS = 30
ID_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"  # bỏ các ký tự dễ nhầm (l, o, 0, 1)


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


JsonType = JSON().with_variant(JSONB(), "postgresql")


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    google_sub: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(320), default="")
    name: Mapped[str] = mapped_column(String(200), default="")
    picture: Mapped[str] = mapped_column(String(1000), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class CloudProject(Base):
    __tablename__ = "projects"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    owner_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(200), default="")
    data: Mapped[dict] = mapped_column(JsonType)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# =============================================================================
# KẾT NỐI DATABASE
# =============================================================================
def database_url_from_env(env: Optional[dict[str, str]] = None) -> Optional[str]:
    env = dict(os.environ) if env is None else env
    url = env.get("DATABASE_URL", "").strip()
    if url:
        # Neon/Render đưa dạng postgres:// hoặc postgresql://; SQLAlchemy cần chỉ rõ driver psycopg.
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url
    if env.get("RENDER"):
        return None
    return "sqlite:///" + env.get("CONSTRAINTLENS_SQLITE_PATH", "constraintlens.db")


class Store:
    def __init__(self, url: Optional[str]):
        self.url = url
        self.engine: Optional[Engine] = None
        self._sessions: Optional[sessionmaker[Session]] = None
        self.error: Optional[str] = None
        if url:
            try:
                kwargs: dict[str, Any] = {"pool_pre_ping": True}
                if url.startswith("sqlite"):
                    kwargs["connect_args"] = {"check_same_thread": False}
                self.engine = create_engine(url, **kwargs)
                Base.metadata.create_all(self.engine)
                self._sessions = sessionmaker(self.engine, expire_on_commit=False)
            except Exception as error:  # noqa: BLE001 - DB hỏng không được làm sập cả API lập lịch
                self.engine = None
                self.error = type(error).__name__
                print(f"[cloud] Không kết nối được database: {type(error).__name__}")

    @property
    def enabled(self) -> bool:
        return self._sessions is not None

    @property
    def kind(self) -> Optional[str]:
        if not self.enabled or not self.url:
            return None
        return "postgres" if self.url.startswith("postgresql") else "sqlite"

    def session(self) -> Session:
        if not self._sessions:
            raise HTTPException(503, "Chưa bật lưu online. Dự án vẫn được lưu trên trình duyệt này.")
        return self._sessions()


# =============================================================================
# PHIÊN ĐĂNG NHẬP (token ký HMAC, không cần thư viện JWT)
# =============================================================================
def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class SessionSigner:
    def __init__(self, secret: Optional[str]):
        # Thiếu SESSION_SECRET: dùng khoá ngẫu nhiên, phiên hết hạn khi máy chủ khởi động lại.
        self.secret = (secret or secrets.token_hex(32)).encode()

    def issue(self, user_id: int, now: Optional[float] = None) -> str:
        payload = _b64(json.dumps({"uid": user_id, "exp": int((now or time.time()) + SESSION_DAYS * 86400)}).encode())
        signature = _b64(hmac.new(self.secret, payload.encode(), hashlib.sha256).digest())
        return f"{payload}.{signature}"

    def read(self, token: str, now: Optional[float] = None) -> Optional[int]:
        try:
            payload, signature = token.split(".", 1)
            expected = _b64(hmac.new(self.secret, payload.encode(), hashlib.sha256).digest())
            if not hmac.compare_digest(signature, expected):
                return None
            data = json.loads(_unb64(payload))
            if data["exp"] < (now or time.time()):
                return None
            return int(data["uid"])
        except (ValueError, KeyError, TypeError, json.JSONDecodeError):
            return None


def verify_google_credential(credential: str, client_id: str) -> dict[str, Any]:
    """Kiểm tra ID token do nút "Đăng nhập bằng Google" trả về (chữ ký, hạn, đúng client)."""
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token

    return id_token.verify_oauth2_token(credential, google_requests.Request(), client_id)


# =============================================================================
# HỢP ĐỒNG API
# =============================================================================
class CloudStatus(BaseModel):
    enabled: bool
    storage: Optional[str] = None
    google_client_id: Optional[str] = None


class GoogleLogin(BaseModel):
    credential: str = Field(min_length=10, max_length=8000)


class CloudUser(BaseModel):
    id: int
    email: str
    name: str
    picture: str


class LoginResult(BaseModel):
    token: str
    user: CloudUser


class SaveProjectRequest(BaseModel):
    project: dict[str, Any]
    base_version: Optional[int] = Field(default=None, description="Phiên bản đã mở; khác bản trên máy chủ thì báo xung đột")
    force: bool = False


class SavedInfo(BaseModel):
    id: str
    version: int
    updated_at: datetime
    owned: bool = False


class LoadedProject(SavedInfo):
    project: dict[str, Any]


class ProjectSummary(BaseModel):
    id: str
    name: str
    updated_at: datetime
    tasks: int
    members: int


def check_project(project: dict[str, Any]) -> str:
    """Kiểm tra tối thiểu giống parseSnapshot ở frontend; trả về tên dự án."""
    if project.get("format") != PROJECT_FORMAT or project.get("version") != PROJECT_VERSION:
        raise HTTPException(422, "Dữ liệu gửi lên không phải dự án ConstraintLens.")
    ir = project.get("ir")
    if not isinstance(ir, dict) or not isinstance(ir.get("project_name"), str) or not isinstance(ir.get("tasks"), list):
        raise HTTPException(422, "Danh sách công việc của dự án bị thiếu hoặc sai cấu trúc.")
    size = len(json.dumps(project, ensure_ascii=False).encode())
    if size > MAX_PROJECT_BYTES:
        raise HTTPException(413, "Dự án quá lớn để lưu online (thường do ảnh nền tự tải lên). Hãy bỏ ảnh nền rồi thử lại.")
    return ir["project_name"][:200]


def new_project_id() -> str:
    return "".join(secrets.choice(ID_ALPHABET) for _ in range(10))


# =============================================================================
# ROUTER
# =============================================================================
def create_cloud_router(
    store: Store,
    signer: SessionSigner,
    google_client_id: Optional[str],
    verify_google: Callable[[str, str], dict[str, Any]] = verify_google_credential,
) -> APIRouter:
    router = APIRouter(tags=["Lưu online"])

    def current_user(authorization: Optional[str] = Header(default=None)) -> Optional[int]:
        if not authorization or not authorization.lower().startswith("bearer "):
            return None
        return signer.read(authorization[7:].strip())

    def require_user(user_id: Optional[int] = Depends(current_user)) -> int:
        if user_id is None:
            raise HTTPException(401, "Bạn cần đăng nhập lại.")
        return user_id

    def to_user(user: User) -> CloudUser:
        return CloudUser(id=user.id, email=user.email, name=user.name, picture=user.picture)

    @router.get("/api/cloud/status", response_model=CloudStatus)
    def status() -> CloudStatus:
        return CloudStatus(enabled=store.enabled, storage=store.kind,
                           google_client_id=google_client_id if store.enabled else None)

    @router.post("/api/auth/google", response_model=LoginResult)
    def login(request: GoogleLogin) -> LoginResult:
        if not google_client_id:
            raise HTTPException(503, "Chưa bật đăng nhập Google trên máy chủ.")
        try:
            info = verify_google(request.credential, google_client_id)
        except Exception:  # noqa: BLE001
            raise HTTPException(401, "Google chưa xác nhận được tài khoản. Hãy thử đăng nhập lại.")
        if not info.get("sub") or info.get("email_verified") is False:
            raise HTTPException(401, "Tài khoản Google chưa xác minh email.")
        with store.session() as db:
            user = db.scalar(select(User).where(User.google_sub == str(info["sub"])))
            if user is None:
                user = User(google_sub=str(info["sub"]))
                db.add(user)
            user.email = str(info.get("email", ""))[:320]
            user.name = str(info.get("name") or info.get("email", ""))[:200]
            user.picture = str(info.get("picture", ""))[:1000]
            db.commit()
            return LoginResult(token=signer.issue(user.id), user=to_user(user))

    @router.get("/api/auth/me", response_model=CloudUser)
    def me(user_id: int = Depends(require_user)) -> CloudUser:
        with store.session() as db:
            user = db.get(User, user_id)
            if user is None:
                raise HTTPException(401, "Bạn cần đăng nhập lại.")
            return to_user(user)

    @router.get("/api/projects", response_model=list[ProjectSummary])
    def my_projects(user_id: int = Depends(require_user)) -> list[ProjectSummary]:
        with store.session() as db:
            rows = db.scalars(select(CloudProject).where(CloudProject.owner_id == user_id)
                              .order_by(CloudProject.updated_at.desc()).limit(100)).all()
            return [ProjectSummary(id=row.id, name=row.name, updated_at=row.updated_at,
                                   tasks=len(row.data.get("ir", {}).get("tasks", [])),
                                   members=len(row.data.get("ir", {}).get("members") or [])) for row in rows]

    @router.post("/api/projects", response_model=SavedInfo, status_code=201)
    def create(request: SaveProjectRequest, user_id: Optional[int] = Depends(current_user)) -> SavedInfo:
        name = check_project(request.project)
        with store.session() as db:
            project_id = new_project_id()
            while db.get(CloudProject, project_id) is not None:
                project_id = new_project_id()
            row = CloudProject(id=project_id, owner_id=user_id, name=name, data=request.project, version=1)
            db.add(row)
            db.commit()
            return SavedInfo(id=row.id, version=row.version, updated_at=row.updated_at, owned=user_id is not None)

    @router.get("/api/projects/{project_id}", response_model=LoadedProject)
    def load(project_id: str, user_id: Optional[int] = Depends(current_user)) -> LoadedProject:
        with store.session() as db:
            row = db.get(CloudProject, project_id)
            if row is None:
                raise HTTPException(404, "Không tìm thấy dự án. Link có thể bị gõ sai hoặc dự án đã bị xoá.")
            return LoadedProject(id=row.id, version=row.version, updated_at=row.updated_at,
                                 owned=user_id is not None and row.owner_id == user_id, project=row.data)

    @router.put("/api/projects/{project_id}", response_model=SavedInfo)
    def save(project_id: str, request: SaveProjectRequest, user_id: Optional[int] = Depends(current_user)) -> SavedInfo:
        name = check_project(request.project)
        with store.session() as db:
            row = db.get(CloudProject, project_id, with_for_update=True)
            if row is None:
                raise HTTPException(404, "Không tìm thấy dự án. Link có thể bị gõ sai hoặc dự án đã bị xoá.")
            if not request.force and request.base_version is not None and request.base_version != row.version:
                raise HTTPException(409, "Có người vừa lưu bản mới hơn của dự án này.")
            row.data = request.project
            row.name = name
            row.version += 1
            row.updated_at = _now()
            if row.owner_id is None and user_id is not None:
                row.owner_id = user_id  # người đăng nhập đầu tiên lưu dự án chưa có chủ sẽ thấy nó trong "Dự án của tôi"
            db.commit()
            return SavedInfo(id=row.id, version=row.version, updated_at=row.updated_at,
                             owned=user_id is not None and row.owner_id == user_id)

    @router.delete("/api/projects/{project_id}", status_code=204)
    def delete(project_id: str, user_id: int = Depends(require_user)) -> None:
        with store.session() as db:
            row = db.get(CloudProject, project_id)
            if row is None:
                return None
            if row.owner_id != user_id:
                raise HTTPException(403, "Chỉ người tạo dự án mới xoá được.")
            db.delete(row)
            db.commit()
        return None

    return router


def create_cloud_router_from_env() -> APIRouter:
    google_client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip() or None
    return create_cloud_router(Store(database_url_from_env()), SessionSigner(os.getenv("SESSION_SECRET")), google_client_id)
