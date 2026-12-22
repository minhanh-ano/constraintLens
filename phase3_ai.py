"""
phase3_ai.py
------------
Giai đoạn 3 — Nâng cấp AI (Gemini kết hợp chặt với CP-SAT):
  1. AI Chia nhỏ việc lớn & Gợi ý kỹ năng (POST /api/ai/breakdown)
  2. AI Đọc tin nhắn tiến độ tiếng Việt → Bản nháp bảng Tiến độ (POST /api/ai/standup-progress)
  3. AI Hỏi "Nếu–Thì" bằng tiếng Việt → Dịch tham số & chạy CP-SAT thật (POST /api/ai/what-if-nl)
  4. AI Tạo báo cáo tuần / tóm tắt gửi nhóm từ dữ kiện CP-SAT (POST /api/ai/weekly-report)

Nguyên tắc kiến trúc:
- Đầu ra Gemini luôn là bản nháp để người dùng xem lại trước khi áp dụng.
- Mọi tính toán lịch trình, ngày kết thúc và kiểm tra hạn chót đều do CP-SAT đảm nhiệm.
- Gemini chỉ thấy bí danh "Thành viên N"; tên thật được trả lại ở máy chủ (xem privacy.py).
- Không bao giờ ghi log khóa API; luôn có bộ suy luận tiếng Việt dự phòng (rule-based)
  để kiểm thử/smoke test hoạt động ổn định mà không tiêu tốn quota Gemini.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date, timedelta
from typing import Literal, TypeVar

from pydantic import BaseModel, Field

from models import ProjectMember, SchedulingIR, Task
from phase2_cpsat import WhatIfRequest, WhatIfResponse, simulate_what_if
from privacy import member_aliases, redact, restore_names
from project_calendar import ProjectCalendar, date_at_offset, day_offset, end_of_day_boundary
from solver import CompletedTask, ScheduledTask

AI_SOURCE = Literal["gemini", "rule"]
GEMINI_PHASE3_MODELS = ("gemini-2.5-flash", "gemini-2.5-flash-lite")

_TModel = TypeVar("_TModel", bound=BaseModel)


def _norm(text: str) -> str:
    cleaned = unicodedata.normalize("NFD", text.lower().replace("đ", "d"))
    cleaned = "".join(ch for ch in cleaned if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s/+\-]", " ", cleaned)).strip()


def _fmt_vi(d: date | None) -> str:
    return d.strftime("%d/%m/%Y") if d is not None else "chưa rõ"


def _call_gemini_json(prompt: str, schema_cls: type[_TModel], api_key: str) -> _TModel | None:
    """Gọi Gemini trả về JSON theo schema Pydantic; trả về None nếu không có key hoặc gặp lỗi."""
    if not api_key or not api_key.strip():
        return None
    try:
        from google import genai
        from google.genai import types
        client = genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=20_000))
    except Exception:
        return None

    for model in GEMINI_PHASE3_MODELS:
        try:
            config = types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=schema_cls,
                temperature=0.2,
            )
            resp = client.models.generate_content(model=model, contents=prompt, config=config)
            raw = (resp.text or "").strip()
            if not raw or api_key in raw:
                continue
            return schema_cls.model_validate_json(raw)
        except Exception:
            continue
    return None


# =============================================================================
# 1. AI CHIA NHỎ VIỆC LỚN & GỢI Ý KỸ NĂNG
# =============================================================================

_SKILL_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("Design", ("thiet ke", "ui", "ux", "figma", "mockup", "wireframe", "giao dien", "logo", "layout", "design")),
    ("Frontend", ("frontend", "react", "vue", "html", "css", "web", "checkout", "trang", "client", "form", "giao dien")),
    ("Backend", ("backend", "api", "server", "auth", "database", "db", "schema", "sql", "thanh toan", "payment", "cart", "gio hang", "logic")),
    ("Testing", ("kiem thu", "test", "tich hop", "e2e", "unit test", "bug", "kiem tra")),
    ("QA", ("qa", "chat luong", "kiem duyet", "uat", "nghiep vu")),
    ("DevOps", ("deploy", "trien khai", "docker", "ci/cd", "cloud", "vercel", "render", "server", "hosting")),
]


class SubtaskDraft(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    duration: int = Field(ge=1, le=30)
    required_skills: list[str] = Field(default_factory=list)
    depends_on_previous: bool = Field(
        default=True,
        description="True nếu việc nhỏ này cần làm sau việc nhỏ đứng liền trước nó.",
    )


class TaskBreakdownRequest(BaseModel):
    task_name: str = Field(min_length=1, max_length=200)
    duration: int = Field(ge=1, le=365)
    category: str = Field(default="Coding", max_length=120)
    project_name: str = Field(default="", max_length=200)
    available_skills: list[str] = Field(default_factory=list)
    existing_task_names: list[str] = Field(default_factory=list)
    member_names: list[str] = Field(default_factory=list, max_length=100, description="Chỉ dùng để che tên, không gửi đi.")


class _GeminiBreakdownPayload(BaseModel):
    suggested_skills: list[str] = Field(default_factory=list)
    subtasks: list[SubtaskDraft] = Field(default_factory=list)
    reason: str = ""


class TaskBreakdownResponse(BaseModel):
    suggested_skills: list[str] = Field(default_factory=list)
    subtasks: list[SubtaskDraft] = Field(default_factory=list)
    reason: str = ""
    source: AI_SOURCE = "rule"


def _infer_skills_rule(task_name: str, category: str, available_skills: list[str]) -> list[str]:
    blob = _norm(f"{task_name} {category}")
    found: list[str] = []
    # Ưu tiên khớp kỹ năng đã có sẵn trong nhóm
    for sk in available_skills:
        sk_norm = _norm(sk)
        if sk_norm and sk_norm in blob and sk not in found:
            found.append(sk)
    for skill, kws in _SKILL_KEYWORDS:
        if any(kw in blob for kw in kws) and not any(s.casefold() == skill.casefold() for s in found):
            found.append(skill)
    if not found:
        cat_norm = _norm(category)
        if "design" in cat_norm or "thiet ke" in cat_norm:
            found = ["Design"]
        elif "test" in cat_norm or "qa" in cat_norm:
            found = ["Testing", "QA"]
        else:
            found = ["Backend"]
    return found[:3]


def _rule_breakdown(req: TaskBreakdownRequest) -> TaskBreakdownResponse:
    skills = _infer_skills_rule(req.task_name, req.category, req.available_skills)
    base_name = req.task_name.strip()
    total = max(2, req.duration)

    if total <= 2:
        d1, d2 = 1, max(1, total - 1)
        subtasks = [
            SubtaskDraft(name=f"Chuẩn bị & triển khai phần lõi — {base_name}", duration=d1, required_skills=skills, depends_on_previous=False),
            SubtaskDraft(name=f"Hoàn thiện & rà soát — {base_name}", duration=d2, required_skills=skills, depends_on_previous=True),
        ]
    else:
        d1 = max(1, round(total * 0.25))
        d3 = max(1, round(total * 0.25))
        d2 = max(1, total - d1 - d3)
        qa_skills = ["Testing"] if "Testing" in req.available_skills or "Testing" in skills else skills[:1]
        subtasks = [
            SubtaskDraft(name=f"Phân tích & thiết kế — {base_name}", duration=d1, required_skills=skills[:1], depends_on_previous=False),
            SubtaskDraft(name=f"Triển khai chính — {base_name}", duration=d2, required_skills=skills, depends_on_previous=True),
            SubtaskDraft(name=f"Kiểm thử & hoàn thiện — {base_name}", duration=d3, required_skills=qa_skills, depends_on_previous=True),
        ]

    return TaskBreakdownResponse(
        suggested_skills=skills,
        subtasks=subtasks,
        reason=(
            f"Đề xuất kỹ năng ({', '.join(skills)}) dựa trên tên công việc và nhóm '{req.category}', "
            f"đồng thời tách thành {len(subtasks)} việc nhỏ dễ theo dõi tiến độ hơn."
        ),
        source="rule",
    )


def breakdown_task(request: TaskBreakdownRequest, api_key: str = "") -> TaskBreakdownResponse:
    aliases = member_aliases(request.member_names)

    def hide(text: str) -> str:
        return redact(text, aliases)

    prompt = (
        "Bạn là trợ lý quản lý dự án phần mềm. Hãy gợi ý 1-3 kỹ năng phù hợp (chọn từ bộ chuẩn: "
        "Design, Frontend, Backend, Testing, QA, DevOps hoặc kỹ năng có sẵn của nhóm) và chia nhỏ công việc sau "
        "thành 2 đến 4 công việc nhỏ cụ thể bằng tiếng Việt, tổng thời lượng xấp xỉ thời lượng gốc (>= 1 ngày/việc).\n"
        f"Dự án: {hide(request.project_name) or 'Dự án nhóm'}\n"
        f"Công việc: {hide(request.task_name)}\n"
        f"Nhóm: {hide(request.category)}\n"
        f"Thời lượng hiện tại: {request.duration} ngày\n"
        f"Kỹ năng sẵn có trong nhóm: {hide(', '.join(request.available_skills)) or 'Chưa khai báo'}\n"
        f"Các công việc khác trong dự án: {hide(', '.join(request.existing_task_names[:12])) or 'Không có'}\n"
        "Trả về JSON đúng schema với tên việc ngắn gọn, thực tế và lý do ngắn gọn bằng tiếng Việt."
    )
    ai = _call_gemini_json(prompt, _GeminiBreakdownPayload, api_key)
    if ai and ai.subtasks:
        clean_skills = [s.strip() for s in ai.suggested_skills if s.strip()][:3]
        if not clean_skills:
            clean_skills = _infer_skills_rule(request.task_name, request.category, request.available_skills)
        subtasks = ai.subtasks[:4]
        subtasks[0].depends_on_previous = False
        for subtask in subtasks:
            subtask.name = restore_names(subtask.name, aliases)
        return TaskBreakdownResponse(
            suggested_skills=clean_skills,
            subtasks=subtasks,
            reason=restore_names(ai.reason.strip(), aliases) or f"AI đề xuất tách \"{request.task_name}\" thành {len(subtasks)} việc nhỏ.",
            source="gemini",
        )
    return _rule_breakdown(request)


# =============================================================================
# 2. AI ĐỌC TIN NHẮN TIẾN ĐỘ (STANDUP → BẢN NHÁP TIẾN ĐỘ)
# =============================================================================

class StandupProgressRequest(BaseModel):
    ir: SchedulingIR
    calendar: ProjectCalendar
    as_of_date: date
    note_text: str = Field(min_length=3, max_length=2000)
    locked_task_ids: list[str] = Field(default_factory=list)


class StandupTaskUpdate(BaseModel):
    task_id: str
    task_name: str
    suggested_status: Literal["To Do", "Doing", "Done"]
    actual_finish_date: date | None = None
    remaining_duration: int | None = Field(default=None, ge=1, le=365)
    confidence: Literal["high", "medium"] = "high"
    evidence: str = ""


class _GeminiStandupItem(BaseModel):
    task_id: str
    suggested_status: Literal["To Do", "Doing", "Done"]
    actual_finish_date: date | None = None
    remaining_duration: int | None = Field(default=None, ge=1, le=365)
    evidence: str = ""


class _GeminiStandupPayload(BaseModel):
    updates: list[_GeminiStandupItem] = Field(default_factory=list)
    unmatched_notes: list[str] = Field(default_factory=list)


class StandupProgressResponse(BaseModel):
    updates: list[StandupTaskUpdate] = Field(default_factory=list)
    unmatched_notes: list[str] = Field(default_factory=list)
    summary: str = ""
    source: AI_SOURCE = "rule"


def _match_task_in_clause(clause_norm: str, ir: SchedulingIR, locked: set[str]) -> Task | None:
    # 1. Khớp trực tiếp mã công việc (T1, T2...)
    for task in ir.tasks:
        if task.id in locked:
            continue
        if re.search(rf"\b{re.escape(task.id.lower())}\b", clause_norm):
            return task

    # 2. Khớp theo tên công việc (từ khóa trùng nhiều nhất)
    best_task: Task | None = None
    best_score = 0
    for task in ir.tasks:
        if task.id in locked:
            continue
        t_norm = _norm(task.name)
        if t_norm and t_norm in clause_norm:
            return task
        tokens = [tok for tok in t_norm.split() if len(tok) >= 2]
        hits = sum(1 for tok in tokens if re.search(rf"\b{re.escape(tok)}\b", clause_norm))
        if hits >= 2 or (hits == 1 and len(tokens) == 1):
            if hits > best_score:
                best_score = hits
                best_task = task
    if best_task is not None:
        return best_task

    # 3. Khớp theo tên thành viên nếu thành viên đó chỉ có 1 việc chưa xong
    member_by_name = [m for m in ir.members if re.search(rf"\b{re.escape(_norm(m.name))}\b", clause_norm)]
    if len(member_by_name) == 1:
        mid = member_by_name[0].id
        open_tasks = [t for t in ir.tasks if t.id not in locked and t.status != "Done" and mid in t.effective_assignee_ids()]
        if len(open_tasks) == 1:
            return open_tasks[0]
    return None


def _extract_date_from_clause(clause_raw: str, clause_norm: str, start_date: date, as_of: date) -> date:
    if "hom qua" in clause_norm:
        candidate = as_of - timedelta(days=1)
        return max(start_date, min(as_of, candidate))
    if "hom kia" in clause_norm:
        candidate = as_of - timedelta(days=2)
        return max(start_date, min(as_of, candidate))
    if "hom nay" in clause_norm:
        return max(start_date, as_of)

    m = re.search(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{4}))?\b", clause_raw)
    if m:
        d_val, m_val = int(m.group(1)), int(m.group(2))
        y_val = int(m.group(3)) if m.group(3) else as_of.year
        try:
            parsed = date(y_val, m_val, d_val)
            return max(start_date, min(as_of, parsed))
        except ValueError:
            pass
    return max(start_date, as_of)


def _rule_standup_progress(req: StandupProgressRequest) -> StandupProgressResponse:
    locked = set(req.locked_task_ids)
    clauses = [c.strip() for c in re.split(r"[\n.;]+|,\s*(?=[A-ZÀ-Ỹa-zà-ỹ])", req.note_text) if c.strip()]
    updates_by_id: dict[str, StandupTaskUpdate] = {}
    unmatched: list[str] = []

    for clause in clauses:
        cn = _norm(clause)
        task = _match_task_in_clause(cn, req.ir, locked)
        if task is None:
            if len(clause) >= 4:
                unmatched.append(clause)
            continue

        is_done = bool(re.search(r"\b(da xong|xong roi|xong|hoan thanh|done|finish)\b", cn)) and not bool(
            re.search(r"\b(chua xong|chua hoan thanh|con|them)\b", cn)
        )
        rem_match = re.search(r"(?:con|them|khoang|can)\s*(?:khoang\s*)?(\d+)\s*(?:ngay|n\b)", cn)
        is_doing = bool(rem_match) or bool(re.search(r"\b(dang lam|bat dau|doing|trien khai|chua xong)\b", cn))

        if is_done:
            finish_dt = _extract_date_from_clause(clause, cn, req.calendar.project_start_date, req.as_of_date)
            updates_by_id[task.id] = StandupTaskUpdate(
                task_id=task.id,
                task_name=task.name,
                suggested_status="Done",
                actual_finish_date=finish_dt,
                remaining_duration=None,
                confidence="high",
                evidence=clause,
            )
        elif is_doing:
            rem_days = max(1, int(rem_match.group(1))) if rem_match else max(1, task.duration)
            updates_by_id[task.id] = StandupTaskUpdate(
                task_id=task.id,
                task_name=task.name,
                suggested_status="Doing",
                actual_finish_date=None,
                remaining_duration=rem_days,
                confidence="high" if rem_match else "medium",
                evidence=clause,
            )
        else:
            unmatched.append(clause)

    updates = list(updates_by_id.values())
    summary = (
        f"Đã nhận diện {len(updates)} cập nhật tiến độ từ ghi chú (hãy kiểm tra lại trước khi áp dụng)."
        if updates
        else "Chưa nhận diện được công việc nào từ ghi chú. Hãy ghi kèm mã việc (VD: T1, T2) hoặc tên việc rõ hơn."
    )
    return StandupProgressResponse(updates=updates, unmatched_notes=unmatched, summary=summary, source="rule")


def parse_standup_progress(request: StandupProgressRequest, api_key: str = "") -> StandupProgressResponse:
    locked = set(request.locked_task_ids)
    task_map = {t.id: t for t in request.ir.tasks}
    aliases = member_aliases(m.name for m in request.ir.members)
    member_map = {m.id: redact(m.name, aliases, typed_by_user=False) for m in request.ir.members}
    task_lines = "\n".join(
        f"- {t.id}: {redact(t.name, aliases, typed_by_user=False)} (gốc {t.duration} ngày, phụ trách: {', '.join(member_map.get(mid, mid) for mid in t.effective_assignee_ids()) or 'chưa gán'}, trạng thái: {t.status})"
        for t in request.ir.tasks
        if t.id not in locked
    )
    prompt = (
        "Bạn là trợ lý trích xuất tiến độ dự án từ tin nhắn standup tiếng Việt.\n"
        f"Ngày bắt đầu dự án: {request.calendar.project_start_date.isoformat()}\n"
        f"Ngày báo cáo (hôm nay): {request.as_of_date.isoformat()}\n"
        f"Danh sách công việc có thể cập nhật:\n{task_lines}\n\n"
        f"Ghi chú người dùng:\n{redact(request.note_text, aliases)}\n\n"
        "Hãy trích xuất các cập nhật chắc chắn thành JSON:\n"
        "- Nếu đã xong: suggested_status='Done' và actual_finish_date (trong khoảng [ngày bắt đầu, ngày báo cáo]).\n"
        "- Nếu đang làm: suggested_status='Doing' và remaining_duration (số nguyên >= 1).\n"
        "- Chỉ dùng task_id có trong danh sách trên. Mọi ý không rõ đưa vào unmatched_notes."
    )
    ai = _call_gemini_json(prompt, _GeminiStandupPayload, api_key)
    if ai and (ai.updates or ai.unmatched_notes):
        valid_updates: list[StandupTaskUpdate] = []
        seen: set[str] = set()
        for item in ai.updates:
            if item.task_id in seen or item.task_id in locked or item.task_id not in task_map:
                continue
            task = task_map[item.task_id]
            seen.add(item.task_id)
            if item.suggested_status == "Done":
                dt = item.actual_finish_date or request.as_of_date
                dt = max(request.calendar.project_start_date, min(request.as_of_date, dt))
                valid_updates.append(StandupTaskUpdate(
                    task_id=task.id, task_name=task.name, suggested_status="Done",
                    actual_finish_date=dt, remaining_duration=None, confidence="high",
                    evidence=restore_names(item.evidence.strip(), aliases) or request.note_text[:120],
                ))
            elif item.suggested_status == "Doing":
                rem = max(1, item.remaining_duration or task.duration)
                valid_updates.append(StandupTaskUpdate(
                    task_id=task.id, task_name=task.name, suggested_status="Doing",
                    actual_finish_date=None, remaining_duration=rem, confidence="high",
                    evidence=restore_names(item.evidence.strip(), aliases) or request.note_text[:120],
                ))
        if valid_updates:
            return StandupProgressResponse(
                updates=valid_updates,
                unmatched_notes=[restore_names(n.strip(), aliases) for n in ai.unmatched_notes if n.strip()],
                summary=f"AI đã đọc được {len(valid_updates)} cập nhật tiến độ (xem lại rồi bấm áp dụng).",
                source="gemini",
            )
    return _rule_standup_progress(request)


# =============================================================================
# 3. AI HỎI "NẾU–THÌ" BẰNG NGÔN NGỮ TỰ NHIÊN → CHẠY CP-SAT THẬT
# =============================================================================

class WhatIfNLRequest(BaseModel):
    ir: SchedulingIR
    calendar: ProjectCalendar
    question: str = Field(min_length=3, max_length=600)
    time_limit_sec: float = Field(default=6.0, gt=0, le=20.0)


class _WhatIfSpec(BaseModel):
    extra_member_count: int = Field(default=0, ge=0, le=3)
    extra_member_skills: list[str] = Field(default_factory=list)
    duration_deltas: dict[str, int] = Field(default_factory=dict)
    dropped_task_ids: list[str] = Field(default_factory=list)
    exclude_weekends: bool | None = None


class WhatIfNLResponse(BaseModel):
    question: str
    interpreted_changes: list[str] = Field(default_factory=list)
    explanation: str = ""
    simulation: WhatIfResponse
    source: AI_SOURCE = "rule"


def _parse_what_if_rule(question: str, ir: SchedulingIR) -> _WhatIfSpec:
    qn = _norm(question)
    spec = _WhatIfSpec()

    # 1. Thêm thành viên mới
    m_add = re.search(r"(?:them|bo sung|\+)\s*(\d+)\s*(?:ban|nguoi|thanh vien|dev|lap trinh vien|member)", qn)
    if m_add:
        spec.extra_member_count = max(0, min(3, int(m_add.group(1))))
    elif re.search(r"\b(them nguoi|them ban|them thanh vien|tuyen them)\b", qn):
        spec.extra_member_count = 1

    # Kỹ năng kèm theo nếu có
    if spec.extra_member_count > 0:
        for skill, kws in _SKILL_KEYWORDS:
            if any(re.search(rf"\b{re.escape(kw)}\b", qn) for kw in kws):
                spec.extra_member_skills.append(skill)

    # 2. Bật/tắt làm cuối tuần
    if re.search(r"\b(lam ca cuoi tuan|lam cuoi tuan|lam t7|lam thu 7|bo nghi cuoi tuan|khong nghi cuoi tuan)\b", qn):
        spec.exclude_weekends = False
    elif re.search(r"\b(nghi cuoi tuan|nghi t7|nghi thu 7|khong lam cuoi tuan)\b", qn):
        spec.exclude_weekends = True

    # 3. Tách câu hỏi theo mệnh đề để bắt thay đổi thời lượng hoặc bỏ việc
    clauses = [c.strip() for c in re.split(r"(?:\bva\b|\bhoac\b|[,.+;])+", qn) if c.strip()]
    for clause in clauses:
        task = _match_task_in_clause(clause, ir, set())
        if task is None:
            continue
        if re.search(r"\b(bo|cat bo|cat|loai bo|khong lam|drop)\b", clause) and not re.search(r"\bngay\b", clause):
            if task.id not in spec.dropped_task_ids:
                spec.dropped_task_ids.append(task.id)
            continue

        days_match = re.search(r"([+-])?\s*(\d+)\s*(?:ngay|n\b)", clause)
        if days_match:
            sign, num = days_match.group(1), max(1, min(14, int(days_match.group(2))))
            is_dec = sign == "-" or bool(re.search(r"\b(giam|rut ngan|bot|nhanh hon)\b", clause))
            is_inc = sign == "+" or bool(re.search(r"\b(tang|cham|keo dai|dai them|them)\b", clause))
            if is_dec:
                spec.duration_deltas[task.id] = -num
            elif is_inc:
                spec.duration_deltas[task.id] = num

    return spec


def run_what_if_nl(request: WhatIfNLRequest, api_key: str = "") -> WhatIfNLResponse:
    ir = request.ir
    task_map = {t.id: t for t in ir.tasks}
    aliases = member_aliases(m.name for m in ir.members)
    task_list = "\n".join(f"- {t.id}: {redact(t.name, aliases, typed_by_user=False)} ({t.duration} ngày)" for t in ir.tasks)
    prompt = (
        "Bạn là bộ dịch câu hỏi giả định (What-If) tiếng Việt sang tham số cho bộ giải lập lịch CP-SAT.\n"
        f"Các công việc hiện có:\n{task_list}\n"
        f"Hiện tại đang {'nghỉ cuối tuần (T7/CN)' if ir.work_calendar.exclude_weekends else 'làm cả T7/CN'}.\n"
        f"Câu hỏi của người dùng: \"{redact(request.question, aliases)}\"\n\n"
        "Trả về JSON đúng schema:\n"
        "- extra_member_count: số người thêm (0..3)\n"
        "- extra_member_skills: kỹ năng của người thêm nếu được nhắc tới (VD: ['Backend'])\n"
        "- duration_deltas: map {task_id: số_ngày_thay_đổi} (âm là rút ngắn, dương là kéo dài)\n"
        "- dropped_task_ids: danh sách task_id bỏ bớt nếu có\n"
        "- exclude_weekends: true nếu đổi sang nghỉ T7/CN, false nếu đổi sang làm cả T7/CN, null nếu giữ nguyên."
    )
    source: AI_SOURCE = "rule"
    ai_spec = _call_gemini_json(prompt, _WhatIfSpec, api_key)
    if ai_spec is not None and (
        ai_spec.extra_member_count > 0
        or ai_spec.duration_deltas
        or ai_spec.dropped_task_ids
        or ai_spec.exclude_weekends is not None
    ):
        spec = _WhatIfSpec(
            extra_member_count=min(3, max(0, ai_spec.extra_member_count)),
            extra_member_skills=[s.strip() for s in ai_spec.extra_member_skills if s.strip()][:3],
            duration_deltas={tid: max(-14, min(14, d)) for tid, d in ai_spec.duration_deltas.items() if tid in task_map and d != 0},
            dropped_task_ids=[tid for tid in ai_spec.dropped_task_ids if tid in task_map],
            exclude_weekends=ai_spec.exclude_weekends,
        )
        source = "gemini"
    else:
        spec = _parse_what_if_rule(request.question, ir)

    # Xây dựng yêu cầu WhatIfRequest thật và chạy CP-SAT
    all_project_skills = list(dict.fromkeys(
        spec.extra_member_skills or [sk for t in ir.tasks for sk in t.required_skills]
    ))
    existing_count = len(ir.members)
    extra_members = [
        ProjectMember(
            id=f"sim-ai-{idx + 1}",
            name=f"Thành viên giả định #{existing_count + idx + 1}",
            skills=all_project_skills,
        )
        for idx in range(spec.extra_member_count)
    ]

    interpreted: list[str] = []
    if extra_members:
        sk_text = f" (kỹ năng: {', '.join(spec.extra_member_skills)})" if spec.extra_member_skills else ""
        interpreted.append(f"Thêm +{len(extra_members)} thành viên hỗ trợ{sk_text} và để CP-SAT tự phân bổ lại.")
    for tid, delta in spec.duration_deltas.items():
        tname = task_map[tid].name
        interpreted.append(f"{'Rút ngắn' if delta < 0 else 'Kéo dài'} {tid} ({tname}) {abs(delta)} ngày.")
    for tid in spec.dropped_task_ids:
        interpreted.append(f"Cắt bỏ bớt công việc {tid} ({task_map[tid].name}).")
    if spec.exclude_weekends is True:
        interpreted.append("Đổi quy tắc lịch sang nghỉ Thứ 7 và Chủ nhật.")
    elif spec.exclude_weekends is False:
        interpreted.append("Đổi quy tắc lịch sang làm cả Thứ 7 và Chủ nhật.")

    sim = simulate_what_if(WhatIfRequest(
        ir=ir,
        calendar=request.calendar,
        extra_members=extra_members,
        duration_deltas=spec.duration_deltas,
        dropped_task_ids=spec.dropped_task_ids,
        exclude_weekends=spec.exclude_weekends,
        auto_assign_extra=True,
        time_limit_sec=request.time_limit_sec,
    ))

    if not interpreted:
        explanation = (
            "Chưa nhận ra thay đổi cụ thể trong câu hỏi nên máy giữ nguyên cấu hình hiện tại. "
            "Ví dụ bạn có thể hỏi: \"Nếu thêm 1 bạn Backend thì xong ngày nào?\" hoặc \"Nếu rút ngắn T3 2 ngày và làm cả cuối tuần thì có kịp hạn không?\"."
        )
    elif sim.simulated_calendar.final_work_date is None:
        explanation = sim.summary
    else:
        deadline = request.calendar.target_deadline_date
        sim_date = sim.simulated_calendar.final_work_date
        base_date = sim.baseline_calendar.final_work_date
        parts = [sim.summary]
        if base_date and sim_date:
            parts.append(f"Ngày hoàn thành dự kiến chuyển từ {_fmt_vi(base_date)} sang {_fmt_vi(sim_date)}.")
        if deadline is not None:
            late = max(0, day_offset(deadline, sim_date))
            if late == 0:
                margin = max(0, day_offset(sim_date, deadline))
                parts.append(f"Kết quả: Kịp hạn nộp {_fmt_vi(deadline)} (dư {margin} ngày).")
            else:
                parts.append(f"Kết quả: Vẫn trễ {late} ngày so với hạn nộp {_fmt_vi(deadline)}.")
        explanation = " ".join(parts)

    return WhatIfNLResponse(
        question=request.question,
        interpreted_changes=interpreted,
        explanation=explanation,
        simulation=sim,
        source=source,
    )


# =============================================================================
# 4. AI TẠO BÁO CÁO TIẾN ĐỘ / STANDUP TUẦN ĐỂ COPY GỬI NHÓM
# =============================================================================

class WeeklyReportRequest(BaseModel):
    ir: SchedulingIR
    calendar: ProjectCalendar
    scheduled_tasks: list[ScheduledTask] = Field(default_factory=list)
    completed_tasks: list[CompletedTask] = Field(default_factory=list)
    tone: Literal["messenger", "report"] = "messenger"


class _GeminiWeeklyReportPayload(BaseModel):
    title: str
    markdown: str
    highlights: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)


class WeeklyReportResponse(BaseModel):
    title: str
    markdown: str
    highlights: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)
    source: AI_SOURCE = "rule"


def _compute_report_facts(req: WeeklyReportRequest) -> dict:
    ir = req.ir
    cal = req.calendar
    member_map = {m.id: m.name for m in ir.members}
    total = len(ir.tasks)
    done_tasks = [t for t in ir.tasks if t.status == "Done"]
    doing_tasks = [t for t in ir.tasks if t.status == "Doing"]
    todo_tasks = [t for t in ir.tasks if t.status == "To Do"]
    pct = round(len(done_tasks) * 100 / total) if total else 0

    sched_by_id = {s.id: s for s in req.scheduled_tasks}
    finish_day = max((s.end_day for s in req.scheduled_tasks), default=0)
    final_date = date_at_offset(cal.project_start_date, finish_day - 1) if finish_day > 0 else None
    days_late = 0
    margin_days: int | None = None
    if final_date and cal.target_deadline_date:
        diff = day_offset(cal.target_deadline_date, final_date)
        if diff > 0:
            days_late = diff
        else:
            margin_days = -diff

    # Đường găng từ scheduled_tasks
    critical_ids: set[str] = set()
    if finish_day > 0:
        queue = [s for s in req.scheduled_tasks if s.end_day == finish_day]
        while queue:
            cur = queue.pop()
            if cur.id in critical_ids:
                continue
            critical_ids.add(cur.id)
            cur_members = set(cur.assignee_ids or ([cur.assignee_id] if cur.assignee_id else []))
            for other in req.scheduled_tasks:
                if other.end_day != cur.start_day or other.id in critical_ids:
                    continue
                other_members = set(other.assignee_ids or ([other.assignee_id] if other.assignee_id else []))
                if other.id in cur.dependencies or bool(cur_members & other_members):
                    queue.append(other)

    # Tải từng thành viên (chỉ tính việc chưa Done)
    loads: list[tuple[str, int, int]] = []
    for m in ir.members:
        own = [t for t in ir.tasks if t.status != "Done" and m.id in t.effective_assignee_ids()]
        loads.append((m.name, sum(t.duration for t in own), len(own)))
    loads.sort(key=lambda x: -x[1])

    unassigned = [t for t in ir.tasks if t.status != "Done" and not t.effective_assignee_ids()]
    pto_notes = [
        f"{m.name} bận {_fmt_vi(r.start_date)}" + (f"–{_fmt_vi(r.end_date)}" if r.end_date != r.start_date else "") + (f" ({r.note})" if r.note else "")
        for m in ir.members for r in m.unavailable_ranges
    ]

    upcoming_lines: list[str] = []
    for s in sorted(req.scheduled_tasks, key=lambda x: (x.start_day, x.id))[:6]:
        ids = s.assignee_ids or ([s.assignee_id] if s.assignee_id else [])
        who = " + ".join(member_map.get(mid, mid) for mid in ids) or "Chưa gán"
        s_dt = _fmt_vi(date_at_offset(cal.project_start_date, s.start_day))
        e_dt = _fmt_vi(date_at_offset(cal.project_start_date, s.end_day - 1))
        crit_mark = " [Việc gấp]" if s.id in critical_ids else ""
        upcoming_lines.append(f"- {s.id} {s.name} ({who}): {s_dt} – {e_dt} ({s.duration}n){crit_mark}")

    return {
        "total": total,
        "done": len(done_tasks),
        "doing": len(doing_tasks),
        "todo": len(todo_tasks),
        "pct": pct,
        "final_date": final_date,
        "deadline": cal.target_deadline_date,
        "days_late": days_late,
        "margin_days": margin_days,
        "critical_names": [sched_by_id[cid].name for cid in sorted(critical_ids) if cid in sched_by_id],
        "loads": loads,
        "unassigned": [t.name for t in unassigned],
        "pto_notes": pto_notes,
        "upcoming_lines": upcoming_lines,
        "exclude_weekends": ir.work_calendar.exclude_weekends,
    }


def _rule_weekly_report(req: WeeklyReportRequest, facts: dict) -> WeeklyReportResponse:
    proj = req.ir.project_name
    highlights = [f"Tiến độ chung: đã xong {facts['done']}/{facts['total']} việc ({facts['pct']}%)."]
    if facts["final_date"]:
        if facts["days_late"] > 0:
            highlights.append(f"Dự kiến xong {_fmt_vi(facts['final_date'])} — đang trễ {facts['days_late']} ngày so với hạn {_fmt_vi(facts['deadline'])}.")
        elif facts["deadline"]:
            highlights.append(f"Dự kiến xong {_fmt_vi(facts['final_date'])} — kịp hạn {_fmt_vi(facts['deadline'])} (dư {facts['margin_days']} ngày).")
        else:
            highlights.append(f"Dự kiến hoàn thành ngày {_fmt_vi(facts['final_date'])}.")
    if facts["loads"]:
        top_name, top_days, top_cnt = facts["loads"][0]
        highlights.append(f"Phụ trách nhiều nhất hiện tại: {top_name} ({top_days} ngày · {top_cnt} việc mở).")

    risks: list[str] = []
    if facts["days_late"] > 0:
        risks.append(f"Trễ hạn {facts['days_late']} ngày — nên dùng nút 'Tìm cách cứu hạn' hoặc 'Mô phỏng Nếu–Thì'.")
    if facts["unassigned"]:
        risks.append(f"Còn {len(facts['unassigned'])} việc chưa có người nhận: {', '.join(facts['unassigned'][:3])}.")
    if len(facts["loads"]) >= 2 and facts["loads"][0][1] - facts["loads"][-1][1] >= 4:
        risks.append(f"Chênh lệch tải lớn giữa {facts['loads'][0][0]} ({facts['loads'][0][1]}n) và {facts['loads'][-1][0]} ({facts['loads'][-1][1]}n) — nên cân bằng tải.")
    if facts["critical_names"]:
        risks.append(f"Đường găng cần bám sát ({len(facts['critical_names'])} việc): {', '.join(facts['critical_names'][:4])}.")
    if facts["pto_notes"]:
        risks.append(f"Lưu ý lịch bận riêng: {'; '.join(facts['pto_notes'][:3])}.")

    if req.tone == "messenger":
        title = f"Cập nhật nhanh — {proj}"
        lines = [
            f"📌 CẬP NHẬT DỰ ÁN: {proj}",
            f"• Tiến độ: {facts['done']}/{facts['total']} việc ({facts['pct']}%) · Đang làm: {facts['doing']} · Chưa làm: {facts['todo']}",
        ]
        if facts["final_date"]:
            status_txt = f"⚠️ Trễ {facts['days_late']} ngày" if facts["days_late"] > 0 else "✅ Kịp hạn"
            dl_txt = f" (hạn {_fmt_vi(facts['deadline'])} — {status_txt})" if facts["deadline"] else ""
            lines.append(f"• Dự kiến xong: {_fmt_vi(facts['final_date'])}{dl_txt}")
        if facts["upcoming_lines"]:
            lines.append("\n🗓️ Lịch việc sắp tới:")
            lines.extend(facts["upcoming_lines"])
        if risks:
            lines.append("\n⚠️ Điểm cần chú ý:")
            lines.extend(f"- {r}" for r in risks)
        markdown = "\n".join(lines)
    else:
        title = f"Báo cáo tiến độ tuần — {proj}"
        lines = [
            f"# {title}",
            "",
            "## 1. Tóm tắt tình hình",
            *[f"- {h}" for h in highlights],
            f"- Lịch làm việc: {'Nghỉ Thứ 7 & Chủ nhật' if facts['exclude_weekends'] else 'Làm cả Thứ 7 & Chủ nhật'}.",
            "",
            "## 2. Phân bổ công việc & lịch dự kiến",
            *(facts["upcoming_lines"] or ["- Chưa có lịch CP-SAT. Hãy bấm Tính lịch trong trang Kế hoạch."]),
            "",
            "## 3. Khối lượng theo thành viên (việc còn lại)",
            *([f"- **{name}**: {days} ngày ({cnt} việc)" for name, days, cnt in facts["loads"]] or ["- Chưa có thành viên."]),
            "",
            "## 4. Rủi ro & Đề xuất hành động",
            *([f"- {r}" for r in risks] or ["- Hiện chưa ghi nhận rủi ro lớn."]),
        ]
        markdown = "\n".join(lines)

    return WeeklyReportResponse(title=title, markdown=markdown, highlights=highlights, risks=risks, source="rule")


def generate_weekly_report(request: WeeklyReportRequest, api_key: str = "") -> WeeklyReportResponse:
    facts = _compute_report_facts(request)
    base = _rule_weekly_report(request, facts)

    if not api_key or not api_key.strip():
        return base

    style_desc = (
        "ngắn gọn, tự nhiên, dùng gạch đầu dòng để dán trực tiếp vào tin nhắn Messenger/Zalo/Discord nhóm"
        if request.tone == "messenger"
        else "trang trọng, có tiêu đề mục rõ ràng bằng Markdown để nộp báo cáo tiến độ tuần"
    )
    aliases = member_aliases(m.name for m in request.ir.members)
    prompt = (
        f"Bạn là trợ lý viết báo cáo dự án tiếng Việt. Hãy viết lại bản báo cáo sau theo văn phong {style_desc}.\n"
        "QUY TẮC BẮT BUỘC: Không tự bịa thêm bất kỳ ngày tháng, tên việc, số ngày hay tên thành viên nào ngoài dữ kiện sau. Giữ nguyên cách gọi \"Thành viên N\".\n\n"
        f"DỮ KIỆN ĐÃ KIỂM CHỨNG:\n{redact(base.markdown, aliases, typed_by_user=False)}\n"
    )
    ai = _call_gemini_json(prompt, _GeminiWeeklyReportPayload, api_key)
    if ai and ai.markdown.strip():
        return WeeklyReportResponse(
            title=restore_names(ai.title.strip(), aliases) or base.title,
            markdown=restore_names(ai.markdown.strip(), aliases),
            highlights=[restore_names(h, aliases) for h in ai.highlights] or base.highlights,
            risks=[restore_names(x, aliases) for x in ai.risks] or base.risks,
            source="gemini",
        )
    return base
