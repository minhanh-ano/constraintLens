import assert from "node:assert/strict";
import { test } from "node:test";
import { longestChain, teamHealth } from "../src/teamHealth.ts";

const members = [{ id: "M1", name: "An" }, { id: "M2", name: "Bình" }];
const task = (id, duration, dependencies = [], assignee_id = "M1", status = "To Do") =>
  ({ id, name: `Việc ${id}`, duration, dependencies, kanban_stage: "x", status, assignee_id });

test("TH1: chuỗi việc nối nhau dài nhất bỏ qua việc đã xong và không treo khi có vòng", () => {
  const tasks = [task("T1", 3), task("T2", 1, ["T1"]), task("T3", 5, ["T1"]), task("T4", 9, [], "M2", "Done")];
  assert.deepEqual(longestChain(tasks).map((t) => t.id), ["T1", "T3"]);
  assert.doesNotThrow(() => longestChain([task("A", 1, ["B"]), task("B", 1, ["A"])]));
});

test("TH2: chưa có lịch thì ước tính chặn dưới; trễ hạn thì gợi ý chuyển việc và lùi hạn", () => {
  const tasks = [task("T1", 4), task("T2", 4), task("T3", 1, [], "M2")];
  const health = teamHealth(tasks, members, "2027-01-01", "2027-01-05", null);
  assert.equal(health.estimated, true);
  assert.equal(health.finishDate, "2027-01-08"); // An ôm 8 ngày
  assert.equal(health.daysLate, 3);
  assert.equal(health.overloaded?.member.name, "An");
  assert.ok(health.suggestions.some((s) => s.kind === "reassign" && s.memberId === "M2"));
  assert.ok(health.suggestions.some((s) => s.kind === "extend" && s.deadline === "2027-01-08"));
});

test("TH3: có lịch thì dùng ngày xong thật và chuỗi theo lịch; việc chưa ai nhận được gợi ý giao", () => {
  const tasks = [task("T1", 2), task("T2", 3, ["T1"], "M2"), task("T3", 1, [], null)];
  const plan = { finalDate: "2027-01-05", scheduled: [{ id: "T1", start_day: 0, end_day: 2 }, { id: "T2", start_day: 2, end_day: 5 }] };
  const health = teamHealth(tasks, members, "2027-01-01", "2027-01-10", plan);
  assert.equal(health.estimated, false);
  assert.equal(health.slack, 5);
  assert.deepEqual(health.chain.map((t) => t.id), ["T1", "T2"]);
  assert.equal(health.suggestions[0].kind, "assign");
});

test("TH-cân: gợi ý chuyển việc trên chuỗi làm hai người cân nhau nhất, không phải việc đầu chuỗi", () => {
  // An ôm 1+2+5 = 8 ngày nối nhau, Bình 0: chuyển việc 5 ngày (gần nửa chênh lệch) chứ không phải việc 1 ngày đầu chuỗi.
  const tasks = [task("T1", 1), task("T2", 2, ["T1"]), task("T3", 5, ["T2"]), task("T4", 1, [], "M2")];
  const health = teamHealth(tasks, members, "2027-01-01", "2027-02-01", null);
  const move = health.suggestions.find((s) => s.kind === "reassign");
  assert.equal(move?.taskId, "T3");
});
