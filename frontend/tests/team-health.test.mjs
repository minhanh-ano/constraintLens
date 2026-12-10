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
  // Chuyển 1 việc 4 ngày sang Bình là đủ kịp (An 4, Bình 5 ngày), nên không cần xin lùi hạn.
  const move = health.suggestions.find((s) => s.kind === "reassign");
  assert.equal(move?.memberId, "M2");
  assert.equal(move?.group, "deadline");
  assert.equal(health.lateCause, "load");
  assert.ok(!health.suggestions.some((s) => s.kind === "extend"));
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

// Đúng ca trong ảnh chụp: bình 9 ngày, an 3, bảo 0, 1 việc 5 ngày chưa ai nhận nằm giữa chuỗi 3 + 5 + 3.
const team = [{ id: "m1", name: "bình" }, { id: "m2", name: "an" }, { id: "m3", name: "bảo" }];
const screenshotTasks = () => [
  task("T1", 3, [], "m1"), task("T2", 5, ["T1"], null), task("T3", 3, ["T2"], "m1"), task("T4", 3, [], "m1"), task("T5", 3, [], "m2"),
];

test("TH-ảnh: trễ vì chuỗi việc, gợi ý không giẫm lên nhau và nói rõ việc nào", () => {
  const health = teamHealth(screenshotTasks(), team, "2026-12-11", "2026-12-19", null);
  assert.equal(health.chainDays, 11);
  assert.equal(health.windowDays, 9);
  assert.equal(health.finishDate, "2026-12-21");
  assert.equal(health.daysLate, 2);
  assert.equal(health.lateCause, "chain");
  assert.equal(health.overloaded?.member.name, "bình");
  assert.match(health.suggestions.find((s) => s.kind === "assign")?.text ?? "", /cho Bảo$/);
  assert.equal(health.unassignedDays, 5);
  const assign = health.suggestions.find((s) => s.kind === "assign");
  assert.equal(assign?.taskId, "T2");
  assert.equal(assign?.memberId, "m3");
  assert.match(assign?.text ?? "", /Phát|Việc T2/);
  // Sau khi bảo nhận việc 5 ngày, việc của bình phải chuyển cho an (đang rảnh hơn), không chồng thêm lên bảo.
  const move = health.suggestions.find((s) => s.kind === "reassign");
  assert.equal(move?.memberId, "m2");
  assert.equal(move?.group, "balance");
  // Chia lại việc không cứu được chuỗi 11 ngày: cách thật sự giúp kịp là bớt ngày trong chuỗi hoặc lùi hạn.
  assert.deepEqual(health.suggestions.filter((s) => s.group === "deadline").map((s) => s.kind), ["shorten", "extend"]);
  assert.equal(health.suggestions.find((s) => s.kind === "shorten")?.taskId, "T2");
  assert.equal(health.suggestions.find((s) => s.kind === "extend")?.deadline, "2026-12-21");
});

test("TH-nhiều việc chưa nhận: chia lần lượt cho người rảnh nhất, không dồn hết cho một bạn", () => {
  const tasks = [task("A", 4, [], null), task("B", 3, [], null), task("C", 2, [], null)];
  const health = teamHealth(tasks, team, "2027-01-01", "2027-02-01", null);
  const assigned = health.suggestions.filter((s) => s.kind === "assign").map((s) => s.memberId);
  assert.equal(new Set(assigned).size, 3);
});

test("TH-nghỉ cuối tuần: ước tính bỏ qua thứ 7, chủ nhật khi nhóm nghỉ", () => {
  // 2027-01-01 là thứ 6: 3 ngày làm = T6, T2, T3 -> xong 05/01.
  const health = teamHealth([task("T1", 3)], members, "2027-01-01", "2027-01-04", null, { exclude_weekends: true, holidays: [] });
  assert.equal(health.finishDate, "2027-01-05");
  assert.equal(health.daysLate, 1);
});
