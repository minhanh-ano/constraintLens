import { formatAssignees, taskAssigneeIds } from "./assignees.ts";
import { dateAtOffset, dayOffset, formatDate } from "./calendar.ts";
import type { Plan } from "./plans.ts";
import type { ProjectMember, SchedulingIR } from "./types.ts";

export type ReminderKind = "overdue" | "due_soon" | "starting_soon" | "deadline_soon" | "deadline_overdue";

export interface ReminderItem {
  id: string;
  kind: ReminderKind;
  taskId?: string;
  title: string;
  dateIso: string;
  daysDelta: number;
  assignees: string;
  detail: string;
}

export function localTodayIso(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Tính danh sách các công việc sắp đến hạn, sắp bắt đầu hoặc quá hạn
 * dựa trên lịch đã chấp nhận và hạn nộp mục tiêu của dự án.
 */
export function computeUpcomingReminders(
  ir: SchedulingIR,
  plan: Plan | null,
  leadDays = 2,
  todayIso = localTodayIso(),
  deadlineIso: string | null = null,
): ReminderItem[] {
  const safeLead = Math.max(1, Math.min(7, Math.round(leadDays) || 2));
  const items: ReminderItem[] = [];
  const members: ProjectMember[] = ir.members ?? [];
  const memberById = new Map(members.map((m) => [m.id, m.name]));
  const statusByTaskId = new Map(ir.tasks.map((t) => [t.id, t.status ?? "To Do"]));

  const effectiveDeadline = deadlineIso ?? plan?.calendar.target_deadline_date ?? null;
  if (effectiveDeadline) {
    const delta = dayOffset(todayIso, effectiveDeadline);
    const unfinished = ir.tasks.filter((t) => (t.status ?? "To Do") !== "Done").length;
    if (unfinished > 0) {
      if (delta < 0) {
        items.push({
          id: `deadline-overdue-${effectiveDeadline}`,
          kind: "deadline_overdue",
          title: `Hạn nộp dự án (${formatDate(effectiveDeadline)})`,
          dateIso: effectiveDeadline,
          daysDelta: delta,
          assignees: "Cả nhóm",
          detail: `Đã quá hạn nộp ${Math.abs(delta)} ngày (còn ${unfinished} việc chưa xong).`,
        });
      } else if (delta <= safeLead) {
        items.push({
          id: `deadline-soon-${effectiveDeadline}`,
          kind: "deadline_soon",
          title: `Hạn nộp dự án (${formatDate(effectiveDeadline)})`,
          dateIso: effectiveDeadline,
          daysDelta: delta,
          assignees: "Cả nhóm",
          detail: delta === 0
            ? `Hôm nay là hạn nộp dự án (còn ${unfinished} việc chưa xong).`
            : `Còn ${delta} ngày nữa tới hạn nộp dự án (${unfinished} việc chưa xong).`,
        });
      }
    }
  }

  if (!plan) return items;

  const projectStart = plan.calendar.project_start_date;
  for (const scheduled of plan.scheduledTasks) {
    const status = statusByTaskId.get(scheduled.id) ?? "To Do";
    if (status === "Done") continue;

    const startIso = dateAtOffset(projectStart, scheduled.start_day);
    const endIso = dateAtOffset(projectStart, Math.max(scheduled.start_day, scheduled.end_day - 1));
    const daysUntilEnd = dayOffset(todayIso, endIso);
    const daysUntilStart = dayOffset(todayIso, startIso);
    const assignees = formatAssignees(taskAssigneeIds(scheduled), memberById);

    if (daysUntilEnd < 0) {
      items.push({
        id: `overdue-${scheduled.id}`,
        kind: "overdue",
        taskId: scheduled.id,
        title: `${scheduled.id} · ${scheduled.name}`,
        dateIso: endIso,
        daysDelta: daysUntilEnd,
        assignees,
        detail: `Quá hạn dự kiến ${Math.abs(daysUntilEnd)} ngày (lẽ ra xong ${formatDate(endIso)}).`,
      });
    } else if (daysUntilEnd <= safeLead) {
      items.push({
        id: `due-${scheduled.id}`,
        kind: "due_soon",
        taskId: scheduled.id,
        title: `${scheduled.id} · ${scheduled.name}`,
        dateIso: endIso,
        daysDelta: daysUntilEnd,
        assignees,
        detail: daysUntilEnd === 0
          ? `Đến hạn hôm nay (${formatDate(endIso)}).`
          : `Còn ${daysUntilEnd} ngày nữa đến hạn (${formatDate(endIso)}).`,
      });
    } else if (daysUntilStart >= 0 && daysUntilStart <= safeLead && status === "To Do") {
      items.push({
        id: `start-${scheduled.id}`,
        kind: "starting_soon",
        taskId: scheduled.id,
        title: `${scheduled.id} · ${scheduled.name}`,
        dateIso: startIso,
        daysDelta: daysUntilStart,
        assignees,
        detail: daysUntilStart === 0
          ? `Bắt đầu làm từ hôm nay (${formatDate(startIso)}).`
          : `Sắp bắt đầu sau ${daysUntilStart} ngày (${formatDate(startIso)}).`,
      });
    }
  }

  const order: Record<ReminderKind, number> = {
    deadline_overdue: 0,
    overdue: 1,
    deadline_soon: 2,
    due_soon: 3,
    starting_soon: 4,
  };
  return items.sort((a, b) => (order[a.kind] - order[b.kind]) || (a.daysDelta - b.daysDelta));
}

export function formatReminderMessage(
  projectName: string,
  items: ReminderItem[],
  leadDays: number,
  todayIso = localTodayIso(),
): string {
  const lines: string[] = [
    `🔔 NHẮC VIỆC DỰ ÁN: ${projectName} (ngày ${formatDate(todayIso)})`,
  ];
  if (items.length === 0) {
    lines.push(`Hiện không có việc nào quá hạn hoặc đến hạn trong ${leadDays} ngày tới. Cả nhóm cứ tiếp tục theo lịch nhé!`);
    return lines.join("\n");
  }
  lines.push(`Có ${items.length} mốc cần chú ý trong ${leadDays} ngày tới:`);
  for (const item of items) {
    const icon = item.kind === "overdue" || item.kind === "deadline_overdue"
      ? "🔴"
      : item.kind === "due_soon" || item.kind === "deadline_soon"
        ? "🟠"
        : "🔵";
    lines.push(`${icon} ${item.title} — ${item.assignees}: ${item.detail}`);
  }
  lines.push("— Gửi từ ConstraintLens");
  return lines.join("\n");
}
