"""Kiểm thử tự động cho Giai đoạn 3 AI (phase3_ai.py và 4 endpoint /api/ai/*)."""
from __future__ import annotations

import unittest
from datetime import date

from fastapi.testclient import TestClient

import api
from models import DateRange, KanbanConfig, ProjectMember, SchedulingIR, Task, WorkCalendarConfig
from phase3_ai import (
    StandupProgressRequest,
    TaskBreakdownRequest,
    WeeklyReportRequest,
    WhatIfNLRequest,
    breakdown_task,
    generate_weekly_report,
    parse_standup_progress,
    run_what_if_nl,
)
from project_calendar import ProjectCalendar
from solver import solve_schedule


def _demo_ir() -> SchedulingIR:
    return SchedulingIR(
        project_name="Đồ án Web E-Commerce",
        team_capacity=4,
        kanban_config=KanbanConfig(stages=["Design", "Coding", "Testing"], wip_limits={"Design": 2, "Coding": 2, "Testing": 2}),
        members=[
            ProjectMember(id="M1", name="An", skills=["Design", "Frontend"]),
            ProjectMember(id="M2", name="Bình", skills=["Backend", "Design"]),
            ProjectMember(id="M3", name="Chi", skills=["Backend", "Frontend"]),
            ProjectMember(id="M4", name="Dũng", skills=["Testing", "QA"]),
        ],
        work_calendar=WorkCalendarConfig(exclude_weekends=False),
        tasks=[
            Task(id="T1", name="Thiết kế UI/UX", duration=3, dependencies=[], kanban_stage="Design", assignee_id="M1", required_skills=["Design"]),
            Task(id="T2", name="Thiết kế DB Schema", duration=2, dependencies=[], kanban_stage="Design", assignee_id="M2", required_skills=["Backend"]),
            Task(id="T3", name="API Backend Auth", duration=5, dependencies=["T1", "T2"], kanban_stage="Coding", assignee_id="M3", required_skills=["Backend"]),
            Task(id="T4", name="API Backend Cart", duration=4, dependencies=["T2"], kanban_stage="Coding", assignee_id="M3", required_skills=["Backend"]),
            Task(id="T5", name="Kiểm thử tích hợp", duration=2, dependencies=["T3", "T4"], kanban_stage="Testing", assignee_id="M4", required_skills=["Testing"]),
        ],
    )


