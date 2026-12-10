"""
phase2_cpsat.py
---------------
Các năng lực tối ưu nâng cao dựa trên Google OR-Tools CP-SAT (Giai đoạn 2):
  1. Auto-Assign + Workload Balancing + Skills: tự phân công/tái phân công với mục tiêu kép
     (makespan nhỏ nhất -> độ chênh tải giữa thành viên nhỏ nhất -> bắt đầu sớm nhất).
  2. What-If Sandbox: mô phỏng kịch bản giả định (thêm người, đổi thời lượng, bỏ việc, bật/tắt nghỉ cuối tuần)
     mà không sửa dữ liệu thật của dự án.
  3. Automated Deadline Rescue: tìm Top 3 phương án giải cứu trễ hạn khả thi nhất kèm patch áp dụng 1 chạm.
"""
from __future__ import annotations

import time
from collections import defaultdict
from datetime import date
from typing import Literal

from ortools.sat.python import cp_model
from pydantic import BaseModel, Field

from models import ProjectMember, SchedulingIR, Task
from project_calendar import CalendarFinish, ProjectCalendar, calendar_finish, end_of_day_boundary
from solver import (
    ScheduleResult,
    ScheduledTask,
    _members_blocked_offsets,
    compute_working_triples,
    compute_working_triples_for_members,
    has_calendar_constraints,
    solve_schedule,
)
from validator import validate_ir


# =============================================================================
# 1. AUTO-ASSIGN + WORKLOAD BALANCING + SKILLS
# =============================================================================

class AssignmentChange(BaseModel):
    task_id: str
    task_name: str
    previous_assignee_id: str | None = None
    new_assignee_id: str
    new_assignee_name: str
    matched_skills: list[str] = Field(default_factory=list)


class MemberLoadSummary(BaseModel):
    member_id: str
    member_name: str
    total_days: int
    task_count: int


class AutoAssignRequest(BaseModel):
    ir: SchedulingIR
    calendar: ProjectCalendar | None = None
    reassign_existing: bool = Field(
        default=False,
        description="False: chỉ tự phân công việc chưa ai nhận; True: tối ưu lại phân công mọi việc chưa khóa.",
    )
    locked_task_ids: list[str] = Field(default_factory=list)
    time_limit_sec: float = Field(default=10.0, gt=0, le=30.0)


class AutoAssignResponse(BaseModel):
    status: str
    assignments: dict[str, str] = Field(default_factory=dict)
    changes: list[AssignmentChange] = Field(default_factory=list)
    member_loads: list[MemberLoadSummary] = Field(default_factory=list)
    workload_spread: int = 0
    makespan: int = 0
    warnings: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    result: ScheduleResult | None = None
    calendar: CalendarFinish | None = None


def _eligible_members_for_task(
    task: Task,
    members: list[ProjectMember],
    locked: bool,
    reassign_existing: bool,
    warnings: list[str],
) -> list[ProjectMember]:
    member_map = {m.id: m for m in members}
    if (locked or not reassign_existing) and task.assignee_id in member_map:
        return [member_map[task.assignee_id]]

    req = {s.casefold() for s in task.required_skills if s.strip()}
    if not req:
        return list(members)

    exact = [m for m in members if req.issubset({s.casefold() for s in m.skills})]
    if exact:
        return exact

    # Không ai đủ 100% kỹ năng yêu cầu -> ưu tiên người khớp nhiều kỹ năng nhất và ghi cảnh báo rõ.
    scored = [
        (len(req & {s.casefold() for s in m.skills}), m)
        for m in members
    ]
    best_score = max((score for score, _ in scored), default=0)
    if best_score > 0:
        warnings.append(
            f"Chưa có thành viên nào đủ toàn bộ kỹ năng ({', '.join(task.required_skills)}) cho \"{task.name}\"; "
            f"máy ưu tiên người khớp nhiều kỹ năng nhất."
        )
        return [m for score, m in scored if score == best_score]

    warnings.append(
        f"Chưa có thành viên nào có kỹ năng ({', '.join(task.required_skills)}) cho \"{task.name}\"; "
        f"máy chọn từ toàn bộ nhóm để vẫn xếp được lịch."
    )
    return list(members)


