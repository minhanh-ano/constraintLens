import assert from "node:assert/strict";
import { test } from "node:test";
import { friendlyErrors } from "../src/friendlyErrors.ts";

const tasks = [{ id: "T1", name: "Giao diện", duration: 5, dependencies: [], kanban_stage: "x" },
  { id: "T2", name: "Chat nhóm", duration: 3, dependencies: ["T1"], kanban_stage: "x" }];

test("FE1: lỗi kỹ thuật được viết lại bằng tên việc, không còn mã Doing/Done/tiên quyết", () => {
  const out = friendlyErrors([
    "Nhập số ngày còn lại (số nguyên dương) cho 'T1' (Doing).",
    "Nhập số ngày còn lại (số nguyên dương) cho 'T2' (Doing).",
    "'T2' (Doing) cần công việc tiên quyết 'T1' ở trạng thái Done.",
    "Lịch đang áp dụng vẫn được giữ.",
  ], tasks);
  assert.equal(out[0], "Ghi số ngày còn lại (ô “Còn lại thực tế”) cho “Giao diện”, “Chat nhóm”.");
  assert.match(out[1], /“Chat nhóm” đang làm nhưng việc phải làm trước nó là “Giao diện” chưa xong/);
  for (const line of out) assert.doesNotMatch(line, /Doing|Done|tiên quyết|'T\d'/);
});
