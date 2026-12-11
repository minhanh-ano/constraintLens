import unittest
from datetime import date

from fastapi.testclient import TestClient

import api
from decision_trace import verify_schedule
from models import DateRange, KanbanConfig, ProjectMember, SchedulingIR, Task, WorkCalendarConfig
from phase2_cpsat import (
    AutoAssignRequest,
    RescueRequest,
    WhatIfRequest,
    auto_assign_schedule,
    propose_deadline_rescue,
    simulate_what_if,
)
from project_calendar import ProjectCalendar, date_at_offset
from solver import solve_schedule


def _sample_ir(
    *,
    members: list[ProjectMember] | None = None,
    tasks: list[Task] | None = None,
    exclude_weekends: bool = False,
    holidays: list[date] | None = None,
) -> SchedulingIR:
    return SchedulingIR(
        project_name="Phase 2 CP-SAT Test",
        team_capacity=max(1, len(members or [])),
        kanban_config=KanbanConfig(stages=["Design", "Coding", "Testing"], wip_limits={}),
        members=members or [
            ProjectMember(id="M1", name="An", skills=["Design", "Frontend"]),
            ProjectMember(id="M2", name="Bình", skills=["Backend"]),
            ProjectMember(id="M3", name="Chi", skills=["Testing", "Frontend"]),
        ],
        tasks=tasks or [
            Task(id="T1", name="UI Design", duration=2, dependencies=[], kanban_stage="Design", assignee_id="M1", required_skills=["Design"]),
            Task(id="T2", name="API Auth", duration=3, dependencies=[], kanban_stage="Coding", assignee_id="M2", required_skills=["Backend"]),
            Task(id="T3", name="Web Checkout", duration=2, dependencies=["T1", "T2"], kanban_stage="Coding", assignee_id="M1", required_skills=["Frontend"]),
            Task(id="T4", name="QA Test", duration=2, dependencies=["T3"], kanban_stage="Testing", assignee_id="M3", required_skills=["Testing"]),
        ],
        work_calendar=WorkCalendarConfig(exclude_weekends=exclude_weekends, holidays=holidays or []),
    )


class Phase2WorkingCalendarTests(unittest.TestCase):
    def test_exclude_weekends_skips_saturday_sunday_and_handles_long_task(self):
        # 2026-12-11 là Thứ Sáu; việc dài 7 ngày làm việc phải đi qua 2 kỳ cuối tuần:
        # T6(11), [T7,CN], T2-T6(14-18 = 5 ngày), [T7,CN], T2(21 = ngày thứ 7) -> end_day_exclusive = 11 (22/12)
        start = date(2026, 12, 11)
        ir = _sample_ir(
            members=[ProjectMember(id="M1", name="An")],
            tasks=[Task(id="T1", name="Long Work", duration=7, dependencies=[], kanban_stage="Coding", assignee_id="M1")],
            exclude_weekends=True,
        )
        res = solve_schedule(ir, scheduling_mode="member", project_start_date=start)
        self.assertEqual(res.status, "OPTIMAL")
        self.assertEqual(res.scheduled_tasks[0].start_day, 0)
        self.assertEqual(res.scheduled_tasks[0].end_day, 11)
        self.assertEqual(date_at_offset(start, res.scheduled_tasks[0].end_day - 1), date(2026, 12, 21))
        self.assertEqual(verify_schedule(ir, res, project_start_date=start), [])

    def test_member_pto_and_holidays_are_avoided(self):
        # Start Mon 2026-12-14; holiday 15/12; An PTO 16-17/12; task 2 ngày -> làm 14/12 và 18/12 (end_day=5)
        start = date(2026, 12, 14)
        ir = _sample_ir(
            members=[ProjectMember(
                id="M1", name="An",
                unavailable_ranges=[DateRange(start_date=date(2026, 12, 16), end_date=date(2026, 12, 17), note="Bận thi")],
            )],
            tasks=[Task(id="T1", name="Design", duration=2, dependencies=[], kanban_stage="Design", assignee_id="M1")],
            holidays=[date(2026, 12, 15)],
        )
        res = solve_schedule(ir, scheduling_mode="member", project_start_date=start)
        self.assertEqual(res.status, "OPTIMAL")
        self.assertEqual(res.scheduled_tasks[0].start_day, 0)
        self.assertEqual(res.scheduled_tasks[0].end_day, 5)
        self.assertEqual(verify_schedule(ir, res, project_start_date=start), [])


