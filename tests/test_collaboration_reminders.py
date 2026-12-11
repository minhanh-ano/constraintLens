import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

import api
from models import ActivityEntry, ChecklistItem, KanbanConfig, ProjectMember, ReminderSettings, SchedulingIR, Task, TaskComment, TaskLink
from solver import solve_schedule
from validator import validate_ir


class TestCollaborationAndReminders(unittest.TestCase):
    def test_task_and_ir_optional_collaboration_fields(self):
        ir = SchedulingIR(
            project_name="Dự án Cộng tác",
            team_capacity=2,
            kanban_config=KanbanConfig(stages=["Design", "Coding"], wip_limits={"Design": 2, "Coding": 2}),
            members=[
                ProjectMember(id="m1", name="An"),
                ProjectMember(id="m2", name="Bình"),
            ],
            tasks=[
                Task(
                    id="T1",
                    name="Thiết kế Figma",
                    duration=2,
                    dependencies=[],
                    kanban_stage="Design",
                    assignee_id="m1",
                    notes="Chốt màu chủ đạo trước khi code.",
                    links=[TaskLink(title="Figma", url="figma.com/file/demo")],
                    checklist=[
                        ChecklistItem(id="c1", text="Trang chủ", done=True),
                        ChecklistItem(id="c2", text="Trang lịch", done=False),
                    ],
                    comments=[
                        TaskComment(id="cm1", author="An", text="Đã cập nhật bản v2", created_at="2026-12-12T09:00:00Z")
                    ],
                ),
                Task(
                    id="T2",
                    name="Code giao diện",
                    duration=3,
                    dependencies=["T1"],
                    kanban_stage="Coding",
                    assignee_id="m2",
                ),
            ],
            activity_log=[
                ActivityEntry(id="a1", actor="An", action='Thêm công việc "T1"', created_at="2026-12-12T08:00:00Z")
            ],
            reminder_settings=ReminderSettings(lead_days=2, browser_enabled=True, discord_webhook_url=""),
        )
        self.assertEqual(ir.tasks[0].links[0].url, "https://figma.com/file/demo")
        self.assertEqual(ir.tasks[1].notes, "")
        self.assertEqual(ir.tasks[1].checklist, [])
        self.assertEqual(validate_ir(ir, require_assignments=True), [])

        res = solve_schedule(ir, scheduling_mode="member")
        self.assertEqual(res.status, "OPTIMAL")
        self.assertEqual(res.makespan, 5)

    def test_webhook_rejects_non_discord_url(self):
        client = TestClient(api.app)
        resp = client.post(
            "/api/reminders/webhook",
            json={"webhook_url": "http://127.0.0.1:8000/internal", "message": "Hello"},
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("Discord Webhook", resp.json()["detail"])

    def test_webhook_sends_to_discord_successfully(self):
        client = TestClient(api.app)
        mock_resp = MagicMock()
        mock_resp.status = 204
        mock_resp.__enter__.return_value = mock_resp
        mock_resp.__exit__.return_value = False

        with patch("api.urllib.request.urlopen", return_value=mock_resp) as mocked:
            resp = client.post(
                "/api/reminders/webhook",
                json={
                    "webhook_url": "https://discord.com/api/webhooks/123456/token-abc",
                    "message": "🔔 Nhắc việc: T1 đến hạn ngày mai!",
                    "project_name": "Đồ án Demo",
                },
            )
            self.assertEqual(resp.status_code, 200)
            self.assertTrue(resp.json()["sent"])
            mocked.assert_called_once()


if __name__ == "__main__":
    unittest.main()