def auto_assign_schedule(request: AutoAssignRequest) -> AutoAssignResponse:
    t_start = time.perf_counter()
    ir = request.ir
    if not ir.members:
        return AutoAssignResponse(status="INVALID_INPUT", errors=["Cần ít nhất một thành viên để tự động phân công."])
    if not ir.tasks:
        return AutoAssignResponse(status="INVALID_INPUT", errors=["Cần ít nhất một công việc để tự động phân công."])

    # Kiểm tra cấu trúc DAG trước (bỏ qua lỗi thiếu assignee vì mục tiêu của hàm này là phân công)
    errors = validate_ir(ir, require_assignments=False)
    if errors:
        return AutoAssignResponse(status="INVALID_INPUT", errors=errors)

    project_start = request.calendar.project_start_date if request.calendar else None
    use_calendar = has_calendar_constraints(ir, project_start)
    total_work_days = sum(t.duration for t in ir.tasks)
    locked_set = set(request.locked_task_ids)
    warnings: list[str] = []

    member_map = {m.id: m for m in ir.members}
    pinned_multi: dict[str, list[str]] = {}
    eligible_by_task: dict[str, list[ProjectMember]] = {}
    for task in ir.tasks:
        eff = [mid for mid in task.effective_assignee_ids() if mid in member_map]
        if len(eff) > 1:
            # Công việc khó đã được gán nhiều thành viên cùng làm -> giữ nguyên nhóm cộng tác này.
            pinned_multi[task.id] = eff
            continue
        is_locked = task.id in locked_set or task.status in ("Doing", "Done")
        eligible_by_task[task.id] = _eligible_members_for_task(
            task, ir.members, is_locked, request.reassign_existing, warnings,
        )

    # Tính horizon và bảng (start, end, span) nếu có lịch làm việc thực tế
    pair_triples: dict[tuple[str, str], list[tuple[int, int, int]]] = {}
    multi_triples: dict[str, list[tuple[int, int, int]]] = {}
    horizon = total_work_days
    if use_calendar and project_start is not None:
        horizon = 0
        for task in ir.tasks:
            if task.id in pinned_multi:
                team = [member_map[mid] for mid in pinned_multi[task.id]]
                triples, max_e = compute_working_triples_for_members(
                    ir, team, project_start, 0, task.duration, total_work_days,
                )
                multi_triples[task.id] = triples
                if max_e > horizon:
                    horizon = max_e
                continue
            for member in eligible_by_task[task.id]:
                triples, max_e = compute_working_triples(
                    ir, member, project_start, 0, task.duration, total_work_days,
                )
                pair_triples[(task.id, member.id)] = triples
                if max_e > horizon:
                    horizon = max_e

    model = cp_model.CpModel()
    start_vars: dict[str, cp_model.IntVar] = {}
    end_vars: dict[str, cp_model.IntVar] = {}
    assign_vars: dict[tuple[str, str], cp_model.IntVar] = {}
    member_opt_intervals: dict[str, list[cp_model.IntervalVar]] = defaultdict(list)

    for task in ir.tasks:
        s = model.NewIntVar(0, horizon, f"s_{task.id}")
        e = model.NewIntVar(0, horizon, f"e_{task.id}")
        start_vars[task.id] = s
        end_vars[task.id] = e

        if task.id in pinned_multi:
            if use_calendar:
                triples = multi_triples[task.id]
                max_span = max(span for _, _, span in triples)
                span_var = model.NewIntVar(task.duration, max_span, f"span_{task.id}")
                model.AddAllowedAssignments([s, e, span_var], triples)
                iv = model.NewIntervalVar(s, span_var, e, f"multi_{task.id}")
            else:
                model.Add(e == s + task.duration)
                iv = model.NewIntervalVar(s, task.duration, e, f"multi_{task.id}")
            for mid in pinned_multi[task.id]:
                member_opt_intervals[mid].append(iv)
            continue

        elig = eligible_by_task[task.id]
        choice_vars: list[cp_model.IntVar] = []
        for member in elig:
            x = model.NewBoolVar(f"x_{task.id}_{member.id}")
            assign_vars[(task.id, member.id)] = x
            choice_vars.append(x)

            if use_calendar:
                triples = pair_triples[(task.id, member.id)]
                ms = model.NewIntVar(0, horizon, f"ms_{task.id}_{member.id}")
                me = model.NewIntVar(0, horizon, f"me_{task.id}_{member.id}")
                max_span = max(span for _, _, span in triples)
                mspan = model.NewIntVar(task.duration, max_span, f"mspan_{task.id}_{member.id}")
                model.AddAllowedAssignments([ms, me, mspan], triples)
                model.Add(s == ms).OnlyEnforceIf(x)
                model.Add(e == me).OnlyEnforceIf(x)
                iv = model.NewOptionalIntervalVar(ms, mspan, me, x, f"opt_{task.id}_{member.id}")
            else:
                iv = model.NewOptionalIntervalVar(s, task.duration, e, x, f"opt_{task.id}_{member.id}")
            member_opt_intervals[member.id].append(iv)

        model.Add(sum(choice_vars) == 1)
        if not use_calendar:
            model.Add(e == s + task.duration)

    # Ràng buộc phụ thuộc
    for task in ir.tasks:
        for dep_id in task.dependencies:
            model.Add(start_vars[task.id] >= end_vars[dep_id])

    # Ràng buộc không trùng việc của cùng 1 thành viên
    for intervals in member_opt_intervals.values():
        if intervals:
            model.AddNoOverlap(intervals)

    # Biến tải công việc từng thành viên để cân bằng tải
    load_vars: list[cp_model.IntVar] = []
    for member in ir.members:
        fixed_load = sum(
            task.duration for task in ir.tasks
            if task.id in pinned_multi and member.id in pinned_multi[task.id]
        )
        terms = [
            task.duration * assign_vars[(task.id, member.id)]
            for task in ir.tasks
            if (task.id, member.id) in assign_vars
        ]
        lv = model.NewIntVar(0, total_work_days, f"load_{member.id}")
        model.Add(lv == fixed_load + (sum(terms) if terms else 0))
        load_vars.append(lv)

    max_load = model.NewIntVar(0, total_work_days, "max_load")
    min_load = model.NewIntVar(0, total_work_days, "min_load")
    model.AddMaxEquality(max_load, load_vars)
    model.AddMinEquality(min_load, load_vars)
    spread = model.NewIntVar(0, total_work_days, "spread")
    model.Add(spread == max_load - min_load)

    makespan_var = model.NewIntVar(0, horizon, "makespan")
    model.AddMaxEquality(makespan_var, list(end_vars.values()))

    # Mục tiêu 3 tầng: 1) makespan nhỏ nhất, 2) chênh lệch tải (max - min) nhỏ nhất, 3) tổng start nhỏ nhất.
    sum_starts = sum(start_vars.values())
    w_spread = horizon * len(ir.tasks) + 1
    w_makespan = (total_work_days + 1) * w_spread + 1
    model.Minimize(makespan_var * w_makespan + spread * w_spread + sum_starts)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = request.time_limit_sec
    status_code = solver.Solve(model)
    status_str = solver.StatusName(status_code)
    elapsed_ms = round((time.perf_counter() - t_start) * 1000.0, 3)

    if status_code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return AutoAssignResponse(
            status=status_str,
            warnings=warnings,
            errors=[f"CP-SAT không tìm được phương án phân công khả thi ({status_str})."],
        )

    assignments: dict[str, str] = {}
    task_assignees_map: dict[str, list[str]] = {}
    changes: list[AssignmentChange] = []
    task_start: dict[str, int] = {}
    task_end: dict[str, int] = {}

    for task in ir.tasks:
        task_start[task.id] = solver.Value(start_vars[task.id])
        task_end[task.id] = solver.Value(end_vars[task.id])
        if task.id in pinned_multi:
            team_ids = pinned_multi[task.id]
            assignments[task.id] = team_ids[0]
            task_assignees_map[task.id] = team_ids
            continue
        chosen_id = next(
            m.id for m in eligible_by_task[task.id]
            if solver.Value(assign_vars[(task.id, m.id)]) == 1
        )
        assignments[task.id] = chosen_id
        task_assignees_map[task.id] = [chosen_id]
        if chosen_id != task.assignee_id:
            member = member_map[chosen_id]
            matched = [s for s in task.required_skills if s.casefold() in {ms.casefold() for ms in member.skills}]
            changes.append(AssignmentChange(
                task_id=task.id,
                task_name=task.name,
                previous_assignee_id=task.assignee_id,
                new_assignee_id=chosen_id,
                new_assignee_name=member.name,
                matched_skills=matched,
            ))

    scheduled_tasks: list[ScheduledTask] = []
    for task in ir.tasks:
        dep_end = max((task_end[d] for d in task.dependencies), default=0)
        s_val, e_val = task_start[task.id], task_end[task.id]
        assigned_ids = task_assignees_map[task.id]
        if use_calendar and project_start is not None:
            assigned_members = [member_map[mid] for mid in assigned_ids if mid in member_map]
            blocked = _members_blocked_offsets(ir, assigned_members, project_start, s_val, e_val)
            work_days = [d for d in range(s_val, e_val) if d not in blocked]
        else:
            work_days = list(range(s_val, e_val))
        scheduled_tasks.append(ScheduledTask(
            id=task.id,
            name=task.name,
            kanban_stage=task.kanban_stage,
            duration=task.duration,
            dependencies=list(task.dependencies),
            start_day=s_val,
            end_day=e_val,
            assignee_id=assigned_ids[0],
            assignee_ids=assigned_ids,
            working_days=work_days,
            earliest_ready_day=dep_end,
            queue_wait_days=max(0, s_val - dep_end),
        ))

    makespan_val = solver.Value(makespan_var)
    loads = [
        MemberLoadSummary(
            member_id=m.id,
            member_name=m.name,
            total_days=sum(t.duration for t in ir.tasks if m.id in task_assignees_map[t.id]),
            task_count=sum(1 for t in ir.tasks if m.id in task_assignees_map[t.id]),
        )
        for m in ir.members
    ]
    loads.sort(key=lambda item: -item.total_days)

    schedule_result = ScheduleResult(
        scheduling_mode="member",
        status=status_str,
        makespan=makespan_val,
        solve_time_ms=elapsed_ms,
        scheduled_tasks=scheduled_tasks,
        stage_metrics=[],
        bottleneck_stages=[],
        errors=[],
    )
    cal = None if request.calendar is None else calendar_finish(request.calendar, makespan_val)
    return AutoAssignResponse(
        status=status_str,
        assignments=assignments,
        changes=changes,
        member_loads=loads,
        workload_spread=solver.Value(spread),
        makespan=makespan_val,
        warnings=warnings,
        result=schedule_result,
        calendar=cal,
    )


