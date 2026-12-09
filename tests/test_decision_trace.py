import unittest

from fastapi.testclient import TestClient

import api
from decision_trace import verify_schedule
from models import SchedulingIR
from solver import solve_schedule


def _ir(**overrides):
    data = {
        "project_name": "Thử",
        "team_capacity": 2,
        "kanban_config": {"stages": ["Coding"], "wip_limits": {}},
        "members": [{"id": "m1", "name": "An"}, {"id": "m2", "name": "Bình"}],
        "tasks": [
            {"id": "T1", "name": "A", "duration": 2, "dependencies": [], "kanban_stage": "Coding", "assignee_id": "m1"},
            {"id": "T2", "name": "B", "duration": 3, "dependencies": ["T1"], "kanban_stage": "Coding", "assignee_id": "m2"},
            {"id": "T3", "name": "C", "duration": 1, "dependencies": [], "kanban_stage": "Coding", "assignee_id": "m1"},
        ],
    }
    data.update(overrides)
    return data


class DecisionTraceTests(unittest.TestCase):
    def test_solve_returns_three_ok_steps(self):
        response = TestClient(api.app).post("/api/solve", json={"ir": _ir(), "scheduling_mode": "member"})
        self.assertEqual(response.status_code, 200)
        trace = response.json()["trace"]
        self.assertEqual([step["stage"] for step in trace], ["validate", "solve", "verify"])
        self.assertTrue(all(step["status"] == "ok" for step in trace))

    def test_invalid_input_skips_solver_and_verifier(self):
        bad = _ir()
        bad["tasks"][0]["dependencies"] = ["T2"]  # vòng lặp T1 <-> T2
        trace = TestClient(api.app).post("/api/solve", json={"ir": bad, "scheduling_mode": "member"}).json()["trace"]
        self.assertEqual([step["status"] for step in trace], ["error", "skipped", "skipped"])

    def test_verifier_catches_tampered_schedule(self):
        ir = SchedulingIR.model_validate(_ir())
        result = solve_schedule(ir, scheduling_mode="member")
        self.assertEqual(verify_schedule(ir, result), [])
        broken = result.model_copy(deep=True)
        t2 = next(item for item in broken.scheduled_tasks if item.id == "T2")
        t2.start_day, t2.end_day = 0, 3
        problems = verify_schedule(ir, broken)
        self.assertTrue(any("trước khi T1 xong" in problem for problem in problems))


if __name__ == "__main__":
    unittest.main()
