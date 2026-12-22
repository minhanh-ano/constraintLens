"""Tên thành viên và thông tin liên hệ không được rời máy chủ khi gọi Gemini."""
import asyncio
import json
import unittest
from datetime import date
from unittest.mock import patch

import parser
import phase3_ai
from models import KanbanConfig, ProjectMember, SchedulingIR, Task
from planning_draft import ClarificationAnswer, GeneratePlanningRequest, SuggestDurationRequest
from privacy import SHARED_NAME, member_aliases, redact, redact_contacts, restore_names
from project_calendar import ProjectCalendar
from solver import solve_schedule

CONTACTS = "an@gmail.com, 0912 345 678, AIzaSyA1234567890abcdefghijk"
LEAKS = ("Nguyễn", "nguyễn", "Bình", "bình", "an@gmail.com", "0912", "AIzaSy")
CALENDAR = ProjectCalendar(project_start_date=date(2026, 12, 1), target_deadline_date=date(2026, 12, 20))


def _ir() -> SchedulingIR:
    return SchedulingIR(
        project_name="Đồ án của Bình", team_capacity=2,
        kanban_config=KanbanConfig(stages=["Dev"], wip_limits={"Dev": 2}),
        members=[ProjectMember(id="M1", name="Nguyễn Văn An"), ProjectMember(id="M2", name="Bình")],
        tasks=[Task(id="T1", name="Làm API", duration=2, dependencies=[], kanban_stage="Dev", assignee_id="M1"),
               Task(id="T2", name="Gặp Bình để ghép", duration=3, dependencies=["T1"], kanban_stage="Dev", assignee_id="M2")],
    )


class RedactTests(unittest.TestCase):
    def test_names_round_trip(self):
        aliases = member_aliases(["Nguyễn Văn An", "Bình"])
        hidden = redact("nguyễn văn an đã xong, An chờ Binh", aliases)
        self.assertEqual(hidden, "Thành viên 1 đã xong, Thành viên 1 chờ Thành viên 2")
        self.assertEqual(restore_names("thành viên 1 chờ Thành viên 2", aliases), "Nguyễn Văn An chờ Bình")

    def test_more_than_nine_members_and_unknown_alias(self):
        aliases = member_aliases([f"Người{n}" for n in range(1, 12)])
        self.assertEqual(restore_names("Thành viên 11, Thành viên 1, Thành viên 99", aliases), "Người11, Người1, Thành viên 99")

    def test_shared_given_name_is_hidden_but_never_guessed(self):
        aliases = member_aliases(["Nguyễn An", "Trần An"])
        hidden = redact("An xong rồi", aliases)
        self.assertEqual(hidden, f"{SHARED_NAME} xong rồi")
        self.assertEqual(restore_names(hidden, aliases), hidden)

    def test_a_member_called_like_an_alias_is_not_swapped_twice(self):
        aliases = member_aliases(["Thành viên 2", "Lan"])
        self.assertEqual(redact("Thành viên 2 và Lan", aliases), "Thành viên 1 và Thành viên 2")

    def test_app_text_keeps_ordinary_words(self):
        aliases = member_aliases(["Chi", "An"])
        self.assertEqual(redact("Viết chi tiết an toàn cho Chi", aliases, typed_by_user=False), "Viết chi tiết an toàn cho Thành viên 1")

    def test_dates_are_not_phone_numbers(self):
        text = "Từ 01-12-2026 10 ngày, hạn 05.12.2026 5 việc, 2026-12-01"
        self.assertEqual(redact_contacts(text), text)
        self.assertNotIn("0912", redact_contacts("gọi 0912.345.678 hoặc +84 912 345 678"))


