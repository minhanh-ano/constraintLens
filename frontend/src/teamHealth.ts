// Trả lời 3 câu hỏi một nhóm cần biết ngay khi mở app:
// 1) Có kịp hạn không?  2) Ai đang ôm nhiều việc nhất?  3) Việc nào đang quyết định ngày xong của cả nhóm?
// Khi chưa có lịch, dùng ước tính chặn dưới (chuỗi việc nối nhau dài nhất, hoặc người nhiều việc nhất),
// nên câu "trễ" là chắc chắn trễ, còn câu "kịp" luôn ghi rõ là ước tính.
import { taskAssigneeIds } from "./assignees.ts";
import { dateAtOffset, dayOffset } from "./calendar.ts";
import type { ProjectMember, Task } from "./types.ts";

export interface MemberLoad { member: ProjectMember; days: number; tasks: number }

export interface Suggestion {
  kind: "reassign" | "extend" | "assign";
  text: string;
  taskId?: string;
  memberId?: string;
  deadline?: string;
}

export interface TeamHealth {
  deadline: string | null;
  finishDate: string | null;
  estimated: boolean;
  daysLate: number;
  slack: number | null;
  loads: MemberLoad[];
  overloaded: MemberLoad | null;
  lightest: MemberLoad | null;
  unassigned: Task[];
  chain: Task[];
  suggestions: Suggestion[];
}

interface PlanInput { finalDate: string | null; scheduled: { id: string; start_day: number; end_day: number }[] }

function open(task: Task) {
  return task.status !== "Done";
}

/** Chuỗi việc nối nhau (theo "làm sau") có tổng số ngày dài nhất, chỉ tính việc chưa xong. */
export function longestChain(tasks: Task[]): Task[] {
  const byId = new Map(tasks.filter(open).map((task) => [task.id, task]));
  const memo = new Map<string, { days: number; path: Task[] }>();
  const visiting = new Set<string>();
  const walk = (task: Task): { days: number; path: Task[] } => {
    const cached = memo.get(task.id);
    if (cached) return cached;
    if (visiting.has(task.id)) return { days: 0, path: [] }; // vòng phụ thuộc: để bộ kiểm tra khác báo lỗi
    visiting.add(task.id);
    let best = { days: 0, path: [] as Task[] };
    for (const id of task.dependencies) {
      const before = byId.get(id);
      if (!before) continue;
      const result = walk(before);
      if (result.days > best.days) best = result;
    }
    visiting.delete(task.id);
    const result = { days: best.days + task.duration, path: [...best.path, task] };
    memo.set(task.id, result);
    return result;
  };
  let longest = { days: 0, path: [] as Task[] };
  for (const task of byId.values()) {
    const result = walk(task);
    if (result.days > longest.days) longest = result;
  }
  return longest.path;
}

export function memberLoads(tasks: Task[], members: ProjectMember[]): MemberLoad[] {
  return members.map((member) => {
    const own = tasks.filter((task) => open(task) && taskAssigneeIds(task).includes(member.id));
    return { member, days: own.reduce((sum, task) => sum + task.duration, 0), tasks: own.length };
  }).sort((a, b) => b.days - a.days);
}

function chainFromPlan(tasks: Task[], plan: PlanInput): Task[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const slots = new Map(plan.scheduled.map((slot) => [slot.id, slot]));
  const finish = Math.max(...plan.scheduled.map((slot) => slot.end_day));
  let current = plan.scheduled.find((slot) => slot.end_day === finish);
  const path: Task[] = [];
  while (current) {
    const task = byId.get(current.id);
    if (!task || path.includes(task)) break;
    path.unshift(task);
    const start = current.start_day;
    const taskIds = taskAssigneeIds(task);
    const nextId = task.dependencies.find((id) => slots.get(id)?.end_day === start)
      ?? plan.scheduled.find((slot) => {
        if (slot.end_day !== start) return false;
        const otherTask = byId.get(slot.id);
        return otherTask ? taskAssigneeIds(otherTask).some((id) => taskIds.includes(id)) : false;
      })?.id;
    current = nextId ? slots.get(nextId) : undefined;
  }
  return path.filter(open);
}

export function teamHealth(
  tasks: Task[], members: ProjectMember[], start: string | null, deadline: string | null, plan: PlanInput | null,
): TeamHealth {
  const loads = memberLoads(tasks, members);
  const unassigned = tasks.filter((task) => open(task) && taskAssigneeIds(task).length === 0);
  const chain = plan?.scheduled.length ? chainFromPlan(tasks, plan) : longestChain(tasks);
  const chainDays = longestChain(tasks).reduce((sum, task) => sum + task.duration, 0);
  const busiest = loads[0]?.days ?? 0;
  const estimateDays = Math.max(chainDays, busiest);

  let finishDate: string | null = plan?.finalDate ?? null;
  const estimated = !finishDate;
  if (!finishDate && start && estimateDays > 0) finishDate = dateAtOffset(start, estimateDays - 1);
  const gap = deadline && finishDate ? dayOffset(finishDate, deadline) : null;
  const daysLate = gap !== null && gap < 0 ? -gap : 0;
  const slack = gap !== null && gap >= 0 ? gap : null;

  const average = loads.length ? loads.reduce((sum, load) => sum + load.days, 0) / loads.length : 0;
  const top = loads[0];
  const lightest = loads.length > 1 ? loads[loads.length - 1] : null;
  const overloaded = top && lightest && top.days - lightest.days >= 3 && top.days >= average * 1.3 ? top : null;

  const suggestions: Suggestion[] = [];
  if (unassigned.length && lightest) {
    suggestions.push({ kind: "assign", text: `Giao ${unassigned.length} việc chưa ai nhận cho ${lightest.member.name}`, memberId: lightest.member.id });
  }
  if (overloaded && lightest) {
    // Ưu tiên chuyển việc nằm trên chuỗi quyết định ngày xong. Trong số đó chọn việc làm hai người
    // cân nhau nhất (gần nửa khoảng chênh), hòa thì chọn việc dài hơn. Không có thì lấy việc ngắn nhất.
    const own = tasks.filter((task) => open(task) && taskAssigneeIds(task).length === 1 && task.assignee_id === overloaded.member.id && task.status !== "Doing");
    const half = (overloaded.days - lightest.days) / 2;
    const balance = (task: Task) => Math.abs(task.duration - half);
    const onChain = own.filter((task) => chain.includes(task)).sort((a, b) => balance(a) - balance(b) || b.duration - a.duration);
    const pick = onChain[0] ?? [...own].sort((a, b) => a.duration - b.duration)[0];
    if (pick && pick.duration < overloaded.days - lightest.days) {
      suggestions.push({ kind: "reassign", text: `Chuyển "${pick.name}" từ ${overloaded.member.name} sang ${lightest.member.name}`, taskId: pick.id, memberId: lightest.member.id });
    }
  }
  if (daysLate > 0 && deadline) {
    const newDeadline = dateAtOffset(deadline, daysLate);
    suggestions.push({ kind: "extend", text: `Xin lùi hạn thêm ${daysLate} ngày`, deadline: newDeadline });
  }
  return { deadline, finishDate, estimated, daysLate, slack, loads, overloaded, lightest, unassigned, chain, suggestions };
}
