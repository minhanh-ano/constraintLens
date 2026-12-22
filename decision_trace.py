"""Dấu vết quyết định (trace) cho mỗi lần lập lịch.

Mỗi phản hồi /api/solve và /api/reschedule kèm danh sách bước: kiểm tra dữ liệu -> giải CP-SAT -> kiểm chứng độc lập.
Bước kiểm chứng không tin kết quả solver: tự soát lại thứ tự tiên quyết, trùng việc của một
thành viên và thời lượng. Mỗi lần chạy cũng ghi một dòng log JSON (không chứa khóa API).
"""
from __future__ import annotations

import json
import logging
import time
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from models import ProgressSnapshot, SchedulingIR
from project_calendar import ProjectCalendar
from solver import RescheduleResult, ScheduleResult, _members_blocked_offsets, has_calendar_constraints

logger = logging.getLogger("constraintlens.trace")
if not logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(asctime)s %(name)s %(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)

TraceStatus = Literal["ok", "warning", "error", "skipped"]


class TraceStep(BaseModel):
    stage: Literal["validate", "solve", "verify"]
    label: str = Field(description="Tên bước bằng lời thường cho người dùng.")
    status: TraceStatus
    detail: str = Field(description="Giải thích ngắn bằng tiếng Việt.")
    duration_ms: float = 0.0


def verify_schedule(ir: SchedulingIR, result: ScheduleResult | RescheduleResult, project_start_date: date | None = None) -> list[str]:
    """Soát lại lịch solver trả về; trả về danh sách vi phạm (rỗng là đạt)."""
    problems: list[str] = []
    tasks = {task.id: task for task in ir.tasks}
    planned = {item.id: item for item in result.scheduled_tasks}
    use_calendar = has_calendar_constraints(ir, project_start_date)
    member_map = {member.id: member for member in ir.members}
    for task_id, task in tasks.items():
        item = planned.get(task_id)
        if item is None:
            if task.status != "Done":
                problems.append(f"Việc {task_id} không có trong lịch.")
            continue
        item_assignees = item.assignee_ids or ([item.assignee_id] if item.assignee_id else [])
        if use_calendar and project_start_date is not None:
            assigned_members = [member_map[mid] for mid in item_assignees if mid in member_map]
            blocked = _members_blocked_offsets(ir, assigned_members, project_start_date, item.start_day, item.end_day)
            work_days = sum(1 for d in range(item.start_day, item.end_day) if d not in blocked)
            if work_days != item.duration or item.start_day in blocked or (item.end_day - 1) in blocked:
                problems.append(f"Việc {task_id} có {work_days} ngày làm việc thực tế, không khớp thời lượng {item.duration} hoặc rơi vào ngày nghỉ.")
        elif item.end_day - item.start_day != item.duration:
            problems.append(f"Việc {task_id} kéo dài {item.end_day - item.start_day} ngày, khác thời lượng {item.duration}.")
        for dep in task.dependencies:
            before = planned.get(dep)
            if before is not None and before.end_day > item.start_day:
                problems.append(f"Việc {task_id} bắt đầu trước khi {dep} xong.")
    by_member: dict[str, list] = {}
    for item in result.scheduled_tasks:
        item_assignees = item.assignee_ids or ([item.assignee_id] if item.assignee_id else [])
        for member_id in item_assignees:
            by_member.setdefault(member_id, []).append(item)
    for member_id, items in by_member.items():
        items.sort(key=lambda x: x.start_day)
        for a, b in zip(items, items[1:]):
            if b.start_day < a.end_day:
                problems.append(f"Thành viên {member_id} bị xếp hai việc cùng lúc: {a.id} và {b.id}.")
    return problems


def verify_reschedule(
    ir: SchedulingIR, calendar: ProjectCalendar, snapshot: ProgressSnapshot, result: RescheduleResult,
) -> list[str]:
    """Soát lịch xếp lại: các luật chung, cộng thêm luật về tiến độ đã báo.

    Các mốc được tính lại từ báo cáo tiến độ gốc, không lấy từ kết quả của solver.
    """
    start = calendar.project_start_date
    boundary = (snapshot.progress_as_of_date - start).days + 1
    problems = verify_schedule(ir, result, project_start_date=start)
    tasks = {task.id: task for task in ir.tasks}
    finished = {
        task.id: (snapshot.task_progress[task.id].actual_finish_date - start).days + 1
        for task in ir.tasks if task.status == "Done"
    }
    if {item.id: item.actual_end_day_exclusive for item in result.completed_tasks} != finished:
        problems.append("Các việc đã xong không khớp với ngày xong đã báo.")
    seen: set[str] = set()
    for item in result.scheduled_tasks:
        task = tasks.get(item.id)
        if task is None or item.id in seen:
            problems.append(f"Việc {item.id} bị lặp hoặc không có trong dự án.")
            continue
        seen.add(item.id)
        if item.id in finished:
            problems.append(f"Việc {item.id} đã xong nhưng vẫn bị xếp lại.")
            continue
        if item.start_day < boundary:
            problems.append(f"Việc {item.id} bị xếp vào ngày đã qua.")
        expected = snapshot.task_progress[item.id].remaining_duration if task.status == "Doing" else task.duration
        if item.duration != expected:
            problems.append(f"Việc {item.id} được xếp {item.duration} ngày, khác số ngày còn lại là {expected}.")
        if set(item.assignee_ids) != set(task.effective_assignee_ids()):
            problems.append(f"Việc {item.id} bị đổi người phụ trách.")
        for dep in task.dependencies:
            if dep in finished and finished[dep] > item.start_day:
                problems.append(f"Việc {item.id} bắt đầu trước khi {dep} xong.")
    return problems