# =============================================================================
# 2. WHAT-IF SANDBOX (MÔ PHỎNG "NẾU–THÌ")
# =============================================================================

class WhatIfRequest(BaseModel):
    ir: SchedulingIR
    calendar: ProjectCalendar
    extra_members: list[ProjectMember] = Field(default_factory=list)
    duration_deltas: dict[str, int] = Field(default_factory=dict)
    dropped_task_ids: list[str] = Field(default_factory=list)
    reassignments: dict[str, str] = Field(default_factory=dict)
    exclude_weekends: bool | None = None
    auto_assign_extra: bool = True
    time_limit_sec: float = Field(default=6.0, gt=0, le=20.0)


class WhatIfResponse(BaseModel):
    status: str
    baseline_makespan: int
    simulated_makespan: int
    makespan_delta: int
    baseline_calendar: CalendarFinish
    simulated_calendar: CalendarFinish
    baseline_result: ScheduleResult
    simulated_result: ScheduleResult
    simulated_ir: SchedulingIR
    summary: str
    errors: list[str] = Field(default_factory=list)


def simulate_what_if(request: WhatIfRequest) -> WhatIfResponse:
    base_ir = request.ir.model_copy(deep=True)
    cal = request.calendar
    base_res = solve_schedule(
        base_ir,
        time_limit_sec=request.time_limit_sec,
        scheduling_mode="member",
        project_start_date=cal.project_start_date,
    )
    base_end = base_res.makespan if base_res.status in ("OPTIMAL", "FEASIBLE") else None
    base_cal = calendar_finish(cal, base_end)

    sim_ir = request.ir.model_copy(deep=True)
    if request.exclude_weekends is not None:
        sim_ir.work_calendar.exclude_weekends = request.exclude_weekends

    existing_member_ids = {m.id for m in sim_ir.members}
    added_members = [m for m in request.extra_members if m.id not in existing_member_ids]
    if added_members:
        sim_ir.members.extend(added_members)
        sim_ir.team_capacity = max(sim_ir.team_capacity, len(sim_ir.members))

    dropped = set(request.dropped_task_ids)
    if dropped:
        sim_ir.tasks = [
            t.model_copy(update={"dependencies": [d for d in t.dependencies if d not in dropped]})
            for t in sim_ir.tasks
            if t.id not in dropped
        ]

    for task in sim_ir.tasks:
        if task.id in request.duration_deltas:
            task.duration = max(1, task.duration + request.duration_deltas[task.id])
        if task.id in request.reassignments:
            task.assignee_id = request.reassignments[task.id]
            task.assignee_ids = []

    if not sim_ir.tasks:
        empty_res = ScheduleResult(
            scheduling_mode="member", status="INVALID_INPUT", makespan=0, solve_time_ms=0.0,
            scheduled_tasks=[], stage_metrics=[], bottleneck_stages=[],
            errors=["Kịch bản mô phỏng cần giữ lại ít nhất 1 công việc."],
        )
        return WhatIfResponse(
            status="INVALID_INPUT",
            baseline_makespan=base_res.makespan,
            simulated_makespan=0,
            makespan_delta=0,
            baseline_calendar=base_cal,
            simulated_calendar=calendar_finish(cal, None),
            baseline_result=base_res,
            simulated_result=empty_res,
            simulated_ir=sim_ir,
            summary="Cần giữ lại ít nhất một công việc để mô phỏng.",
            errors=empty_res.errors,
        )

    # Nếu thêm người mới (hoặc có việc chưa gán) và bật auto_assign_extra -> chạy CP-SAT tự phân công lại
    needs_auto = (bool(added_members) and request.auto_assign_extra) or any(not t.effective_assignee_ids() for t in sim_ir.tasks)
    if needs_auto and sim_ir.members:
        auto = auto_assign_schedule(AutoAssignRequest(
            ir=sim_ir,
            calendar=cal,
            reassign_existing=bool(added_members) and request.auto_assign_extra,
            time_limit_sec=request.time_limit_sec,
        ))
        if auto.status in ("OPTIMAL", "FEASIBLE") and auto.result is not None:
            for task in sim_ir.tasks:
                if len(task.effective_assignee_ids()) <= 1:
                    task.assignee_id = auto.assignments.get(task.id, task.assignee_id)
            sim_res = auto.result
        else:
            sim_res = solve_schedule(
                sim_ir, time_limit_sec=request.time_limit_sec, scheduling_mode="member",
                project_start_date=cal.project_start_date,
            )
    else:
        sim_res = solve_schedule(
            sim_ir, time_limit_sec=request.time_limit_sec, scheduling_mode="member",
            project_start_date=cal.project_start_date,
        )

    sim_end = sim_res.makespan if sim_res.status in ("OPTIMAL", "FEASIBLE") else None
    sim_cal = calendar_finish(cal, sim_end)
    delta = (sim_res.makespan - base_res.makespan) if (base_end is not None and sim_end is not None) else 0

    if sim_end is None:
        summary = sim_res.errors[0] if sim_res.errors else "Không tính được lịch cho kịch bản mô phỏng."
    elif delta < 0:
        summary = f"Kịch bản này rút ngắn được {-delta} ngày (từ {base_res.makespan} xuống {sim_res.makespan} ngày)."
    elif delta > 0:
        summary = f"Kịch bản này làm dự án kéo dài thêm {delta} ngày (từ {base_res.makespan} lên {sim_res.makespan} ngày)."
    else:
        summary = f"Thời gian hoàn thành không đổi ({sim_res.makespan} ngày)."

    return WhatIfResponse(
        status=sim_res.status,
        baseline_makespan=base_res.makespan,
        simulated_makespan=sim_res.makespan,
        makespan_delta=delta,
        baseline_calendar=base_cal,
        simulated_calendar=sim_cal,
        baseline_result=base_res,
        simulated_result=sim_res,
        simulated_ir=sim_ir,
        summary=summary,
        errors=sim_res.errors,
    )


