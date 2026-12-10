import assert from "node:assert/strict";
import test from "node:test";
import { emptyHistory, pushHistory, redoHistory, undoHistory } from "../src/history.ts";
import { buildIcsCalendar, buildScheduleCsv } from "../src/exports.ts";
import {
  createSnapshot,
  deleteLibraryProject,
  duplicateLibraryProject,
  loadProjectLibrary,
  STORAGE_KEY,
  storeProjectLibrary,
  upsertLibraryProject,
} from "../src/persistence.ts";
import { initialPlans } from "../src/plans.ts";

function memoryStorage(maxLength = Infinity) {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > maxLength) throw new Error("QuotaExceededError");
      map.set(key, value);
    },
    removeItem: (key) => map.delete(key),
  };
}

function sampleSnapshot(name = "Đồ án Web") {
  return createSnapshot({
    ir: {
      project_name: name,
      team_capacity: 2,
      kanban_config: { stages: ["Coding"], wip_limits: {} },
      members: [{ id: "M1", name: "An" }, { id: "M2", name: "Bình" }],
      tasks: [
        { id: "T1", name: "Thiết kế", duration: 2, dependencies: [], kanban_stage: "Coding", category: "Coding", status: "To Do", assignee_id: "M1" },
        { id: "T2", name: "Lập trình, API", duration: 3, dependencies: ["T1"], kanban_stage: "Coding", category: "Coding", status: "To Do", assignee_id: "M2" },
      ],
    },
    cover: "desk",
    customCover: null,
    usedTaskIds: ["T1", "T2"],
    scheduleRevision: 1,
    dateInputs: { start: "10/12/2026", deadline: "25/12/2026" },
    asOfInput: "",
    entries: [],
    plans: initialPlans,
    workspace: "planning",
    setupMethod: "template",
    selectedPreset: "",
    steps: { tasks: true, team: true, dates: true },
  });
}

test("Undo/Redo history stack supports push, undo, redo, branching, and size limit", () => {
  let stack = emptyHistory();
  stack = pushHistory(stack, "v1", 2);
  stack = pushHistory(stack, "v2", 2);
  stack = pushHistory(stack, "v3", 2);
  assert.deepEqual(stack.past, ["v2", "v3"]);

  const undone1 = undoHistory(stack, "v4");
  assert.equal(undone1?.value, "v3");
  const undone2 = undoHistory(undone1.stack, undone1.value);
  assert.equal(undone2?.value, "v2");
  assert.equal(undoHistory(undone2.stack, undone2.value), null);

  const redone = redoHistory(undone2.stack, undone2.value);
  assert.equal(redone?.value, "v3");

  // Editing after undo clears redo branch
  const branched = pushHistory(redone.stack, "v3-edited");
  assert.deepEqual(branched.future, []);
});

test("Multi-project library migrates legacy single project and supports upsert, duplicate, delete", () => {
  const storage = memoryStorage();
  const legacy = sampleSnapshot("Dự án cũ");
  storage.setItem(STORAGE_KEY, JSON.stringify(legacy));

  const migrated = loadProjectLibrary(storage);
  assert.ok(migrated);
  assert.equal(migrated.items.length, 1);
  assert.equal(migrated.items[0].project.ir.project_name, "Dự án cũ");

  const withSecond = upsertLibraryProject(migrated, "proj-2", sampleSnapshot("Dự án 2"));
  assert.equal(withSecond.items.length, 2);
  assert.equal(withSecond.activeId, "proj-2");

  const duplicated = duplicateLibraryProject(withSecond, "proj-2", "proj-3");
  assert.ok(duplicated);
  assert.equal(duplicated.items.length, 3);
  assert.equal(duplicated.activeId, "proj-3");
  assert.equal(duplicated.items[0].project.ir.project_name, "Dự án 2 (bản sao)");

  assert.equal(storeProjectLibrary(duplicated, storage), "saved");
  const reloaded = loadProjectLibrary(storage);
  assert.equal(reloaded?.items.length, 3);
  assert.equal(reloaded?.activeId, "proj-3");

  const afterDelete = deleteLibraryProject(reloaded, "proj-3");
  assert.equal(afterDelete?.items.length, 2);
  assert.equal(afterDelete?.activeId, "proj-2");
});

test("Exports generate valid RFC 5545 .ics and UTF-8 BOM .csv with member filtering", () => {
  const members = [{ id: "M1", name: "An" }, { id: "M2", name: "Bình" }];
  const plan = {
    calendar: {
      project_start_date: "2026-12-10",
      target_deadline_date: "2026-12-20",
      project_finish_day_exclusive: 5,
      final_work_date: "2026-12-14",
    },
    status: "OPTIMAL",
    solveTimeMs: 12,
    scheduleRevision: 1,
    recovery: null,
    members,
    tasks: [
      { id: "T1", name: "Thiết kế", duration: 2, dependencies: [], kanban_stage: "Design", category: "Design", status: "To Do", assignee_id: "M1" },
      { id: "T2", name: "Lập trình, API", duration: 3, dependencies: ["T1"], kanban_stage: "Coding", category: "Coding", status: "To Do", assignee_id: "M2" },
    ],
    scheduledTasks: [
      { id: "T1", name: "Thiết kế", kanban_stage: "Design", assignee_id: "M1", duration: 2, start_day: 0, end_day: 2, earliest_ready_day: 0, queue_wait_days: 0, dependencies: [] },
      { id: "T2", name: "Lập trình, API", kanban_stage: "Coding", assignee_id: "M2", duration: 3, start_day: 2, end_day: 5, earliest_ready_day: 2, queue_wait_days: 0, dependencies: ["T1"] },
    ],
  };

  const fullIcs = buildIcsCalendar(plan, members, "Đồ án Web", undefined, new Date("2026-12-10T00:00:00Z"));
  assert.match(fullIcs, /^BEGIN:VCALENDAR/);
  assert.match(fullIcs, /DTSTART;VALUE=DATE:20261210/);
  assert.match(fullIcs, /DTEND;VALUE=DATE:20261212/);
  assert.match(fullIcs, /SUMMARY:\[T2\] Lập trình\\, API/);
  assert.match(fullIcs, /END:VCALENDAR\r\n$/);

  const anOnlyIcs = buildIcsCalendar(plan, members, "Đồ án Web", "M1", new Date("2026-12-10T00:00:00Z"));
  assert.match(anOnlyIcs, /SUMMARY:\[T1\] Thiết kế/);
  assert.doesNotMatch(anOnlyIcs, /SUMMARY:\[T2\]/);

  const csv = buildScheduleCsv(plan, members, new Set(["T1", "T2"]), undefined);
  assert.ok(csv.startsWith("\uFEFFMã việc,Tên công việc,"));
  assert.match(csv, /T1,Thiết kế,Design,An,Cần làm,2,10\/12\/2026,11\/12\/2026,,0,Có/);
  assert.match(csv, /T2,"Lập trình, API",Coding,Bình,Cần làm,3,12\/12\/2026,14\/12\/2026,T1,0,Có/);
});
