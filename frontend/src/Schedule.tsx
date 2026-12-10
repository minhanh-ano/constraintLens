import { CalendarPlus, FileSpreadsheet, ImageDown, Printer } from "lucide-react";
import { dateAtOffset, dayOffset, formatDate } from "./calendar";
import { buildIcsCalendar, buildScheduleCsv, downloadTextFile, exportGanttPng, exportGanttPrintReport, exportSlug } from "./exports";
import { assessDeadline, type Plan } from "./plans";
import type { ProjectMember } from "./types";
import { taskCategory } from "./ProjectEditor";

import { timelineAxis } from "./timeline";

export function Schedule({ plan, members, deadline, projectName = "Dự án", memberFilter = "", criticalOnly = false, onExportNotice }: {
  plan: Plan;
  members: ProjectMember[];
  deadline: string | null;
  projectName?: string;
  memberFilter?: string;
  criticalOnly?: boolean;
  onExportNotice?: (message: string) => void;
}) {
  const { calendar, recovery, scheduledTasks } = plan;
  const start = calendar.project_start_date;
  const finish = calendar.project_finish_day_exclusive;
  const replanningDay = recovery?.replanning_start_day ?? null;
  // Both reference lines show boundaries. The deadline line is after the inclusive deadline date.
  const deadlineBoundary = deadline === null || deadline < start ? null : dayOffset(start, deadline) + 1;
  const endDay = Math.max(1, finish ?? 0, deadlineBoundary ?? 0, (replanningDay ?? 0) + 1);
  const { ticks, width, position } = timelineAxis(start, endDay);
  const taskById = new Map(plan.tasks.map((task) => [task.id, task]));
  const memberById = new Map([...plan.members, ...members].map((member) => [member.id, member.name]));
  const queueWait = scheduledTasks.reduce((total, task) => total + task.queue_wait_days, 0);
  const daysLate = assessDeadline(plan, deadline)?.daysLate;
  const completionLabel = recovery?.remaining_horizon_days === 0 ? "Hoàn thành thực tế" : "Ngày làm việc cuối";
  const memberTone = new Map([...plan.members, ...members].map((member, index, all) =>
    [member.id, String(all.findIndex((item) => item.id === member.id) % 6)]));
  // Việc "gấp" (đường găng): trễ một ngày là cả dự án trễ. Đi ngược từ việc kết thúc cuối cùng,
  // nối qua việc tiên quyết hoặc việc trước đó của cùng một người khi chúng sát nhau.
  const critical = new Set<string>();
  if (finish !== null) {
    const queue = scheduledTasks.filter((task) => task.end_day === finish);
    while (queue.length) {
      const current = queue.pop()!;
      if (critical.has(current.id)) continue;
      critical.add(current.id);
      for (const other of scheduledTasks) {
        if (other.end_day !== current.start_day || critical.has(other.id)) continue;
        if (current.dependencies.includes(other.id) || (other.assignee_id && other.assignee_id === current.assignee_id)) queue.push(other);
      }
    }
  }

  const metrics = [
    [completionLabel, calendar.final_work_date ? formatDate(calendar.final_work_date) : "Chưa rõ"],
    ["Thời gian dự án", finish === null ? "Chưa rõ" : `${finish} ngày`],
    ["Công việc trong lịch", plan.tasks.length],
    ["Chất lượng lịch", plan.status === "OPTIMAL" ? "Ngắn nhất có thể" : plan.status === "FEASIBLE" ? "Làm được, có thể ngắn hơn" : plan.status],
    ["Hạn mục tiêu", deadline === null ? "Chưa đặt" : daysLate === undefined ? "Chưa rõ" : daysLate ? `Trễ ${daysLate} ngày` : "Đúng hạn"],
  ];
  const grid = <>
    {ticks.slice(1).map(({ day }) => (
      <span key={day} aria-hidden="true" className="absolute inset-y-0 border-l border-zinc-700/60" style={{ left: position(day) }} />
    ))}
    {deadlineBoundary !== null && <span aria-hidden="true" className="absolute inset-y-0 z-10 border-l border-dashed border-amber-400/80"
      style={deadlineBoundary === endDay ? { right: 0 } : { left: position(deadlineBoundary) }} />}
    {replanningDay !== null && <span aria-hidden="true" className="absolute inset-y-0 z-10 border-l-2 border-sky-400/80"
      style={{ left: position(replanningDay) }} />}
  </>;

  const matchesMember = (assigneeId: string | null | undefined) => {
    if (!memberFilter) return true;
    if (memberFilter === "unassigned") return !assigneeId;
    return assigneeId === memberFilter;
  };
  const visibleCompleted = (recovery?.completed_tasks ?? []).filter((task) => matchesMember(task.assignee_id));
  const visibleScheduled = scheduledTasks.filter((task) => matchesMember(task.assignee_id));
  const filterMemberName = memberFilter && memberFilter !== "unassigned" ? memberById.get(memberFilter) : "";

  function handleExportIcs() {
    const ics = buildIcsCalendar(plan, members, projectName, memberFilter || undefined);
    const name = `${exportSlug(projectName, filterMemberName || "lich")}.ics`;
    downloadTextFile(ics, name, "text/calendar;charset=utf-8");
    onExportNotice?.(`Đã xuất lịch ${name} (nhập được vào Google Calendar / Outlook).`);
  }

  function handleExportCsv() {
    const csv = buildScheduleCsv(plan, members, critical, memberFilter || undefined);
    const name = `${exportSlug(projectName, filterMemberName || "lich")}.csv`;
    downloadTextFile(csv, name, "text/csv;charset=utf-8");
    onExportNotice?.(`Đã xuất bảng lịch ${name}.`);
  }

  function handleExportPng() {
    if (exportGanttPng(plan, members, projectName, deadline, critical, memberFilter || undefined)) {
      onExportNotice?.("Đã tải ảnh biểu đồ Gantt (.png).");
    }
  }

  function handlePrintPdf() {
    if (!exportGanttPrintReport(plan, members, projectName, deadline, critical, memberFilter || undefined)) {
      onExportNotice?.("Trình duyệt đang chặn cửa sổ in. Hãy cho phép popup rồi thử lại.");
    }
  }

  return (
    <div className="space-y-3">
      <dl className="metric-strip">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={`text-sm font-semibold tabular-nums ${label === "Hạn mục tiêu" && daysLate !== undefined
              ? daysLate ? "text-amber-200" : "text-emerald-300" : ""}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="schedule-export-bar" role="group" aria-label="Xuất lịch và báo cáo">
        <button type="button" className="button" onClick={handleExportIcs} disabled={visibleScheduled.length === 0}>
          <CalendarPlus size={15} aria-hidden="true" /> Xuất lịch (.ics){filterMemberName ? ` · ${filterMemberName}` : ""}
        </button>
        <button type="button" className="button" onClick={handleExportCsv} disabled={visibleScheduled.length === 0 && visibleCompleted.length === 0}>
          <FileSpreadsheet size={15} aria-hidden="true" /> Xuất CSV
        </button>
        <button type="button" className="button" onClick={handleExportPng} disabled={visibleScheduled.length === 0}>
          <ImageDown size={15} aria-hidden="true" /> Ảnh Gantt (.png)
        </button>
        <button type="button" className="button" onClick={handlePrintPdf} disabled={visibleScheduled.length === 0}>
          <Printer size={15} aria-hidden="true" /> In / Lưu PDF
        </button>
      </div>
      <p className="helper">
        Bắt đầu {formatDate(start)}. {queueWait > 0 ? `Có lúc việc phải chờ người làm rảnh, tổng cộng ${queueWait} ngày.` : "Không việc nào phải chờ người làm rảnh."}
        {critical.size > 0 && ` Viền đỏ là ${critical.size} việc gấp: trễ một ngày là cả dự án trễ.`}
        {recovery && ` · Khoảng lịch còn lại: ${recovery.remaining_horizon_days} ngày`}
      </p>
      {recovery?.remaining_horizon_days === 0 && <p className="notice success">Không còn công việc cần lập lịch.</p>}
      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--ink)]" aria-label="Chú giải biểu đồ">
        <li className="flex items-center gap-1.5"><span className="gantt-bar h-2.5 w-4 rounded-sm border" data-note-tone="1" aria-hidden="true" /> Mỗi màu là một bạn</li>
        {critical.size > 0 && <li className="flex items-center gap-1.5"><span className="gantt-bar is-critical h-2.5 w-4 rounded-sm border" data-note-tone="0" aria-hidden="true" /> Việc gấp</li>}
        {queueWait > 0 && <li className="flex items-center gap-1.5"><span className="gantt-wait h-2.5 w-4 rounded-sm" aria-hidden="true" /> Thời gian chờ</li>}
        {!!recovery?.completed_tasks.length && <li className="flex items-center gap-1.5"><span className="mx-1 size-2 rotate-45 bg-emerald-400" aria-hidden="true" /> Hoàn thành thực tế</li>}
        {deadlineBoundary !== null && deadline !== null && <li className="flex items-center gap-1.5"><span className="mx-1 h-3 border-l border-dashed border-amber-400" aria-hidden="true" /> Hết hạn ngày {formatDate(deadline)}</li>}
        {recovery?.replanning_start_date && <li className="flex items-center gap-1.5"><span className="mx-1 h-3 border-l-2 border-sky-400" aria-hidden="true" />
          Lập lại lịch từ {formatDate(recovery.replanning_start_date)} · Tiến độ đến hết {formatDate(recovery.progress_as_of_date)}
        </li>}
      </ul>
      <p className="helper min-[760px]:hidden">Cuộn ngang để xem thêm ngày.</p>
      <div className="panel overflow-x-auto" role="region" aria-label="Biểu đồ Gantt" tabIndex={0}>
        <div className="divide-y divide-zinc-800" style={{ minWidth: width }}>
          <div className="gantt-row gantt-axis">
            <span className="gantt-label px-3 py-2 text-xs font-medium text-zinc-300">Việc và người làm</span>
            <div className="gantt-lane min-h-9 font-mono text-[11px] text-zinc-300">
              {grid}
              {ticks.map(({ day, label }) => label && (
                <span key={day} className="absolute top-2 whitespace-nowrap pl-1.5" style={{ left: position(day) }}>{label}</span>
              ))}
            </div>
          </div>
          {visibleCompleted.map((task) => (
            <div key={task.id} className={`gantt-row ${criticalOnly ? "is-dimmed" : ""}`}>
              <div className="gantt-label px-3 py-2 text-xs">
                <div><span className="mr-1.5 font-mono text-zinc-400">{task.id}</span>{task.name}</div>
                <div className="mt-0.5 text-zinc-400">{memberById.get(task.assignee_id)}</div>
                <div className="text-emerald-300">Xong · {formatDate(task.actual_finish_date)}</div>
              </div>
              <div className="gantt-lane" role="img" tabIndex={0} title={`Hoàn thành thực tế · ${formatDate(task.actual_finish_date)}`}
                aria-label={`${task.name} · Hoàn thành thực tế ${formatDate(task.actual_finish_date)}`}>
                {grid}
                <span aria-hidden="true" className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1px] bg-emerald-400"
                  style={{ left: position(task.actual_end_day_exclusive - 0.5) }} />
              </div>
            </div>
          ))}
          {visibleScheduled.map((task) => {
            const plannedTask = taskById.get(task.id);
            const category = plannedTask ? taskCategory(plannedTask) : task.kanban_stage;
            const member = memberById.get(task.assignee_id ?? "") ?? "Chưa phân công";
            // Solver intervals are [start_day, end_day). Show the last occupied calendar date.
            const dates = `${formatDate(dateAtOffset(start, task.start_day))} – ${formatDate(dateAtOffset(start, task.end_day - 1))}`;
            const duration = recovery && plannedTask?.status === "Doing"
              ? `Còn ${task.duration} ngày · Ước tính ban đầu: ${plannedTask.duration} ngày`
              : `Dự kiến ${task.duration} ngày`;
            const timing = `${dates} · ${duration}`;
            const isDimmed = criticalOnly && !critical.has(task.id);
            return (
              <div key={task.id} className={`gantt-row ${isDimmed ? "is-dimmed" : ""}`}>
                <div className="gantt-label px-3 py-2 text-xs">
                  <div className="font-semibold">{task.name}{critical.has(task.id) && <span className="gantt-critical-tag">Gấp</span>}</div>
                  <div className="mt-0.5 break-words text-zinc-400">{member}, {dates}</div>
                  <div className="text-zinc-300">{duration}</div>
                </div>
                <div className="gantt-lane" role="img" tabIndex={0}
                  aria-label={`${task.name} · ${member} · ${timing}${task.queue_wait_days ? ` · Chờ ${task.queue_wait_days} ngày` : ""}`}>
                  {grid}
                  {task.queue_wait_days > 0 && (
                    <span className="gantt-wait absolute top-1/2 h-4 -translate-y-1/2 rounded-sm"
                      title={`Chờ ${task.queue_wait_days} ngày kể từ khi sẵn sàng`}
                      style={{ left: position(task.earliest_ready_day), width: position(task.queue_wait_days) }} />
                  )}
                  <span className={`gantt-bar absolute top-1/2 h-6 min-w-px -translate-y-1/2 rounded-sm border ${critical.has(task.id) ? "is-critical" : ""}`}
                    data-note-tone={memberTone.get(task.assignee_id ?? "") ?? "none"}
                    title={`${category} · ${member} · ${timing}\n${task.dependencies.length ? `Tiên quyết ${task.dependencies.join(", ")}` : "Không có công việc tiên quyết"}`}
                    style={{ left: position(task.start_day), width: position(task.end_day - task.start_day) }}>
                    <span className="gantt-bar-label">{member}</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