# =============================================================================
# 3. AUTOMATED DEADLINE RESCUE (TOP 3 PHƯƠNG ÁN CỨU TRỄ HẠN)
# =============================================================================

RescueKind = Literal["auto_reassign", "add_member", "reduce_duration", "extend_deadline"]


class RescuePatch(BaseModel):
    assignments: dict[str, str] | None = None
    duration_updates: dict[str, int] | None = None
    add_member: ProjectMember | None = None
    new_deadline: date | None = None


class RescueOption(BaseModel):
    id: str
    kind: RescueKind
    title: str
    description: str
    days_saved: int
    new_makespan: int
    new_final_work_date: date | None = None
    meets_deadline: bool
    patch: RescuePatch


class RescueRequest(BaseModel):
    ir: SchedulingIR
    calendar: ProjectCalendar
    locked_task_ids: list[str] = Field(default_factory=list)
    time_limit_sec: float = Field(default=4.0, gt=0, le=15.0)


class RescueResponse(BaseModel):
    base_makespan: int
    days_late: int
    options: list[RescueOption] = Field(default_factory=list)


def _critical_task_ids(result: ScheduleResult) -> list[str]:
    if not result.scheduled_tasks or result.makespan <= 0:
        return []
    critical: list[str] = []
    seen: set[str] = set()
    queue = [t for t in result.scheduled_tasks if t.end_day == result.makespan]
    while queue:
        cur = queue.pop()
        if cur.id in seen:
            continue
        seen.add(cur.id)
        critical.append(cur.id)
        cur_assignees = set(cur.assignee_ids or ([cur.assignee_id] if cur.assignee_id else []))
        for other in result.scheduled_tasks:
            if other.end_day != cur.start_day or other.id in seen:
                continue
            other_assignees = set(other.assignee_ids or ([other.assignee_id] if other.assignee_id else []))
            if other.id in cur.dependencies or bool(cur_assignees & other_assignees):
                queue.append(other)
    return critical


