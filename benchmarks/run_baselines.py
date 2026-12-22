"""Compare CP-SAT with two greedy list schedulers (FIFO and longest path).

Example:
  uv run --locked python benchmarks/run_baselines.py --repetitions 10 --time-limit 2

All three methods receive the same synthetic instances as run_benchmarks.py: the
first three seeds of every size are exactly the instances stored in
benchmarks/results/instances. Every schedule is checked independently.
"""

from __future__ import annotations

import argparse
import csv
import json
import platform
import statistics
import sys
import time
from datetime import timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import ortools

from benchmarks.run_benchmarks import (
    AS_OF, SIZES, cpu_description, git_sha, instance_hash, make_instance, objective_lower_bound,
)
from models import ProgressSnapshot, SchedulingIR
from project_calendar import ProjectCalendar, end_of_day_boundary
from solver import reschedule_project, solve_schedule

GREEDY_RULES = ("fifo", "longest_path")
METHODS = ("cp_sat", *GREEDY_RULES)
Schedule = dict[str, tuple[int, int]]


def remaining_durations(ir: SchedulingIR, progress: ProgressSnapshot, mode: str) -> dict[str, int]:
    """Working days left per task; the generator never creates Done tasks."""
    return {
        task.id: progress.task_progress[task.id].remaining_duration
        if mode == "reschedule" and task.status == "Doing" else task.duration
        for task in ir.tasks
    }


def path_lengths(ir: SchedulingIR, durations: dict[str, int]) -> dict[str, int]:
    """Length of the longest dependency path that starts at each task, itself included."""
    successors: dict[str, list[str]] = {task.id: [] for task in ir.tasks}
    for task in ir.tasks:
        for dep in task.dependencies:
            successors[dep].append(task.id)
    lengths: dict[str, int] = {}

    def visit(task_id: str) -> int:
        if task_id not in lengths:
            lengths[task_id] = durations[task_id] + max((visit(s) for s in successors[task_id]), default=0)
        return lengths[task_id]

    for task in ir.tasks:
        visit(task.id)
    return lengths


def greedy_schedule(ir: SchedulingIR, durations: dict[str, int], rule: str, boundary: int = 0) -> Schedule:
    """Event-driven list scheduling: whenever a member is free, start their best ready task.

    fifo: the task that became ready first; longest_path: the task followed by the longest
    dependency path. Ties fall back to ready day, then input order, so results are repeatable.
    """
    if rule not in GREEDY_RULES:
        raise ValueError(f"Unknown rule: {rule}")
    tails = path_lengths(ir, durations) if rule == "longest_path" else {}
    order = {task.id: index for index, task in enumerate(ir.tasks)}
    free_at = {task.assignee_id: boundary for task in ir.tasks}
    waiting = {task.id: task for task in ir.tasks}
    schedule: Schedule = {}
    day = boundary
    while waiting:
        ready: dict[str, list[tuple[tuple[int, int, int], str]]] = {}
        for task in waiting.values():
            if free_at[task.assignee_id] > day or any(dep not in schedule for dep in task.dependencies):
                continue
            ready_day = max((schedule[dep][1] for dep in task.dependencies), default=boundary)
            if ready_day <= day:
                priority = (-tails.get(task.id, 0), ready_day, order[task.id])
                ready.setdefault(task.assignee_id, []).append((priority, task.id))
        for member_id, candidates in ready.items():
            task_id = min(candidates)[1]
            schedule[task_id] = (day, day + durations[task_id])
            free_at[member_id] = day + durations[task_id]
            del waiting[task_id]
        if waiting:
            day = min(end for _, end in schedule.values() if end > day)
    return schedule


def schedule_violations(ir: SchedulingIR, durations: dict[str, int], schedule: Schedule, boundary: int) -> list[str]:
    """Re-check a schedule from the input data only, whichever method produced it."""
    problems: list[str] = []
    if set(schedule) != {task.id for task in ir.tasks}:
        return ["task_set_mismatch"]
    by_member: dict[str, list[tuple[int, int, str]]] = {}
    for task in ir.tasks:
        start, end = schedule[task.id]
        if end - start != durations[task.id]:
            problems.append(f"{task.id}:duration")
        if start < boundary:
            problems.append(f"{task.id}:before_boundary")
        problems += [f"{task.id}:precedence:{dep}" for dep in task.dependencies if schedule[dep][1] > start]
        by_member.setdefault(task.assignee_id, []).append((start, end, task.id))
    for items in by_member.values():
        items.sort()
        problems += [f"{a[2]}:overlap:{b[2]}" for a, b in zip(items, items[1:]) if b[0] < a[1]]
    return problems


