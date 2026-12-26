// Dịch lỗi kỹ thuật từ bộ kiểm tra (mã T1, Doing/Done, "tiên quyết") sang câu dễ hiểu có tên việc và cách sửa.
// Backend vẫn giữ câu gốc cho test và log; chỉ phần hiển thị cho người dùng được viết lại.
import type { Task } from "./types.ts";

const STATUS: Record<string, string> = { Doing: "đang làm", Done: "đã xong", "To Do": "cần làm" };

export function friendlyErrors(errors: string[], tasks: Task[]): string[] {
  const name = (id: string) => {
    const task = tasks.find((item) => item.id === id);
    return task ? `“${task.name}”` : id;
  };
  const missingDays: string[] = [];
  const missingFinish: string[] = [];
  const out: string[] = [];
  for (const error of errors) {
    let match = /^'([^']+)' \((Doing|Done)\) cần công việc tiên quyết '([^']+)' ở trạng thái Done\.$/.exec(error);
    if (match) {
      const [, id, status, dep] = match;
      out.push(`${name(id)} ${STATUS[status]} nhưng việc phải làm trước nó là ${name(dep)} chưa xong. `
        + `Đánh dấu ${name(dep)} là Xong (nhớ ghi ngày xong), hoặc chuyển ${name(id)} về Cần làm.`);
      continue;
    }
    match = /^Nhập số ngày còn lại \(số nguyên dương\) cho '([^']+)' \(Doing\)\.$/.exec(error);
    if (match) { missingDays.push(name(match[1])); continue; }
    match = /^Nhập ngày hoàn thành thực tế cho '([^']+)' \(Done\)\.$/.exec(error);
    if (match) { missingFinish.push(name(match[1])); continue; }
    match = /^Chỉ nhập số ngày còn lại cho công việc Doing: '([^']+)'\.$/.exec(error);
    if (match) { out.push(`${name(match[1])} không phải việc đang làm nên không cần ghi số ngày còn lại. Xóa ô đó đi nhé.`); continue; }
    match = /^Chỉ công việc Done mới được có ngày hoàn thành thực tế: '([^']+)'\.$/.exec(error);
    if (match) { out.push(`${name(match[1])} chưa xong nên chưa cần ngày xong thực tế. Xóa ngày đó đi nhé.`); continue; }
    match = /^Ngày hoàn thành của '([^']+)' (?:phải sau|không được trước) ngày hoàn thành của tiên quyết '([^']+)'\.$/.exec(error);
    if (match) { out.push(`${name(match[1])} đang ghi xong trước ${name(match[2])}, dù nó được làm sau. Bạn xem lại hai ngày xong nhé.`); continue; }
    if (error === "Lịch đang áp dụng vẫn được giữ.") { out.push("Lịch cũ vẫn được giữ nguyên, chưa có gì bị đổi."); continue; }
    out.push(error.replace(/\bDoing\b/g, "Đang làm").replace(/\bDone\b/g, "Xong").replace(/\bTo Do\b/g, "Cần làm")
      .replace(/công việc tiên quyết/g, "việc phải làm trước").replace(/tiên quyết/g, "việc làm trước"));
  }
  const lead: string[] = [];
  if (missingDays.length) lead.push(`Ghi số ngày còn lại (ô “Còn lại thực tế”) cho ${missingDays.join(", ")}.`);
  if (missingFinish.length) lead.push(`Ghi ngày xong thực tế cho ${missingFinish.join(", ")}.`);
  return [...lead, ...out];
}
