import assert from "node:assert/strict";
import test from "node:test";

import { createSnapshot, parseSnapshot } from "../src/persistence.ts";
import { initialPlans } from "../src/plans.ts";
import { computeUpcomingReminders, formatReminderMessage } from "../src/reminders.ts";

test("computeUpcomingReminders detects overdue, due soon, starting soon, and skips Done tasks", () => {
  const ir = {
    project_name: "Đồ án Web",
    team_capacity: 2,
    kanban_config: { stages: ["Coding"], wip_limits: {} },
    members: [
      { id: "m1", name: "An" },
      { id: "m2", name: "Bình" },
    ],
    tasks: [
      { id: "T1", name: "Xong rồi", duration: 2, dependencies: [], kanban_stage: "Coding", status: "Done", assignee_id: "m1" },
      { id: "T2", name: "Bị trễ", duration: 2, dependencies: [], kanban_stage: "Coding", status: "Doing", assignee_id: "m1" },
      { id: "T3", name: "Sắp đến hạn", duration: 2, dependencies: [], kanban_stage: "Coding", status: "Doing", assignee_id: "m2" },
      { id: "T4", name: "Sắp bắt đầu", duration: 4, dependencies: [], kanban_stage: "Coding", status: "To Do", assignee_id: "m2" },
    ],
  };

  const plan = {
    calendar: {
      project_start_date: "2026-12-10",
      target_deadline_date: "2026-12-15",
      final_work_date: "2026-12-18",
      project_finish_day_exclusive: 9,
    },
    status: "OPTIMAL",
    solveTimeMs: 12,
    tasks: ir.tasks,
    members: ir.members,
    scheduleRevision: 1,
    recovery: null,
    scheduledTasks: [
      { id: "T1", name: "Xong rồi", kanban_stage: "Coding", duration: 2, dependencies: [], start_day: 0, end_day: 2, assignee_id: "m1", earliest_ready_day: 0, queue_wait_days: 0 },
      { id: "T2", name: "Bị trễ", kanban_stage: "Coding", duration: 2, dependencies: [], start_day: 0, end_day: 2, assignee_id: "m1", earliest_ready_day: 0, queue_wait_days: 0 },
      { id: "T3", name: "Sắp đến hạn", kanban_stage: "Coding", duration: 2, dependencies: [], start_day: 3, end_day: 5, assignee_id: "m2", earliest_ready_day: 3, queue_wait_days: 0 },
      { id: "T4", name: "Sắp bắt đầu", kanban_stage: "Coding", duration: 4, dependencies: [], start_day: 5, end_day: 9, assignee_id: "m2", earliest_ready_day: 5, queue_wait_days: 0 },
    ],
  };

  // Today = 2026-12-13 (offset 3): T1 is Done (skipped), T2 ended 12/11 (overdue 2d),
  // T3 ends 12/14 (due_soon 1d), T4 starts 12/15 (starting_soon 2d), deadline 12/15 (deadline_soon 2d).
  const reminders = computeUpcomingReminders(ir, plan, 2, "2026-12-13");
  const kindsById = new Map(reminders.map((r) => [r.taskId ?? "DEADLINE", r.kind]));
  assert.equal(kindsById.has("T1"), false);
  assert.equal(kindsById.get("T2"), "overdue");
  assert.equal(kindsById.get("T3"), "due_soon");
  assert.equal(kindsById.get("T4"), "starting_soon");
  assert.equal(kindsById.get("DEADLINE"), "deadline_soon");

  const msg = formatReminderMessage(ir.project_name, reminders, 2, "2026-12-13");
  assert.match(msg, /Đồ án Web/);
  assert.match(msg, /T2 · Bị trễ/);
  assert.match(msg, /T3 · Sắp đến hạn/);
});

test("persistence round-trips task notes, links, checklist, comments, activity_log, and reminder_settings", () => {
  const snapshot = createSnapshot({
    ir: {
      project_name: "Demo Collab",
      team_capacity: 1,
      kanban_config: { stages: ["Coding"], wip_limits: {} },
      members: [{ id: "m1", name: "An" }],
      tasks: [
        {
          id: "T1",
          name: "Thiết kế",
          duration: 3,
          dependencies: [],
          kanban_stage: "Coding",
          assignee_id: "m1",
          notes: "Ghi chú mẫu",
          links: [{ title: "Figma", url: "https://figma.com/file/1" }],
          checklist: [{ id: "chk-1", text: "Wireframe", done: true }],
          comments: [{ id: "cmt-1", author: "An", text: "Xong v1", created_at: "2026-12-12T00:00:00Z" }],
        },
      ],
      activity_log: [{ id: "act-1", actor: "An", action: "Thêm T1", created_at: "2026-12-12T00:00:00Z" }],
      reminder_settings: { lead_days: 3, browser_enabled: true, discord_webhook_url: "https://discord.com/api/webhooks/1/a" },
    },
    cover: "desk",
    customCover: null,
    usedTaskIds: ["T1"],
    scheduleRevision: 1,
    dateInputs: { start: "12/12/2026", deadline: "20/12/2026" },
    asOfInput: "",
    entries: [],
    plans: initialPlans,
    workspace: "planning",
    setupMethod: "manual",
    selectedPreset: "",
    steps: { tasks: true, team: true, dates: true },
  });

  const parsed = parseSnapshot(JSON.stringify(snapshot));
  assert.ok("project" in parsed);
  const task = parsed.project.ir.tasks[0];
  assert.equal(task.notes, "Ghi chú mẫu");
  assert.equal(task.links?.[0].url, "https://figma.com/file/1");
  assert.equal(task.checklist?.[0].done, true);
  assert.equal(task.comments?.[0].author, "An");
  assert.equal(parsed.project.ir.activity_log?.[0].action, "Thêm T1");
  assert.equal(parsed.project.ir.reminder_settings?.lead_days, 3);
});
