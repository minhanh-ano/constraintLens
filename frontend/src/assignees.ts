import { dateAtOffset, dayOffset } from "./calendar.ts";
import type { ProjectMember, WorkCalendarConfig } from "./types";

export interface AssigneeLike {
  assignee_id?: string | null;
  assignee_ids?: string[] | null;
}

/** Trả về danh sách đầy đủ ID thành viên phụ trách (không trùng, người chính đứng đầu). */
export function taskAssigneeIds(task: AssigneeLike): string[] {
  const list = task.assignee_ids?.filter(Boolean) ?? [];
  if (list.length > 0) {
    const ordered = task.assignee_id ? [task.assignee_id, ...list] : list;
    return [...new Set(ordered)];
  }
  return task.assignee_id ? [task.assignee_id] : [];
}

/** Chuẩn hóa patch phân công: đồng bộ assignee_id và chỉ lưu assignee_ids khi có từ 2 người trở lên. */
export function normalizeAssigneePatch(ids: string[]): { assignee_id: string | null; assignee_ids: string[] } {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  return {
    assignee_id: unique[0] ?? null,
    assignee_ids: unique.length > 1 ? unique : [],
  };
}

/** Kiểm tra một công việc có khớp bộ lọc thành viên hiện tại không. */
export function matchesMemberFilter(task: AssigneeLike, memberFilter?: string): boolean {
  if (!memberFilter) return true;
  const ids = taskAssigneeIds(task);
  if (memberFilter === "unassigned") return ids.length === 0;
  return ids.includes(memberFilter);
}

/** Hiển thị tên một hoặc nhiều thành viên gọn gàng (VD: "An" hoặc "An + Bình"). */
export function formatAssignees(
  ids: string[],
  memberById: ReadonlyMap<string, string>,
  emptyLabel = "Chưa phân công",
  separator = " + ",
): string {
  if (ids.length === 0) return emptyLabel;
  return ids.map((id) => memberById.get(id) ?? "Thành viên không hợp lệ").join(separator);
}

const WEEKDAY_SHORT_VI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** Lấy thứ viết tắt tiếng Việt (T2..T7, CN) cho ngày ISO YYYY-MM-DD. */
export function weekdayShortVi(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return WEEKDAY_SHORT_VI[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function isWeekendIso(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd === 0 || wd === 6;
}

export interface DayOffInfo {
  kind: "pto" | "holiday" | "weekend";
  shortLabel: string;
  detail: string;
}

/** Kiểm tra một ngày cụ thể có phải ngày nghỉ (cuối tuần / lễ chung / bận cá nhân) không. */
export function getDayOffInfo(
  iso: string,
  members: ProjectMember[],
  workCalendar?: WorkCalendarConfig,
): DayOffInfo | null {
  if (workCalendar?.holidays?.includes(iso)) {
    return { kind: "holiday", shortLabel: "Lễ", detail: "Ngày nghỉ lễ chung của nhóm" };
  }
  if (workCalendar?.exclude_weekends && isWeekendIso(iso)) {
    return { kind: "weekend", shortLabel: "Nghỉ", detail: "Nghỉ cuối tuần (Thứ 7 / Chủ nhật)" };
  }
  const busyMembers: string[] = [];
  for (const member of members) {
    for (const rng of member.unavailable_ranges ?? []) {
      if (iso >= rng.start_date && iso <= rng.end_date) {
        busyMembers.push(rng.note ? `${member.name} (${rng.note})` : member.name);
        break;
      }
    }
  }
  if (busyMembers.length > 0) {
    return {
      kind: "pto",
      shortLabel: "Bận",
      detail: `Ngày bận riêng: ${busyMembers.join(", ")}`,
    };
  }
  return null;
}

/** Trả về tập offset ngày làm việc thực tế của 1 ScheduledTask (ưu tiên kết quả trực tiếp từ CP-SAT). */
export function resolveWorkingDays(
  task: { start_day: number; end_day: number; working_days?: number[]; assignee_id?: string | null; assignee_ids?: string[] },
  projectStartDate: string,
  memberMap: ReadonlyMap<string, ProjectMember>,
  workCalendar?: WorkCalendarConfig,
): Set<number> {
  if (task.working_days && task.working_days.length > 0) {
    return new Set(task.working_days);
  }
  const assignedMembers = taskAssigneeIds(task)
    .map((id) => memberMap.get(id))
    .filter((m): m is ProjectMember => Boolean(m));
  const result = new Set<number>();
  for (let d = task.start_day; d < task.end_day; d += 1) {
    const iso = dateAtOffset(projectStartDate, d);
    if (!getDayOffInfo(iso, assignedMembers, workCalendar)) {
      result.add(d);
    }
  }
  return result;
}

/** Tính số ngày offset của một ngày ISO so với ngày bắt đầu dự án. */
export function safeDayOffset(start: string, target: string): number {
  return dayOffset(start, target);
}
