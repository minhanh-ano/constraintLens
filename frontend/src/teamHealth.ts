// Trả lời 3 câu hỏi một nhóm cần biết ngay khi mở app:
// 1) Có kịp hạn không?  2) Ai đang ôm nhiều việc nhất?  3) Việc nào đang quyết định ngày xong của cả nhóm?
// Khi chưa có lịch, dùng ước tính chặn dưới (chuỗi việc nối nhau dài nhất, hoặc người nhiều việc nhất),
// nên câu "trễ" là chắc chắn trễ, còn câu "kịp" luôn ghi rõ là ước tính.
import { isWeekendIso, taskAssigneeIds } from "./assignees.ts";
import { dateAtOffset, dayOffset, formatDate } from "./calendar.ts";
import type { ProjectMember, Task, WorkCalendarConfig } from "./types.ts";

export interface MemberLoad { member: ProjectMember; days: number; tasks: number }

export interface Suggestion {
  kind: "reassign" | "extend" | "assign" | "shorten";
  /** "deadline": làm theo thì kịp hạn (hoặc là cách duy nhất); "balance": chỉ giúp chia đều việc. */
  group: "deadline" | "balance";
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
  unassignedDays: number;
  chain: Task[];
  /** Tổng số ngày của chuỗi việc nối nhau dài nhất (chưa xong). */
  chainDays: number;
  /** Số ngày làm việc từ ngày bắt đầu tới hạn nộp (tính cả hai đầu, bỏ ngày nghỉ chung). */
  windowDays: number | null;
  /** Vì sao trễ: chuỗi việc nối nhau quá dài, hay một bạn ôm quá nhiều việc. */
  lateCause: "chain" | "load" | null;
  suggestions: Suggestion[];
}

interface PlanInput { finalDate: string | null; scheduled: { id: string; start_day: number; end_day: number }[] }

/** Viết hoa chữ đầu mỗi từ của tên ("bình" -> "Bình") để câu chữ trong khung đọc tự nhiên. */
export function niceName(name: string) {
  return name.trim().replace(/(^|\s)(\p{Ll})/gu, (_, space: string, letter: string) => space + letter.toLocaleUpperCase("vi"));
}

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

function isOffDay(iso: string, calendar?: WorkCalendarConfig) {
  return !!calendar && (calendar.holidays?.includes(iso) || (calendar.exclude_weekends && isWeekendIso(iso)));
}

/** Ngày làm việc thứ `days` tính từ `start` (bỏ cuối tuần/ngày lễ nếu nhóm nghỉ). */
export function workingFinish(start: string, days: number, calendar?: WorkCalendarConfig): string {
  let offset = -1;
  for (let counted = 0; counted < days && offset < 3650;) {
    offset += 1;
    if (!isOffDay(dateAtOffset(start, offset), calendar)) counted += 1;
  }
  return dateAtOffset(start, Math.max(offset, 0));
}

/** Số ngày làm việc từ `start` tới `end` (tính cả hai đầu). */
export function workingDaysBetween(start: string, end: string, calendar?: WorkCalendarConfig): number {
  const total = dayOffset(start, end) + 1;
  let count = 0;
  for (let offset = 0; offset < Math.min(total, 3650); offset += 1) {
    if (!isOffDay(dateAtOffset(start, offset), calendar)) count += 1;
  }
  return count;
}

