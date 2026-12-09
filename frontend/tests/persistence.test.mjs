import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STORAGE_KEY, createSnapshot, exportFileName, loadStoredProject, parseSnapshot, storeProject,
} from "../src/persistence.ts";
import { initialPlans } from "../src/plans.ts";

const ir = {
  project_name: "Đồ án Web E-Commerce",
  team_capacity: 1,
  kanban_config: { stages: ["Coding"], wip_limits: {} },
  members: [{ id: "member-1", name: "An" }],
  tasks: [{ id: "T1", name: "Thiết kế", duration: 2, dependencies: [], status: "To Do", assignee_id: "member-1" }],
};

const input = {
  ir, cover: "desk", customCover: null, usedTaskIds: ["T1", "T9"], scheduleRevision: 3,
  dateInputs: { start: "10/12/2026", deadline: "" }, asOfInput: "", entries: [["T1", "2"]],
  plans: initialPlans, workspace: "planning", setupMethod: "template", selectedPreset: "Kịch bản 1",
  steps: { tasks: true, team: true, dates: false },
};

function memoryStorage(limit = Infinity) {
  const items = new Map();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > limit) throw new Error("QuotaExceededError");
      items.set(key, value);
    },
    removeItem: (key) => items.delete(key),
  };
}

test("A saved project round-trips through browser storage", () => {
  const storage = memoryStorage();
  assert.equal(storeProject(createSnapshot(input, new Date("2026-12-09T00:00:00Z")), storage), "saved");
  const restored = loadStoredProject(storage);
  assert.deepEqual(restored.ir, ir);
  assert.deepEqual(restored.entries, [["T1", "2"]]);
  assert.deepEqual(restored.usedTaskIds, ["T1", "T9"]);
  assert.equal(restored.workspace, "planning");
  assert.deepEqual(restored.steps, { tasks: true, team: true, dates: false });
});

test("A pending proposal is not restored after a reload", () => {
  const storage = memoryStorage();
  const plan = { calendar: {}, status: "OPTIMAL", scheduledTasks: [], solveTimeMs: 1, scheduleRevision: 3, tasks: [], members: [], recovery: null };
  const plans = { ...initialPlans, proposal: { revision: 0, plan, source: "planning" } };
  storeProject(createSnapshot({ ...input, plans }), storage);
  assert.equal(loadStoredProject(storage).plans.proposal, null);
});

test("Imported files are checked before they replace the project", () => {
  assert.match(parseSnapshot("not json").error, /JSON/);
  assert.match(parseSnapshot(JSON.stringify({ format: "other" })).error, /không phải dự án/);
  const snapshot = createSnapshot(input);
  assert.match(parseSnapshot(JSON.stringify({ ...snapshot, version: 99 })).error, /Phiên bản/);
  assert.match(parseSnapshot(JSON.stringify({ ...snapshot, ir: { project_name: "X" } })).error, /công việc/);
  assert.match(parseSnapshot(JSON.stringify({ ...snapshot, plans: {} })).error, /lịch/);
  const fallback = parseSnapshot(JSON.stringify({ ...snapshot, workspace: "admin", setupMethod: "x" })).project;
  assert.equal(fallback.workspace, "setup");
  assert.equal(fallback.setupMethod, "choose");
});

test("Corrupt storage is ignored instead of opening a broken project", () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, "{broken");
  assert.equal(loadStoredProject(storage), null);
  assert.equal(loadStoredProject(undefined), null);
});

test("A cover too large for storage is dropped and the project is still saved", () => {
  const storage = memoryStorage(4000);
  const outcome = storeProject(createSnapshot({ ...input, cover: "custom", customCover: "data:image/png;base64," + "A".repeat(8000) }), storage);
  assert.equal(outcome, "savedWithoutCover");
  const restored = loadStoredProject(storage);
  assert.equal(restored.customCover, null);
  assert.equal(restored.cover, "desk");
  assert.equal(storeProject(createSnapshot(input), memoryStorage(10)), "failed");
});

test("Export file names drop Vietnamese diacritics", () => {
  assert.equal(exportFileName("Đồ án Web E-Commerce", new Date("2026-12-09T08:00:00Z")), "do-an-web-e-commerce-2026-12-09.constraintlens.json");
  assert.equal(exportFileName("***", new Date("2026-12-09T08:00:00Z")), "du-an-2026-12-09.constraintlens.json");
});