def _verify_step(problems: list[str], started: float, passed: str) -> TraceStep:
    return TraceStep(
        stage="verify", label="Kiểm chứng lại",
        status="ok" if not problems else "error",
        detail=passed if not problems else " ".join(problems[:3]),
        duration_ms=round((time.perf_counter() - started) * 1000, 2),
    )


def build_reschedule_trace(
    ir: SchedulingIR, calendar: ProjectCalendar, snapshot: ProgressSnapshot, result: RescheduleResult,
) -> list[TraceStep]:
    solved = result.status in ("OPTIMAL", "FEASIBLE")
    skipped = TraceStep(stage="verify", label="Kiểm chứng lại", status="skipped", detail="Chưa có lịch để kiểm chứng.")
    if result.status == "INVALID_INPUT":
        return [
            TraceStep(stage="validate", label="Kiểm tra tiến độ", status="error",
                      detail=f"Có {len(result.errors)} chỗ cần sửa trước khi xếp lại lịch."),
            TraceStep(stage="solve", label="Xếp lại phần còn lại", status="skipped", detail="Bỏ qua vì tiến độ chưa hợp lệ."),
            skipped,
        ]
    steps = [TraceStep(stage="validate", label="Kiểm tra tiến độ", status="ok",
                       detail=f"{len(result.completed_tasks)} việc đã xong được giữ nguyên, "
                              f"{len(ir.tasks) - len(result.completed_tasks)} việc còn lại.")]
    if not solved:
        detail = "Bộ giải CP-SAT không tìm được lịch thỏa mọi ràng buộc."
    elif not result.scheduled_tasks:
        detail = "Mọi việc đã xong nên không cần xếp lại."
    else:
        quality = "tối ưu (ngắn nhất có thể)" if result.status == "OPTIMAL" else "khả thi (hết giờ trước khi chứng minh tối ưu)"
        detail = f"Bộ giải CP-SAT tìm được lịch {quality} cho {len(result.scheduled_tasks)} việc còn lại."
    steps.append(TraceStep(stage="solve", label="Xếp lại phần còn lại", status="ok" if solved else "error",
                           detail=detail, duration_ms=round(result.solve_time_ms, 2)))
    if not solved:
        return [*steps, skipped]
    started = time.perf_counter()
    problems = verify_reschedule(ir, calendar, snapshot, result)
    return [*steps, _verify_step(problems, started,
        "Đã soát lại: việc đã xong giữ nguyên, không xếp vào ngày đã qua, đúng thứ tự và không ai bị xếp hai việc cùng lúc.")]


def build_solve_trace(
    ir: SchedulingIR,
    result: ScheduleResult,
    validate_ms: float,
    project_start_date: date | None = None,
) -> list[TraceStep]:
    solved = result.status in ("OPTIMAL", "FEASIBLE")
    input_errors = result.status == "INVALID_INPUT"
    steps = [TraceStep(
        stage="validate", label="Kiểm tra dữ liệu",
        status="error" if input_errors else "ok",
        detail=(f"Có {len(result.errors)} chỗ cần sửa trước khi xếp lịch." if input_errors
                else f"{len(ir.tasks)} việc, {len(ir.members)} thành viên, không có vòng lặp tiên quyết."),
        duration_ms=round(validate_ms, 2),
    )]
    if input_errors:
        steps.append(TraceStep(stage="solve", label="Xếp lịch tối ưu", status="skipped", detail="Bỏ qua vì dữ liệu chưa hợp lệ."))
        steps.append(TraceStep(stage="verify", label="Kiểm chứng lại", status="skipped", detail="Chưa có lịch để kiểm chứng."))
        return steps
    if solved:
        quality = "tối ưu (ngắn nhất có thể)" if result.status == "OPTIMAL" else "khả thi (hết giờ trước khi chứng minh tối ưu)"
        detail = f"Bộ giải CP-SAT tìm được lịch {quality}: {result.makespan} ngày."
    else:
        detail = "Bộ giải CP-SAT không tìm được lịch thỏa mọi ràng buộc."
    steps.append(TraceStep(stage="solve", label="Xếp lịch tối ưu", status="ok" if solved else "error",
                           detail=detail, duration_ms=round(result.solve_time_ms, 2)))
    if not solved:
        steps.append(TraceStep(stage="verify", label="Kiểm chứng lại", status="skipped", detail="Chưa có lịch để kiểm chứng."))
        return steps
    started = time.perf_counter()
    problems = verify_schedule(ir, result, project_start_date=project_start_date)
    steps.append(_verify_step(problems, started,
        "Đã soát lại: mọi việc đúng thứ tự tiên quyết, đúng lịch làm việc và không ai bị xếp hai việc cùng lúc."))
    return steps


def log_trace(endpoint: str, ir: SchedulingIR, result: ScheduleResult | RescheduleResult, steps: list[TraceStep]) -> None:
    logger.info(json.dumps({
        "event": "schedule_trace", "endpoint": endpoint, "tasks": len(ir.tasks), "members": len(ir.members),
        "status": result.status,
        "makespan": result.makespan if isinstance(result, ScheduleResult) else result.project_finish_day_exclusive,
        "steps": [{"stage": s.stage, "status": s.status, "ms": s.duration_ms} for s in steps],
    }, ensure_ascii=False))
