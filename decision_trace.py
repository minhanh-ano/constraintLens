"""Dấu vết quyết định (trace) cho mỗi lần lập lịch.

Mỗi phản hồi /api/solve kèm danh sách bước: kiểm tra dữ liệu -> giải CP-SAT -> kiểm chứng độc lập.
Bước kiểm chứng không tin kết quả solver: tự soát lại thứ tự tiên quyết, trùng việc của một
thành viên và thời lượng. Mỗi lần chạy cũng ghi một dòng log JSON (không chứa khóa API).
"""
from __future__ import annotations

import json
import logging
import time
from typing import Literal

from pydantic import BaseModel, Field

from models import SchedulingIR
from solver import ScheduleResult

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


def verify_schedule(ir: SchedulingIR, result: ScheduleResult) -> list[str]:
    """Soát lại lịch solver trả về; trả về danh sách vi phạm (rỗng là đạt)."""
    problems: list[str] = []
    tasks = {task.id: task for task in ir.tasks}
    planned = {item.id: item for item in result.scheduled_tasks}
    for task_id, task in tasks.items():
        item = planned.get(task_id)
        if item is None:
            if task.status != "Done":
                problems.append(f"Việc {task_id} không có trong lịch.")
            continue
        if item.end_day - item.start_day != item.duration:
            problems.append(f"Việc {task_id} kéo dài {item.end_day - item.start_day} ngày, khác thời lượng {item.duration}.")
        for dep in task.dependencies:
            before = planned.get(dep)
            if before is not None and before.end_day > item.start_day:
                problems.append(f"Việc {task_id} bắt đầu trước khi {dep} xong.")
    by_member: dict[str, list] = {}
    for item in result.scheduled_tasks:
        if item.assignee_id:
            by_member.setdefault(item.assignee_id, []).append(item)
    for member_id, items in by_member.items():
        items.sort(key=lambda x: x.start_day)
        for a, b in zip(items, items[1:]):
            if b.start_day < a.end_day:
                problems.append(f"Thành viên {member_id} bị xếp hai việc cùng lúc: {a.id} và {b.id}.")
    return problems


def build_solve_trace(ir: SchedulingIR, result: ScheduleResult, validate_ms: float) -> list[TraceStep]:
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
    problems = verify_schedule(ir, result)
    steps.append(TraceStep(
        stage="verify", label="Kiểm chứng lại",
        status="ok" if not problems else "error",
        detail=("Đã soát lại: mọi việc đúng thứ tự tiên quyết, không ai bị xếp hai việc cùng lúc."
                if not problems else " ".join(problems[:3])),
        duration_ms=round((time.perf_counter() - started) * 1000, 2),
    ))
    return steps


def log_trace(endpoint: str, ir: SchedulingIR, result: ScheduleResult, steps: list[TraceStep]) -> None:
    logger.info(json.dumps({
        "event": "schedule_trace", "endpoint": endpoint, "tasks": len(ir.tasks), "members": len(ir.members),
        "status": result.status, "makespan": result.makespan,
        "steps": [{"stage": s.stage, "status": s.status, "ms": s.duration_ms} for s in steps],
    }, ensure_ascii=False))