class Phase3AITests(unittest.TestCase):
    def test_breakdown_suggests_skills_and_subtasks_offline(self):
        res = breakdown_task(
            TaskBreakdownRequest(
                task_name="Xây dựng API thanh toán & giỏ hàng",
                duration=6,
                category="Coding",
                project_name="Web E-Commerce",
                available_skills=["Backend", "Frontend", "Testing"],
            ),
            api_key="",
        )
        self.assertEqual(res.source, "rule")
        self.assertIn("Backend", res.suggested_skills)
        self.assertGreaterEqual(len(res.subtasks), 2)
        self.assertEqual(sum(s.duration for s in res.subtasks), 6)
        self.assertFalse(res.subtasks[0].depends_on_previous)

    def test_standup_progress_parses_done_yesterday_and_remaining_days(self):
        ir = _demo_ir()
        cal = ProjectCalendar(project_start_date=date(2026, 12, 11), target_deadline_date=date(2026, 12, 30))
        note = "An đã xong T1 hôm qua. Bình đang làm Thiết kế DB Schema còn 1 ngày nữa. T3 mới bắt đầu còn khoảng 4 ngày."
        res = parse_standup_progress(
            StandupProgressRequest(ir=ir, calendar=cal, as_of_date=date(2026, 12, 14), note_text=note, locked_task_ids=[]),
            api_key="",
        )
        by_id = {u.task_id: u for u in res.updates}
        self.assertIn("T1", by_id)
        self.assertEqual(by_id["T1"].suggested_status, "Done")
        self.assertEqual(by_id["T1"].actual_finish_date, date(2026, 12, 13))
        self.assertIn("T2", by_id)
        self.assertEqual(by_id["T2"].suggested_status, "Doing")
        self.assertEqual(by_id["T2"].remaining_duration, 1)
        self.assertIn("T3", by_id)
        self.assertEqual(by_id["T3"].suggested_status, "Doing")
        self.assertEqual(by_id["T3"].remaining_duration, 4)

    def test_standup_progress_ignores_locked_tasks(self):
        ir = _demo_ir()
        cal = ProjectCalendar(project_start_date=date(2026, 12, 11), target_deadline_date=date(2026, 12, 30))
        res = parse_standup_progress(
            StandupProgressRequest(ir=ir, calendar=cal, as_of_date=date(2026, 12, 14), note_text="T1 xong hôm nay", locked_task_ids=["T1"]),
            api_key="",
        )
        self.assertEqual(res.updates, [])

    def test_what_if_nl_translates_vietnamese_and_runs_real_cpsat(self):
        ir = _demo_ir()
        cal = ProjectCalendar(project_start_date=date(2026, 12, 11), target_deadline_date=date(2026, 12, 22))
        res = run_what_if_nl(
            WhatIfNLRequest(
                ir=ir,
                calendar=cal,
                question="Nếu thêm 1 bạn Backend và rút ngắn T3 2 ngày thì có kịp hạn không?",
            ),
            api_key="",
        )
        self.assertEqual(res.simulation.status, "OPTIMAL")
        self.assertGreaterEqual(len(res.interpreted_changes), 2)
        self.assertLess(res.simulation.simulated_makespan, res.simulation.baseline_makespan)
        self.assertIn("Kịp hạn", res.explanation)

    def test_weekly_report_generates_grounded_messenger_and_formal_reports(self):
        ir = _demo_ir()
        ir.members[0].unavailable_ranges.append(DateRange(start_date=date(2026, 12, 16), end_date=date(2026, 12, 16), note="Bận thi"))
        cal = ProjectCalendar(project_start_date=date(2026, 12, 11), target_deadline_date=date(2026, 12, 30))
        solved = solve_schedule(ir, scheduling_mode="member", project_start_date=cal.project_start_date)

        chat_rep = generate_weekly_report(
            WeeklyReportRequest(ir=ir, calendar=cal, scheduled_tasks=solved.scheduled_tasks, tone="messenger"),
            api_key="",
        )
        self.assertIn("Đồ án Web E-Commerce", chat_rep.markdown)
        self.assertIn("T3", chat_rep.markdown)
        self.assertTrue(any("Bận thi" in r for r in chat_rep.risks))

        formal_rep = generate_weekly_report(
            WeeklyReportRequest(ir=ir, calendar=cal, scheduled_tasks=solved.scheduled_tasks, tone="report"),
            api_key="",
        )
        self.assertIn("## 1. Tóm tắt tình hình", formal_rep.markdown)
        self.assertIn("## 3. Khối lượng theo thành viên", formal_rep.markdown)

    def test_phase3_api_endpoints_end_to_end(self):
        client = TestClient(api.app)
        ir_json = _demo_ir().model_dump(mode="json")
        cal_json = {"project_start_date": "2026-12-11", "target_deadline_date": "2026-12-22"}

        r1 = client.post("/api/ai/breakdown", json={"task_name": "API Backend Auth", "duration": 5, "category": "Coding"})
        self.assertEqual(r1.status_code, 200)
        self.assertGreaterEqual(len(r1.json()["subtasks"]), 2)

        r2 = client.post("/api/ai/standup-progress", json={
            "ir": ir_json, "calendar": cal_json, "as_of_date": "2026-12-13",
            "note_text": "T1 đã xong hôm nay, T2 còn 1 ngày",
        })
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(len(r2.json()["updates"]), 2)

        r3 = client.post("/api/ai/what-if-nl", json={
            "ir": ir_json, "calendar": cal_json,
            "question": "Nếu thêm 1 bạn Backend thì xong ngày nào?",
        })
        self.assertEqual(r3.status_code, 200)
        self.assertEqual(r3.json()["simulation"]["status"], "OPTIMAL")

        r4 = client.post("/api/ai/weekly-report", json={
            "ir": ir_json, "calendar": cal_json, "tone": "messenger",
        })
        self.assertEqual(r4.status_code, 200)
        self.assertIn("Đồ án Web E-Commerce", r4.json()["markdown"])


if __name__ == "__main__":
    unittest.main()