def propose_deadline_rescue(request: RescueRequest) -> RescueResponse:
    ir = request.ir
    cal = request.calendar
    if cal.target_deadline_date is None:
        return RescueResponse(base_makespan=0, days_late=0, options=[])

    base_res = solve_schedule(
        ir, time_limit_sec=request.time_limit_sec, scheduling_mode="member",
        project_start_date=cal.project_start_date,
    )
    if base_res.status not in ("OPTIMAL", "FEASIBLE") or base_res.makespan <= 0:
        return RescueResponse(base_makespan=0, days_late=0, options=[])

    target_end = end_of_day_boundary(cal.project_start_date, cal.target_deadline_date)
    days_late = max(0, base_res.makespan - target_end)
    if days_late == 0:
        return RescueResponse(base_makespan=base_res.makespan, days_late=0, options=[])

    candidates: list[RescueOption] = []
    locked_set = set(request.locked_task_ids)

    # 1. Phương án tái phân công / cân bằng tải bằng CP-SAT trên nhân sự hiện tại
    if len(ir.members) >= 2:
        auto = auto_assign_schedule(AutoAssignRequest(
            ir=ir, calendar=cal, reassign_existing=True,
            locked_task_ids=list(locked_set), time_limit_sec=request.time_limit_sec,
        ))
        if auto.status in ("OPTIMAL", "FEASIBLE") and auto.makespan < base_res.makespan:
            saved = base_res.makespan - auto.makespan
            meets = auto.makespan <= target_end
            changed_desc = ", ".join(f"{c.task_id}→{c.new_assignee_name}" for c in auto.changes[:4])
            if len(auto.changes) > 4:
                changed_desc += f" và {len(auto.changes) - 4} việc khác"
            candidates.append(RescueOption(
                id="rescue-reassign",
                kind="auto_reassign",
                title="Tái phân công tối ưu bằng CP-SAT",
                description=f"Đổi phân công ({changed_desc or 'cân bằng tải'}) giúp giảm {saved} ngày mà không cần thêm người.",
                days_saved=saved,
                new_makespan=auto.makespan,
                new_final_work_date=auto.calendar.final_work_date if auto.calendar else None,
                meets_deadline=meets,
                patch=RescuePatch(assignments=auto.assignments),
            ))

    # 2. Phương án thêm 1 thành viên hỗ trợ + tự phân công CP-SAT
    new_member_idx = len(ir.members) + 1
    existing_ids = {m.id for m in ir.members}
    new_id = f"member-rescue-{new_member_idx}"
    while new_id in existing_ids:
        new_member_idx += 1
        new_id = f"member-rescue-{new_member_idx}"
    # Gán đủ kỹ năng phổ biến trong dự án để người mới có thể gánh việc
    project_skills = list(dict.fromkeys(s for t in ir.tasks for s in t.required_skills))
    extra_member = ProjectMember(id=new_id, name=f"Thành viên hỗ trợ #{len(ir.members) + 1}", skills=project_skills)
    sim_ir_add = ir.model_copy(deep=True)
    sim_ir_add.members.append(extra_member)
    sim_ir_add.team_capacity = max(sim_ir_add.team_capacity, len(sim_ir_add.members))
    auto_add = auto_assign_schedule(AutoAssignRequest(
        ir=sim_ir_add, calendar=cal, reassign_existing=True,
        locked_task_ids=list(locked_set), time_limit_sec=request.time_limit_sec,
    ))
    if auto_add.status in ("OPTIMAL", "FEASIBLE") and auto_add.makespan < base_res.makespan:
        saved = base_res.makespan - auto_add.makespan
        meets = auto_add.makespan <= target_end
        candidates.append(RescueOption(
            id="rescue-add-member",
            kind="add_member",
            title="Thêm 1 thành viên hỗ trợ & chia lại việc",
            description=f"Thêm \"{extra_member.name}\" và tối ưu lại phân công giúp rút ngắn {saved} ngày.",
            days_saved=saved,
            new_makespan=auto_add.makespan,
            new_final_work_date=auto_add.calendar.final_work_date if auto_add.calendar else None,
            meets_deadline=meets,
            patch=RescuePatch(add_member=extra_member, assignments=auto_add.assignments),
        ))

    # 3. Phương án cắt giảm thời lượng / phạm vi trên 1 việc thuộc đường găng
    crit_ids = _critical_task_ids(base_res)
    task_map = {t.id: t for t in ir.tasks}
    best_reduce: RescueOption | None = None
    for tid in crit_ids:
        task = task_map.get(tid)
        if not task or task.id in locked_set or task.status in ("Doing", "Done") or task.duration <= 1:
            continue
        max_cut = min(days_late, task.duration - 1)
        if max_cut <= 0:
            continue
        sim_ir_cut = ir.model_copy(deep=True)
        for t in sim_ir_cut.tasks:
            if t.id == tid:
                t.duration = task.duration - max_cut
                break
        cut_res = solve_schedule(
            sim_ir_cut, time_limit_sec=2.0, scheduling_mode="member",
            project_start_date=cal.project_start_date,
        )
        if cut_res.status in ("OPTIMAL", "FEASIBLE") and cut_res.makespan < base_res.makespan:
            saved = base_res.makespan - cut_res.makespan
            meets = cut_res.makespan <= target_end
            cut_cal = calendar_finish(cal, cut_res.makespan)
            opt = RescueOption(
                id=f"rescue-reduce-{tid}",
                kind="reduce_duration",
                title=f"Giảm phạm vi \"{task.name}\" (-{max_cut} ngày)",
                description=f"Rút \"{task.name}\" từ {task.duration} xuống {task.duration - max_cut} ngày giúp dự án xong sớm hơn {saved} ngày.",
                days_saved=saved,
                new_makespan=cut_res.makespan,
                new_final_work_date=cut_cal.final_work_date,
                meets_deadline=meets,
                patch=RescuePatch(duration_updates={tid: task.duration - max_cut}),
            )
            if best_reduce is None or (opt.meets_deadline, opt.days_saved) > (best_reduce.meets_deadline, best_reduce.days_saved):
                best_reduce = opt
    if best_reduce is not None:
        candidates.append(best_reduce)

    # 4. Phương án lùi hạn chót tối thiểu (luôn có để đảm bảo giải pháp trung thực)
    base_cal = calendar_finish(cal, base_res.makespan)
    if base_cal.final_work_date is not None:
        candidates.append(RescueOption(
            id="rescue-extend",
            kind="extend_deadline",
            title=f"Lùi hạn chót tối thiểu (+{days_late} ngày)",
            description=f"Giữ nguyên công việc và phân công hiện tại, dời hạn chót sang {base_cal.final_work_date.strftime('%d/%m/%Y')} để khớp lịch.",
            days_saved=0,
            new_makespan=base_res.makespan,
            new_final_work_date=base_cal.final_work_date,
            meets_deadline=True,
            patch=RescuePatch(new_deadline=base_cal.final_work_date),
        ))

    # Xếp hạng: ưu tiên (đạt deadline & tiết kiệm ngày thực tế > lùi hạn), lấy Top 3
    candidates.sort(key=lambda o: (
        0 if (o.meets_deadline and o.kind != "extend_deadline") else 1 if o.days_saved > 0 else 2,
        -o.days_saved,
    ))
    return RescueResponse(base_makespan=base_res.makespan, days_late=days_late, options=candidates[:3])