class OutgoingPromptTests(unittest.TestCase):
    """Bắt đúng nội dung sẽ gửi đi, ở từng tính năng."""

    def _capture(self, reply, call):
        sent = []

        def fake(prompt, schema, key):
            sent.append(prompt)
            return schema.model_validate(reply)

        with patch.object(phase3_ai, "_call_gemini_json", fake):
            result = call()
        self.assertEqual(len(sent), 1)
        for leak in LEAKS:
            self.assertNotIn(leak, sent[0])
        return sent[0], result

    def test_breakdown(self):
        request = phase3_ai.TaskBreakdownRequest(
            task_name=f"Bình làm API ({CONTACTS})", duration=4, project_name="Đồ án của Bình",
            existing_task_names=["Họp với Nguyễn Văn An"], member_names=["Nguyễn Văn An", "Bình"])
        _, result = self._capture({"subtasks": [{"name": "Thành viên 2 viết API", "duration": 2}], "reason": "Hợp với Thành viên 2"},
                                  lambda: phase3_ai.breakdown_task(request, "k"))
        self.assertEqual((result.subtasks[0].name, result.reason), ("Bình viết API", "Hợp với Bình"))

    def test_standup(self):
        request = phase3_ai.StandupProgressRequest(ir=_ir(), calendar=CALENDAR, as_of_date=date(2026, 12, 3),
                                                   note_text=f"nguyễn văn an xong T1, bình đang làm T2 ({CONTACTS})")
        _, result = self._capture({"updates": [{"task_id": "T1", "suggested_status": "Done", "evidence": "Thành viên 1 xong T1"}],
                                   "unmatched_notes": ["Thành viên 2 bận"]}, lambda: phase3_ai.parse_standup_progress(request, "k"))
        self.assertEqual(result.updates[0].evidence, "Nguyễn Văn An xong T1")
        self.assertEqual(result.unmatched_notes, ["Bình bận"])

    def test_what_if(self):
        request = phase3_ai.WhatIfNLRequest(ir=_ir(), calendar=CALENDAR, question=f"Bình làm T2 nhanh hơn 1 ngày thì sao? {CONTACTS}")
        _, result = self._capture({"duration_deltas": [{"task_id": "T2", "days": -1}]}, lambda: phase3_ai.run_what_if_nl(request, "k"))
        self.assertIn("Bình", result.question)
        self.assertEqual(result.source, "gemini")

    def test_weekly_report(self):
        ir = _ir()
        request = phase3_ai.WeeklyReportRequest(ir=ir, calendar=CALENDAR, tone="report", scheduled_tasks=solve_schedule(ir).scheduled_tasks)
        sent, result = self._capture({"title": "Tuần 1", "markdown": "Thành viên 2 còn 3 ngày", "risks": ["Thành viên 1 nhiều việc"]},
                                     lambda: phase3_ai.generate_weekly_report(request, "k"))
        self.assertIn("Thành viên 1", sent)
        self.assertEqual((result.markdown, result.risks), ("Bình còn 3 ngày", ["Nguyễn Văn An nhiều việc"]))

    def test_planning_calls_hide_contacts(self):
        sent = []

        async def stop(content, *args, **kwargs):
            sent.append(content)
            raise RuntimeError

        def stop_sync(content, *args, **kwargs):
            sent.append(content)
            raise RuntimeError

        plan = GeneratePlanningRequest(prompt=f"Làm web. {CONTACTS}", clarifications=[
            ClarificationAnswer(id="Q1", question="Liên hệ ai?", answer=CONTACTS)])
        duration = SuggestDurationRequest(project_name="Web", task_name=f"Gọi {CONTACTS}", category="Họp", prerequisites=[])
        with patch.object(parser, "_generate_planning_output", stop), patch.object(parser, "_generate_json", stop_sync):
            for call in (parser.clarify_project(plan.prompt, "k"), parser.propose_project_plan(plan, "k"),
                         parser.suggest_task_duration(duration, "k")):
                with self.assertRaises(RuntimeError):
                    asyncio.run(call)
            for call in (parser.parse_project_draft, parser.parse_kanban_prompt):
                with self.assertRaises(RuntimeError):
                    call(plan.prompt, "k")
        self.assertEqual(len(sent), 5)
        for content in sent:
            for leak in ("an@gmail.com", "0912", "AIzaSy"):
                self.assertNotIn(leak, content)
        json.loads(sent[1])
        json.loads(sent[2])


if __name__ == "__main__":
    unittest.main()
