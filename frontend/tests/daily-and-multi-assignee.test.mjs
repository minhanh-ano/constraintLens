import assert from "node:assert/strict";
import test from "node:test";
import {
  formatAssignees,
  getDayOffInfo,
  matchesMemberFilter,
  normalizeAssigneePatch,
  resolveWorkingDays,
  taskAssigneeIds,
  weekdayShortVi,
} from "../src/assignees.ts";
import { buildIcsCalendar, buildScheduleCsv } from "../src/exports.ts";
import { memberLoads } from "../src/teamHealth.ts";

test("multi-assignee helpers deduplicate, normalize, match filters, and format names", () => {
  assert.deepEqual(taskAssigneeIds({ assignee_id: "M1" }), ["M1"]);
  assert.deepEqual(taskAssigneeIds({ assignee_id: "M1", assignee_ids: ["M2", "M1"] }), ["M1", "M2"]);
  assert.deepEqual(normalizeAssigneePatch(["M1"]), { assignee_id: "M1", assignee_ids: [] });
  assert.deepEqual(normalizeAssigneePatch(["M1", "M2", "M1"]), { assignee_id: "M1", assignee_ids: ["M1", "M2"] });
  assert.deepEqual(normalizeAssigneePatch([]), { assignee_id: null, assignee_ids: [] });

  const multiTask = { assignee_id: "M1", assignee_ids: ["M1", "M2"] };
  assert.equal(matchesMemberFilter(multiTask, "M1"), true);
  assert.equal(matchesMemberFilter(multiTask, "M2"), true);
  assert.equal(matchesMemberFilter(multiTask, "M3"), false);
  assert.equal(matchesMemberFilter(multiTask, "unassigned"), false);

  const byId = new Map([["M1", "An"], ["M2", "Bình"]]);
  assert.equal(formatAssignees(["M1", "M2"], byId), "An + Bình");
  assert.equal(weekdayShortVi("2026-12-11"), "T6");
  assert.equal(weekdayShortVi("2026-12-13"), "CN");
});

test("resolveWorkingDays prefers CP-SAT working_days and falls back cleanly for weekends, holidays, and PTO", () => {
  const members = [
    { id: "M1", name: "An", unavailable_ranges: [] },
    { id: "M2", name: "Bình", unavailable_ranges: [{ start_date: "2026-12-14", end_date: "2026-12-14", note: "Bận thi" }] },
  ];
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const wc = { exclude_weekends: true, holidays: ["2026-12-15"] };

  // Explicit working_days from CP-SAT takes priority
  const explicit = resolveWorkingDays({ start_day: 0, end_day: 6, working_days: [0, 5] }, "2026-12-11", memberMap, wc);
  assert.deepEqual([...explicit], [0, 5]);

  // Fallback for multi-assignee [M1, M2] over [0..6) starting Fri 2026-12-11:
  // 0=Fri 11 (work), 1=Sat 12 (off), 2=Sun 13 (off), 3=Mon 14 (M2 PTO), 4=Tue 15 (holiday), 5=Wed 16 (work)
  const fallback = resolveWorkingDays(
    { start_day: 0, end_day: 6, assignee_id: "M1", assignee_ids: ["M1", "M2"] },
    "2026-12-11",
    memberMap,
    wc,
  );
  assert.deepEqual([...fallback], [0, 5]);
  assert.equal(getDayOffInfo("2026-12-14", [members[1]], wc)?.kind, "pto");
  assert.equal(getDayOffInfo("2026-12-15", [members[0]], wc)?.kind, "holiday");
  assert.equal(getDayOffInfo("2026-12-12", [members[0]], wc)?.kind, "weekend");
});

