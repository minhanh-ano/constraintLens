import json
import unittest

from benchmarks.run_baselines import (
    GREEDY_RULES, ROOT, greedy_schedule, path_lengths, remaining_durations, run_case, schedule_violations,
)
from benchmarks.run_benchmarks import make_instance
from models import KanbanConfig, ProgressSnapshot, ProjectMember, SchedulingIR, Task


def project(*tasks: tuple[str, int, list[str], str]) -> SchedulingIR:
    return SchedulingIR(
        project_name="Baseline", team_capacity=2,
        kanban_config=KanbanConfig(stages=["Work"], wip_limits={"Work": 2}),
        members=[ProjectMember(id="A", name="An"), ProjectMember(id="B", name="Binh")],
        tasks=[Task(id=i, name=i, duration=d, dependencies=deps, kanban_stage="Work", assignee_id=who)
               for i, d, deps, who in tasks],
    )


class GreedyBaselineTests(unittest.TestCase):
    def test_longest_path_starts_the_long_chain_first_and_fifo_keeps_input_order(self):
        ir = project(("T1", 2, [], "A"), ("T2", 1, [], "A"), ("T3", 5, ["T2"], "B"))
        durations = {task.id: task.duration for task in ir.tasks}
        self.assertEqual(path_lengths(ir, durations), {"T1": 2, "T2": 6, "T3": 5})
        self.assertEqual(greedy_schedule(ir, durations, "fifo"), {"T1": (0, 2), "T2": (2, 3), "T3": (3, 8)})
        self.assertEqual(greedy_schedule(ir, durations, "longest_path"), {"T2": (0, 1), "T1": (1, 3), "T3": (1, 6)})

    def test_violations_are_reported_for_a_broken_schedule(self):
        ir = project(("T1", 2, [], "A"), ("T2", 1, ["T1"], "A"))
        self.assertEqual(schedule_violations(ir, {"T1": 2, "T2": 1}, {"T1": (0, 2), "T2": (1, 2)}, 0),
                         ["T2:precedence:T1", "T1:overlap:T2"])

    def test_greedy_schedules_are_valid_and_respect_the_replanning_boundary(self):
        for seed in range(20):
            ir, progress = make_instance(20, 5, seed)
            for mode, boundary in (("initial", 0), ("reschedule", 2)):
                durations = remaining_durations(ir, progress, mode)
                for rule in GREEDY_RULES:
                    schedule = greedy_schedule(ir, durations, rule, boundary)
                    self.assertEqual(schedule_violations(ir, durations, schedule, boundary), [])

    def test_optimal_cp_sat_is_never_longer_than_greedy(self):
        for mode in ("initial", "reschedule"):
            cp_sat, *greedy = run_case(10, 3, 20271129, mode, 2.0)
            self.assertEqual(cp_sat["status"], "OPTIMAL")
            for row in greedy:
                self.assertLessEqual(cp_sat["working_days"], row["working_days"])

    def test_first_three_seeds_match_the_stored_benchmark_instances(self):
        # Load through the current models: fields added since the stored run only carry defaults.
        paths = sorted((ROOT / "benchmarks/results/instances").glob("*.json"))
        self.assertEqual(len(paths), 12)
        for path in paths:
            stored = json.loads(path.read_text(encoding="utf-8"))
            tasks, members, seed = (int(part.lstrip("nmsed")) for part in path.stem.split("_"))
            ir, progress = make_instance(tasks, members, seed)
            self.assertEqual(ir, SchedulingIR.model_validate(stored["ir"]))
            self.assertEqual(progress, ProgressSnapshot.model_validate(stored["progress"]))


if __name__ == "__main__":
    unittest.main()