def run_case(task_count: int, member_count: int, seed: int, mode: str, time_limit: float) -> list[dict[str, object]]:
    ir, progress = make_instance(task_count, member_count, seed)
    calendar = ProjectCalendar(project_start_date=AS_OF - timedelta(days=1))
    boundary = 0 if mode == "initial" else end_of_day_boundary(calendar.project_start_date, AS_OF)
    durations = remaining_durations(ir, progress, mode)
    lower_bound = objective_lower_bound(ir, mode, progress, boundary=boundary)
    rows: list[dict[str, object]] = []
    for method in METHODS:
        started = time.perf_counter()
        if method != "cp_sat":
            schedule = greedy_schedule(ir, durations, method, boundary)
            status = "HEURISTIC"
        else:
            result = (
                solve_schedule(ir, time_limit, scheduling_mode="member", deterministic_search=True, random_seed=seed)
                if mode == "initial" else
                reschedule_project(ir, calendar, progress, time_limit, deterministic_search=True, random_seed=seed)
            )
            schedule = {task.id: (task.start_day, task.end_day) for task in result.scheduled_tasks}
            status = result.status
        elapsed_ms = (time.perf_counter() - started) * 1000
        finish = max((end for _, end in schedule.values()), default=boundary)
        rows.append({
            "case_id": f"n{task_count}_m{member_count}_seed{seed}", "instance_sha256": instance_hash(ir, progress),
            "mode": mode, "task_count": task_count, "member_count": member_count, "seed": seed,
            "method": method, "status": status, "working_days": finish - boundary,
            "lower_bound_days": lower_bound - boundary, "wall_time_ms": round(elapsed_ms, 3),
            "violations": ";".join(schedule_violations(ir, durations, schedule, boundary)),
        })
    return rows


def summarize(rows: list[dict[str, object]]) -> list[dict[str, object]]:
    """Per size, both modes together: averages, and CP-SAT against each greedy rule."""
    summary: list[dict[str, object]] = []
    sizes = sorted({(row["task_count"], row["member_count"]) for row in rows})
    for size in [*sizes, None]:
        chosen = [row for row in rows if size is None or (row["task_count"], row["member_count"]) == size]
        days = {method: {(r["case_id"], r["mode"]): r["working_days"] for r in chosen if r["method"] == method}
                for method in METHODS}
        for method in METHODS:
            own = [row for row in chosen if row["method"] == method]
            entry: dict[str, object] = {
                "size": "all" if size is None else f"{size[0]}/{size[1]}", "method": method, "cases": len(own),
                "mean_days": round(statistics.mean(row["working_days"] for row in own), 2),
                "mean_gap_to_lower_bound_pct": round(statistics.mean(
                    100 * (row["working_days"] / row["lower_bound_days"] - 1) for row in own), 2),
                "median_wall_time_ms": round(statistics.median(row["wall_time_ms"] for row in own), 3),
                "optimal": sum(row["status"] == "OPTIMAL" for row in own),
                "invalid": sum(bool(row["violations"]) for row in own),
            }
            if method != "cp_sat":
                pairs = [(days["cp_sat"][key], value) for key, value in days[method].items()]
                entry |= {
                    "cp_sat_shorter": sum(a < b for a, b in pairs), "equal": sum(a == b for a, b in pairs),
                    "cp_sat_longer": sum(a > b for a, b in pairs),
                    "mean_days_saved_by_cp_sat": round(statistics.mean(b - a for a, b in pairs), 2),
                    "mean_pct_saved_by_cp_sat": round(statistics.mean(100 * (b - a) / b for a, b in pairs), 2),
                    "max_days_saved_by_cp_sat": max(b - a for a, b in pairs),
                }
            summary.append(entry)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repetitions", type=int, default=10)
    parser.add_argument("--time-limit", type=float, default=2.0)
    parser.add_argument("--seed", type=int, default=20261129)
    parser.add_argument("--output", type=Path, default=ROOT / "benchmarks" / "baseline_results")
    args = parser.parse_args()
    if args.repetitions < 1 or args.time_limit <= 0:
        parser.error("repetitions and time-limit must be positive")
    rows = [
        row
        for task_count, member_count in SIZES
        for repetition in range(args.repetitions)
        for mode in ("initial", "reschedule")
        for row in run_case(task_count, member_count, args.seed + task_count * 1000 + repetition, mode, args.time_limit)
    ]
    args.output.mkdir(parents=True, exist_ok=True)
    with (args.output / "runs.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    report = {
        "synthetic_data": True, "seed_base": args.seed, "repetitions": args.repetitions,
        "time_limit_sec": args.time_limit, "base_commit_sha": git_sha(), "ortools_version": ortools.__version__,
        "python_version": sys.version.split()[0], "platform": platform.platform(), "cpu": cpu_description(),
        "summary": summarize(rows),
    }
    (args.output / "summary.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["summary"], indent=1))


if __name__ == "__main__":
    main()