class Phase2AutoAssignTests(unittest.TestCase):
    def test_auto_assign_matches_skills_and_balances_workload(self):
        members = [
            ProjectMember(id="M1", name="An", skills=["Design"]),
            ProjectMember(id="M2", name="Bình", skills=["Backend"]),
            ProjectMember(id="M3", name="Chi", skills=["Backend"]),
        ]
        tasks = [
            Task(id="T1", name="UI", duration=2, dependencies=[], kanban_stage="Design", required_skills=["Design"]),
            Task(id="T2", name="API A", duration=3, dependencies=[], kanban_stage="Coding", required_skills=["Backend"]),
            Task(id="T3", name="API B", duration=3, dependencies=[], kanban_stage="Coding", required_skills=["Backend"]),
        ]
        ir = _sample_ir(members=members, tasks=tasks)
        res = auto_assign_schedule(AutoAssignRequest(ir=ir, reassign_existing=True))
        self.assertEqual(res.status, "OPTIMAL")
        self.assertEqual(res.assignments["T1"], "M1")
        # T2 và T3 phải chia đều cho M2 và M3 (mỗi người 1 việc -> makespan=3, spread=1)
        self.assertNotEqual(res.assignments["T2"], res.assignments["T3"])
        self.assertEqual({res.assignments["T2"], res.assignments["T3"]}, {"M2", "M3"})
        self.assertEqual(res.makespan, 3)
        self.assertEqual(res.workload_spread, 1)

    def test_auto_assign_preserves_locked_and_warns_on_missing_skill(self):
        members = [ProjectMember(id="M1", name="An", skills=["Design"]), ProjectMember(id="M2", name="Bình", skills=["Backend"])]
        tasks = [
            Task(id="T1", name="Locked", duration=2, dependencies=[], kanban_stage="Design", assignee_id="M1", status="Doing"),
            Task(id="T2", name="Quantum ML", duration=2, dependencies=[], kanban_stage="Coding", required_skills=["Quantum"]),
        ]
        ir = _sample_ir(members=members, tasks=tasks)
        res = auto_assign_schedule(AutoAssignRequest(ir=ir, reassign_existing=True, locked_task_ids=["T1"]))
        self.assertEqual(res.status, "OPTIMAL")
        self.assertEqual(res.assignments["T1"], "M1")
        self.assertTrue(any("Quantum" in w for w in res.warnings))


