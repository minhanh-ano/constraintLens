"""Câu hỏi giả định "nếu việc X trễ thêm N ngày": góp ý từ người dùng thử ngày 26/12/2026."""
import unittest
from datetime import date, timedelta

from assistant import AssistantProject, AssistantRequest, PlannedTask, _delay_days, answer, project_delay
from application_guide import normalize
from models import DateRange, KanbanConfig, ProjectMember, SchedulingIR, Task, WorkCalendarConfig
from presets import DEMO_SCENARIOS
from solver import solve_schedule

START = date(2026, 12, 26)


def member_project(durations, deps, owners, **calendar):
    members = [ProjectMember(id=m, name=m) for m in sorted(set(owners))]
    tasks = [Task(id=f"T{i}", name=f"Việc số {i}", duration=d, dependencies=deps.get(f"T{i}", []), kanban_stage="Làm", assignee_id=o)
             for i, (d, o) in enumerate(zip(durations, owners), 1)]
    return SchedulingIR(project_name="Thử", team_capacity=len(members), kanban_config=KanbanConfig(stages=["Làm"], wip_limits={"Làm": 1}), tasks=tasks,
                        members=members, work_calendar=WorkCalendarConfig(**calendar))


def planned(ir, deadline=None):
    result = solve_schedule(ir, scheduling_mode="member", project_start_date=START)
    assert result.status == "OPTIMAL", result.errors
    day = lambda offset: START + timedelta(days=offset)
    return AssistantProject(ir=ir, target_deadline_date=deadline, final_work_date=day(result.makespan - 1),
                            schedule=[PlannedTask(id=t.id, start_date=day(t.start_day), end_date=day(t.end_day - 1))
                                      for t in result.scheduled_tasks])


def ask(message, project):
    return answer(AssistantRequest(message=message, project=project))


class DelayQuestionTests(unittest.TestCase):
    def setUp(self):
        self.ir = member_project([2, 3, 4], {"T2": ["T1"], "T3": ["T2"]}, ["An", "Bình", "An"])
        self.project = planned(self.ir, deadline=START + timedelta(days=10))  # xong ở ngày thứ 9, dư 2 ngày

    def test_delay_is_counted_before_answering(self):
        reply = ask("nếu Việc số 2 trễ thêm 3 ngày thì nhóm có kịp hạn không", self.project)
        self.assertEqual(reply.intent, "project_status")
        self.assertIn("trễ hạn 1 ngày", reply.answer)
        self.assertNotIn("Vẫn kịp", reply.answer)
        self.assertIn("Vẫn kịp hạn nộp, dư 0 ngày", ask("Việc số 2 chậm 2 ngày thì có kịp không?", self.project).answer)

    def test_never_guesses_when_the_scenario_is_unclear(self):
        self.assertIn("việc nào bị trễ 3 ngày", ask("nếu trễ 3 ngày thì có kịp hạn không", self.project).answer)
        self.assertIn("chưa tính được tình huống này", ask("nếu An nghỉ ốm thì nhóm có kịp hạn không", self.project).answer)
        no_plan = AssistantProject(ir=self.ir)
        self.assertIn("Chưa có lịch", ask("nếu Việc số 2 trễ 3 ngày thì có kịp hạn không", no_plan).answer)

    def test_plain_status_question_is_unchanged(self):
        self.assertIn("Vẫn kịp hạn nộp, dư 2 ngày", ask("Nhóm có kịp hạn không?", self.project).answer)

    def test_reads_the_number_of_days(self):
        for text, days in (("trễ thêm 3 ngày", 3), ("chậm hai ngày", 2), ("trễ 1 tuần", 7), ("kéo dài thêm 5 ngày", 5),
                           ("còn 3 ngày", None), ("trễ hạn không", None), ("trễ 0 ngày", None)):
            self.assertEqual(_delay_days(normalize(text)), days, text)

    def test_skips_days_off(self):
        ir = member_project([2, 3], {"T2": ["T1"]}, ["An", "Bình"], exclude_weekends=True, holidays=["2027-01-01"])
        ir.members[1].unavailable_ranges = [DateRange(start_date="2027-01-05", end_date="2027-01-05")]
        project = planned(ir)  # An làm 28–29/12, Bình làm 30, 31/12 và 04/01
        self.assertEqual(project.final_work_date, date(2027, 1, 4))
        self.assertEqual(project_delay(project, "T2", 1)["T2"], date(2027, 1, 6))
        self.assertEqual(project_delay(project, "T1", 1)["T2"], date(2027, 1, 6))

    def test_never_earlier_than_solver_and_never_breaks_order(self):
        for preset in DEMO_SCENARIOS.values():
            ir = preset.model_copy(deep=True)
            if not ir.members:
                ir.members = [ProjectMember(id=m, name=m) for m in ("a", "b", "c")]
            for index, task in enumerate(ir.tasks):
                if not task.effective_assignee_ids():
                    task.assignee_id = ir.members[index % len(ir.members)].id
            project = planned(ir)
            for late in ir.tasks[::3]:
                ends = project_delay(project, late.id, 3)
                slower = ir.model_copy(deep=True)
                next(t for t in slower.tasks if t.id == late.id).duration += 3
                self.assertGreaterEqual(max(ends.values()), planned(slower).final_work_date)
                for task in ir.tasks:
                    for dep in task.dependencies:
                        self.assertLessEqual(ends[dep] + timedelta(days=task.duration), ends[task.id])


if __name__ == "__main__":
    unittest.main()