export function teamHealth(
  tasks: Task[], members: ProjectMember[], start: string | null, deadline: string | null, plan: PlanInput | null,
  calendar?: WorkCalendarConfig,
): TeamHealth {
  const loads = memberLoads(tasks, members);
  const unassigned = tasks.filter((task) => open(task) && taskAssigneeIds(task).length === 0);
  const unassignedDays = unassigned.reduce((sum, task) => sum + task.duration, 0);
  const hasPlan = !!plan?.scheduled.length;
  const chain = hasPlan && plan ? chainFromPlan(tasks, plan) : longestChain(tasks);
  const chainDays = longestChain(tasks).reduce((sum, task) => sum + task.duration, 0);
  const busiest = loads[0]?.days ?? 0;
  const estimateDays = Math.max(chainDays, busiest);

  let finishDate: string | null = plan?.finalDate ?? null;
  const estimated = !finishDate;
  if (!finishDate && start && estimateDays > 0) finishDate = workingFinish(start, estimateDays, calendar);
  const gap = deadline && finishDate ? dayOffset(finishDate, deadline) : null;
  const daysLate = gap !== null && gap < 0 ? -gap : 0;
  const slack = gap !== null && gap >= 0 ? gap : null;
  const windowDays = start && deadline ? Math.max(0, workingDaysBetween(start, deadline, calendar)) : null;

  const overloadOf = (list: MemberLoad[]) => {
    const sorted = [...list].sort((a, b) => b.days - a.days);
    const average = sorted.length ? sorted.reduce((sum, load) => sum + load.days, 0) / sorted.length : 0;
    const top = sorted[0];
    const low = sorted.length > 1 ? sorted[sorted.length - 1] : null;
    return { top: top && low && top.days - low.days >= 3 && top.days >= average * 1.3 ? top : null, low };
  };
  const { top: overloaded, low: lightest } = overloadOf(loads);

  // Thử trước trên một bản nháp số ngày của từng bạn, để các gợi ý không giẫm lên nhau
  // (VD: không vừa giao việc mới vừa chuyển thêm việc cho cùng một bạn đang rảnh).
  const projected = loads.map((load) => ({ ...load }));
  const balance: Suggestion[] = [];
  if (projected.length) {
    for (const task of [...unassigned].sort((a, b) => b.duration - a.duration)) {
      const target = projected.reduce((low, load) => (load.days < low.days ? load : low), projected[0]);
      target.days += task.duration;
      balance.push({ kind: "assign", group: "balance", text: `Giao "${task.name}" (${task.duration} ngày) cho ${niceName(target.member.name)}`, taskId: task.id, memberId: target.member.id });
    }
  }
  const after = overloadOf(projected);
  if (after.top && after.low) {
    // Ưu tiên chuyển việc nằm trên chuỗi quyết định ngày xong. Trong số đó chọn việc làm hai người
    // cân nhau nhất (gần nửa khoảng chênh), hòa thì chọn việc dài hơn. Không có thì lấy việc ngắn nhất.
    const from = after.top;
    const to = after.low;
    const own = tasks.filter((task) => open(task) && taskAssigneeIds(task).length === 1 && task.assignee_id === from.member.id && task.status !== "Doing");
    const half = (from.days - to.days) / 2;
    const fit = (task: Task) => Math.abs(task.duration - half);
    const onChain = own.filter((task) => chain.includes(task)).sort((a, b) => fit(a) - fit(b) || b.duration - a.duration);
    const pick = onChain[0] ?? [...own].sort((a, b) => fit(a) - fit(b) || a.duration - b.duration)[0];
    if (pick && pick.duration < from.days - to.days) {
      from.days -= pick.duration;
      to.days += pick.duration;
      balance.push({ kind: "reassign", group: "balance", text: `Chuyển "${pick.name}" (${pick.duration} ngày) từ ${niceName(from.member.name)} sang ${niceName(to.member.name)}`, taskId: pick.id, memberId: to.member.id });
    }
  }

  let lateCause: TeamHealth["lateCause"] = null;
  const fixes: Suggestion[] = [];
  if (daysLate > 0 && deadline) {
    lateCause = windowDays !== null && chainDays > windowDays ? "chain" : "load";
    // Ước tính sau khi làm theo các gợi ý chia việc (chuỗi việc nối nhau thì chia lại cũng không ngắn đi).
    const projectedBusiest = Math.max(0, ...projected.map((load) => load.days));
    const projectedFinish = !hasPlan && start ? workingFinish(start, Math.max(chainDays, projectedBusiest), calendar) : null;
    const balanceFixesIt = projectedFinish !== null && projectedFinish <= deadline && balance.length > 0;
    if (balanceFixesIt) {
      for (const item of balance) item.group = "deadline";
    } else {
      if (lateCause === "chain" && windowDays !== null) {
        const need = chainDays - windowDays;
        const longest = [...chain].sort((a, b) => b.duration - a.duration)[0];
        if (longest) {
          fixes.push({ kind: "shorten", group: "deadline", text: need < longest.duration
            ? `Rút "${longest.name}" từ ${longest.duration} xuống ${longest.duration - need} ngày`
            : `Bớt tổng cộng ${need} ngày ở các việc nối tiếp nhau, bắt đầu từ "${longest.name}"`, taskId: longest.id });
        }
      }
      const newDeadline = projectedFinish && projectedFinish > deadline ? projectedFinish : finishDate ?? dateAtOffset(deadline, daysLate);
      fixes.push({ kind: "extend", group: "deadline", text: `Xin lùi hạn nộp sang ${formatDate(newDeadline)} (thêm ${dayOffset(deadline, newDeadline)} ngày)`, deadline: newDeadline });
    }
  }
  const suggestions = [...fixes, ...balance];
  return {
    deadline, finishDate, estimated, daysLate, slack, loads, overloaded, lightest, unassigned, unassignedDays,
    chain, chainDays, windowDays, lateCause, suggestions,
  };
}