class Phase2WhatIfAndRescueTests(unittest.TestCase):
    def test_what_if_adding_member_reduces_makespan(self):
        # 1 người làm 2 việc song song 4 + 4 = 8 ngày; thêm 1 người giả định -> còn 4 ngày
        ir = _sample_ir(
            members=[ProjectMember(id="M1", name="An")],
            tasks=[
                Task(id="T1", name="Module A", duration=4, dependencies=[], kanban_stage="Coding", assignee_id="M1"),
                Task(id="T2", name="Module B", duration=4, dependencies=[], kanban_stage="Coding", assignee_id="M1"),
            ],
        )
        cal = ProjectCalendar(project_start_date=date(2026, 12, 14), target_deadline_date=date(2026, 12, 18))
        res = simulate_what_if(WhatIfRequest(
            ir=ir, calendar=cal,
            extra_members=[ProjectMember(id="M2", name="Bình")],
            auto_assign_extra=True,
        ))
        self.assertEqual(res.status, "OPTIMAL")
        self.assertEqual(res.baseline_makespan, 8)
        self.assertEqual(res.simulated_makespan, 4)
        self.assertEqual(res.makespan_delta, -4)

    def test_deadline_rescue_returns_actionable_top3_options(self):
        # Cả 2 việc độc lập (4 ngày, 4 ngày) giao hết cho M1 dù M2 rảnh -> makespan=8, deadline=5 ngày (trễ 3 ngày)
        ir = _sample_ir(
            members=[ProjectMember(id="M1", name="An"), ProjectMember(id="M2", name="Bình")],
            tasks=[
                Task(id="T1", name="Module A", duration=4, dependencies=[], kanban_stage="Coding", assignee_id="M1"),
                Task(id="T2", name="Module B", duration=4, dependencies=[], kanban_stage="Coding", assignee_id="M1"),
            ],
        )
        cal = ProjectCalendar(project_start_date=date(2026, 12, 14), target_deadline_date=date(2026, 12, 18))
        res = propose_deadline_rescue(RescueRequest(ir=ir, calendar=cal))
        self.assertEqual(res.base_makespan, 8)
        self.assertEqual(res.days_late, 3)
        self.assertGreaterEqual(len(res.options), 2)
        self.assertLessEqual(len(res.options), 3)
        # Phương án đầu tiên phải là tái phân công đạt deadline (giảm 4 ngày)
        self.assertEqual(res.options[0].kind, "auto_reassign")
        self.assertTrue(res.options[0].meets_deadline)
        self.assertEqual(res.options[0].days_saved, 4)

    def test_phase2_api_endpoints_work_end_to_end(self):
        client = TestClient(api.app)
        ir = _sample_ir().model_dump(mode="json")
        cal = {"project_start_date": "2026-12-14", "target_deadline_date": "2026-12-16"}

        r_auto = client.post("/api/auto-assign", json={"ir": ir, "calendar": cal, "reassign_existing": True})
        self.assertEqual(r_auto.status_code, 200)
        self.assertEqual(r_auto.json()["status"], "OPTIMAL")

        r_whatif = client.post("/api/what-if", json={"ir": ir, "calendar": cal, "duration_deltas": {"T2": -1}})
        self.assertEqual(r_whatif.status_code, 200)
        self.assertEqual(r_whatif.json()["status"], "OPTIMAL")

        r_rescue = client.post("/api/rescue", json={"ir": ir, "calendar": cal})
        self.assertEqual(r_rescue.status_code, 200)
        self.assertGreater(len(r_rescue.json()["options"]), 0)

    def test_multi_assignee_blocks_all_members_and_merges_pto(self):
        # T1 là việc khó cần cả M1 và M2 cùng làm (2 ngày làm việc).
        # Start = Thứ 6 2026-12-11. Nghỉ T7 (12/12), CN (13/12). M2 bận Thứ 2 (14/12).
        # -> Ngày làm việc chung của M1 & M2: offset 0 (T6 11/12) và offset 4 (T3 15/12) -> end_day = 5!
        # T2 (M1, 1 ngày) và T3 (M2, 1 ngày) không thể chạy trùng T1, nhưng có thể chạy song song sau T1.
        ir = SchedulingIR(
            project_name="Hard Task Collab",
            team_capacity=2,
            kanban_config=KanbanConfig(stages=["Coding"], wip_limits={"Coding": 2}),
            members=[
                ProjectMember(id="M1", name="An"),
                ProjectMember(
                    id="M2", name="Bình",
                    unavailable_ranges=[DateRange(start_date=date(2026, 12, 14), end_date=date(2026, 12, 14), note="Bận thi")],
                ),
            ],
            work_calendar=WorkCalendarConfig(exclude_weekends=True),
            tasks=[
                Task(id="T1", name="Việc khó chung", duration=2, dependencies=[], kanban_stage="Coding", assignee_id="M1", assignee_ids=["M1", "M2"]),
                Task(id="T2", name="Việc riêng An", duration=1, dependencies=[], kanban_stage="Coding", assignee_id="M1"),
                Task(id="T3", name="Việc riêng Bình", duration=1, dependencies=[], kanban_stage="Coding", assignee_id="M2"),
            ],
        )
        start = date(2026, 12, 11)
        res = solve_schedule(ir, scheduling_mode="member", project_start_date=start)
        self.assertEqual(res.status, "OPTIMAL")
        by_id = {t.id: t for t in res.scheduled_tasks}
        self.assertEqual(by_id["T1"].assignee_ids, ["M1", "M2"])
        self.assertEqual(len(by_id["T1"].working_days), 2)
        # Không trùng khoảng thời gian giữa T1 với T2 (cùng M1) hoặc T3 (cùng M2)
        self.assertTrue(by_id["T2"].end_day <= by_id["T1"].start_day or by_id["T2"].start_day >= by_id["T1"].end_day)
        self.assertTrue(by_id["T3"].end_day <= by_id["T1"].start_day or by_id["T3"].start_day >= by_id["T1"].end_day)
        self.assertEqual(verify_schedule(ir, res, project_start_date=start), [])

    def test_multi_assignee_validation_and_auto_assign_preservation(self):
        from validator import validate_ir

        # 1. Validator bắt lỗi nếu 1 co-assignee không tồn tại
        bad_ir = SchedulingIR(
            project_name="Bad Co-Assignee",
            team_capacity=2,
            kanban_config=KanbanConfig(stages=["Coding"], wip_limits={"Coding": 2}),
            members=[ProjectMember(id="M1", name="An")],
            tasks=[Task(id="T1", name="Hard", duration=2, kanban_stage="Coding", assignee_ids=["M1", "M99"])],
        )
        errs = validate_ir(bad_ir, require_assignments=True)
        self.assertTrue(any("M99" in e for e in errs))

        # 2. Auto-assign giữ nguyên nhóm 2 người của việc khó và xếp việc chưa gán quanh cả 2 người
        ir = SchedulingIR(
            project_name="Keep Hard Team",
            team_capacity=3,
            kanban_config=KanbanConfig(stages=["Coding"], wip_limits={"Coding": 3}),
            members=[
                ProjectMember(id="M1", name="An"),
                ProjectMember(id="M2", name="Bình"),
                ProjectMember(id="M3", name="Chi"),
            ],
            tasks=[
                Task(id="T1", name="Core Architecture", duration=3, kanban_stage="Coding", assignee_ids=["M1", "M2"]),
                Task(id="T2", name="Helper Task", duration=3, kanban_stage="Coding", assignee_id=None),
            ],
        )
        res = auto_assign_schedule(AutoAssignRequest(ir=ir, reassign_existing=True))
        self.assertEqual(res.status, "OPTIMAL")
        # T2 phải được giao cho Chi (M3) để chạy song song với T1 (M1+M2) -> makespan = 3 thay vì 6!
        self.assertEqual(res.assignments["T2"], "M3")
        self.assertEqual(res.makespan, 3)
        t1_sched = next(t for t in res.result.scheduled_tasks if t.id == "T1")
        self.assertEqual(t1_sched.assignee_ids, ["M1", "M2"])

    def test_recovery_accepts_working_days_and_multi_assignee_snapshots(self):
        client = TestClient(api.app)
        # Snapshot có nghỉ cuối tuần (duration=2 nhưng span=4: [0, 3]) và gán 2 người [M1, M2] cho T1
        payload = {
            "context_ref": "ctx-multi-cal",
            "question": "Tại sao lịch thay đổi?",
            "accepted": None,
            "proposal": {
                "project_ref": "p1",
                "snapshot_ref": "p1-s1",
                "calendar": {"project_start_date": "2026-12-11", "target_deadline_date": "2026-12-20"},
                "status": "OPTIMAL",
                "tasks": [
                    {"id": "T1", "name": "Việc khó", "estimated_duration": 2, "dependencies": [], "assignee_id": "M1", "assignee_ids": ["M1", "M2"], "status": "To Do"},
                    {"id": "T2", "name": "Việc của Bình", "estimated_duration": 1, "dependencies": [], "assignee_id": "M2", "status": "To Do"},
                ],
                "scheduled_tasks": [
                    {"task_id": "T1", "start_day": 0, "end_day": 4, "earliest_ready_day": 0, "queue_wait_days": 0, "working_days": [0, 3]},
                    {"task_id": "T2", "start_day": 4, "end_day": 5, "earliest_ready_day": 0, "queue_wait_days": 4},
                ],
                "progress": None,
            },
        }
        res = client.post("/api/recovery/explain", json=payload)
        self.assertEqual(res.status_code, 200)
        body = res.json()
        # Phải phát hiện shared_assignee của M2 giữa T1 và T2 và giải thích được lý do T2 phải chờ
        shared_facts = [f for f in body["facts"] if f["kind"] == "shared_assignee" and f["data"].get("assignee_id") == "M2"]
        self.assertEqual(len(shared_facts), 1)
        self.assertEqual(shared_facts[0]["data"]["scheduled_order"], ["T1", "T2"])

        # Nếu cố tình xếp T2 trùng với T1 (cùng M2) thì validator của Recovery vẫn phải chặn (422)
        bad_payload = {**payload, "proposal": {**payload["proposal"], "scheduled_tasks": [
            {"task_id": "T1", "start_day": 0, "end_day": 4, "earliest_ready_day": 0, "queue_wait_days": 0, "working_days": [0, 3]},
            {"task_id": "T2", "start_day": 1, "end_day": 2, "earliest_ready_day": 0, "queue_wait_days": 1},
        ]}}
        bad_res = client.post("/api/recovery/explain", json=bad_payload)
        self.assertEqual(bad_res.status_code, 422)

    def test_downstream_member_without_pto_remains_feasible_after_staggered_upstream_pto(self):
        # Regression test: M1+M2 có nhiều ngày bận/lễ/cuối tuần liên tiếp đẩy T2 sang tuần sau;
        # M3 (không có PTO) làm T4 phụ thuộc T2 vẫn phải có đủ miền ngày để giải OPTIMAL.
        ir = SchedulingIR(
            project_name="Staggered PTO Horizon",
            team_capacity=3,
            kanban_config=KanbanConfig(stages=["Coding", "Testing"], wip_limits={"Coding": 2, "Testing": 2}),
            members=[
                ProjectMember(id="M1", name="An", unavailable_ranges=[DateRange(start_date=date(2026, 12, 15), end_date=date(2026, 12, 16))]),
                ProjectMember(id="M2", name="Bình", unavailable_ranges=[DateRange(start_date=date(2026, 12, 17), end_date=date(2026, 12, 17))]),
                ProjectMember(id="M3", name="Chi"),
            ],
            work_calendar=WorkCalendarConfig(exclude_weekends=True, holidays=[date(2026, 12, 18)]),
            tasks=[
                Task(id="T2", name="Core", duration=3, dependencies=[], kanban_stage="Coding", assignee_id="M1", assignee_ids=["M1", "M2"]),
                Task(id="T3", name="Helper", duration=2, dependencies=[], kanban_stage="Coding", assignee_id="M2"),
                Task(id="T4", name="QA", duration=2, dependencies=["T2", "T3"], kanban_stage="Testing", assignee_id="M3"),
            ],
        )
        start = date(2026, 12, 14)
        res = solve_schedule(ir, scheduling_mode="member", project_start_date=start)
        self.assertEqual(res.status, "OPTIMAL")
        self.assertEqual(verify_schedule(ir, res, project_start_date=start), [])


if __name__ == "__main__":
    unittest.main()