test("exports and teamHealth include multi-assignee tasks for every participating member", () => {
  const members = [
    { id: "M1", name: "An" },
    { id: "M2", name: "Bình" },
  ];
  const tasks = [
    { id: "T1", name: "Việc khó", duration: 3, dependencies: [], kanban_stage: "Coding", status: "To Do", assignee_id: "M1", assignee_ids: ["M1", "M2"] },
  ];
  const loads = memberLoads(tasks, members);
  assert.equal(loads.find((l) => l.member.id === "M1")?.days, 3);
  assert.equal(loads.find((l) => l.member.id === "M2")?.days, 3);

  const plan = {
    calendar: { project_start_date: "2026-12-11", target_deadline_date: "2026-12-20", project_finish_day_exclusive: 3, final_work_date: "2026-12-13", project_end_date_exclusive: "2026-12-14" },
    status: "OPTIMAL",
    solveTimeMs: 5,
    scheduleRevision: 1,
    tasks,
    members,
    recovery: null,
    scheduledTasks: [
      { id: "T1", name: "Việc khó", kanban_stage: "Coding", duration: 3, dependencies: [], start_day: 0, end_day: 3, assignee_id: "M1", assignee_ids: ["M1", "M2"], working_days: [0, 1, 2], earliest_ready_day: 0, queue_wait_days: 0 },
    ],
  };

  // Filtering by co-assignee Bình (M2) still exports T1 and displays "An + Bình"
  const ics = buildIcsCalendar(plan, members, "Demo", "M2");
  assert.match(ics, /SUMMARY:\[T1\] Việc khó/);
  assert.match(ics, /Người phụ trách: An \+ Bình/);

  const csv = buildScheduleCsv(plan, members, new Set(["T1"]), "M2");
  assert.match(csv, /An \+ Bình/);
});

test("comparePlans and recoveryContext preserve multi-assignee and calendar-expanded working_days", async () => {
  const { comparePlans } = await import("../src/comparison.ts");
  const { initialPlans, planReducer } = await import("../src/plans.ts");
  const { recoveryContext } = await import("../src/recoveryContext.ts");

  const members = [
    { id: "M1", name: "An" },
    { id: "M2", name: "Bình" },
  ];
  const basePlan = {
    calendar: { project_start_date: "2026-12-11", target_deadline_date: "2026-12-20", project_finish_day_exclusive: 4, final_work_date: "2026-12-14", project_finish_date_exclusive: "2026-12-15" },
    status: "OPTIMAL",
    solveTimeMs: 2,
    scheduleRevision: 1,
    members,
    recovery: null,
    tasks: [{ id: "T1", name: "Việc khó", duration: 2, dependencies: [], kanban_stage: "Coding", status: "To Do", assignee_id: "M1" }],
    scheduledTasks: [{ id: "T1", name: "Việc khó", kanban_stage: "Coding", duration: 2, dependencies: [], start_day: 0, end_day: 4, assignee_id: "M1", assignee_ids: ["M1"], working_days: [0, 3], earliest_ready_day: 0, queue_wait_days: 0 }],
  };
  const revisedPlan = {
    ...basePlan,
    tasks: [{ id: "T1", name: "Việc khó", duration: 2, dependencies: [], kanban_stage: "Coding", status: "To Do", assignee_id: "M1", assignee_ids: ["M1", "M2"] }],
    scheduledTasks: [{ id: "T1", name: "Việc khó", kanban_stage: "Coding", duration: 2, dependencies: [], start_day: 0, end_day: 4, assignee_id: "M1", assignee_ids: ["M1", "M2"], working_days: [0, 3], earliest_ready_day: 0, queue_wait_days: 0 }],
  };

  const cmp = comparePlans(basePlan, revisedPlan);
  assert.equal(cmp.tasks[0].previous.assignee, "An");
  assert.equal(cmp.tasks[0].revised.assignee, "An + Bình");
  assert.equal(cmp.tasks[0].assigneeChanged, true);

  let state = planReducer(initialPlans, { type: "propose", revision: 0, plan: basePlan });
  state = planReducer(state, { type: "accept" });
  state = planReducer(state, { type: "propose", revision: state.revision, plan: revisedPlan });
  const ctx = recoveryContext(state, 1);
  assert.deepEqual(ctx.proposal.tasks[0].assignee_ids, ["M1", "M2"]);
  assert.deepEqual(ctx.proposal.scheduled_tasks[0].working_days, [0, 3]);
});
