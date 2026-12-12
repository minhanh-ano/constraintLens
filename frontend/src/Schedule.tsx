import { useRef, useState } from "react";
import { ArrowUpDown, ChevronDown, Sparkles } from "lucide-react";

import { InkCalendar, InkCalendarAdd, InkGantt, InkImage, InkPeople, InkPrinter, InkSheet } from "./inkIcons";
import {
  formatAssignees,
  getDayOffInfo,
  isWeekendIso,
  matchesMemberFilter,
  resolveWorkingDays,
  taskAssigneeIds,
  weekdayShortVi,
} from "./assignees";
import { dateAtOffset, dayOffset, formatDate } from "./calendar";
import { buildIcsCalendar, buildScheduleCsv, downloadTextFile, exportGanttPng, exportGanttPrintReport, exportSlug } from "./exports";
import { MemberFace, memberTone as resolveMemberTone } from "./memberLook";
import { assessDeadline, type Plan } from "./plans";
import type { ProjectMember, WorkCalendarConfig } from "./types";
import { taskCategory } from "./ProjectEditor";
import { timelineAxis } from "./timeline";

type ScheduleViewMode = "daily" | "member-matrix" | "overview";

export function Schedule({
  plan,
  members,
  deadline,
  workCalendar,
  projectName = "Dự án",
  memberFilter = "",
  criticalOnly = false,
  onExportNotice,
  onOpenWeeklyReport,
}: {
  plan: Plan;
  members: ProjectMember[];
  deadline: string | null;
  workCalendar?: WorkCalendarConfig;
  projectName?: string;
  memberFilter?: string;
  criticalOnly?: boolean;
  onExportNotice?: (message: string) => void;
  onOpenWeeklyReport?: () => void;
}) {
  const { calendar, recovery, scheduledTasks } = plan;
  const start = calendar.project_start_date;
  const finish = calendar.project_finish_day_exclusive;
  const replanningDay = recovery?.replanning_start_day ?? null;
  // Both reference lines show boundaries. The deadline line is after the inclusive deadline date.
  const deadlineBoundary = deadline === null || deadline < start ? null : dayOffset(start, deadline) + 1;
  const endDay = Math.max(1, finish ?? 0, deadlineBoundary ?? 0, (replanningDay ?? 0) + 1);
  const [viewMode, setViewMode] = useState<ScheduleViewMode>(() => (endDay <= 60 ? "daily" : "overview"));
  const [sortByStart, setSortByStart] = useState(true);

  const { ticks, width, position } = timelineAxis(start, endDay);
  const taskById = new Map(plan.tasks.map((task) => [task.id, task]));

  // Hợp nhất thông tin thành viên (ưu tiên thông tin mới nhất từ `members` để có đầy đủ PTO/skills).
  const mergedMembersMap = new Map<string, ProjectMember>();
  for (const m of plan.members) mergedMembersMap.set(m.id, m);
  for (const m of members) mergedMembersMap.set(m.id, m);
  const allMembers = [...mergedMembersMap.values()];
  const memberById = new Map(allMembers.map((member) => [member.id, member.name]));
  const memberTone = new Map(allMembers.map((member) => [member.id, resolveMemberTone(member, allMembers)]));

  const daysLate = assessDeadline(plan, deadline)?.daysLate;
  const completionLabel = recovery?.remaining_horizon_days === 0 ? "Hoàn thành thực tế" : "Ngày làm việc cuối";
  // Việc "gấp" (đường găng): trễ một ngày là cả dự án trễ. Đi ngược từ việc kết thúc cuối cùng,
  // nối qua việc tiên quyết hoặc việc trước đó của bất kỳ người cùng làm nào khi chúng sát nhau.
  const critical = new Set<string>();
  if (finish !== null) {
    const queue = scheduledTasks.filter((task) => task.end_day === finish);
    while (queue.length) {
      const current = queue.pop()!;
      if (critical.has(current.id)) continue;
      critical.add(current.id);
      const curAssignees = taskAssigneeIds(current);
      for (const other of scheduledTasks) {
        if (other.end_day !== current.start_day || critical.has(other.id)) continue;
        const sharedMember = taskAssigneeIds(other).some((id) => curAssignees.includes(id));
        if (current.dependencies.includes(other.id) || sharedMember) queue.push(other);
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

  const filteredCompleted = (recovery?.completed_tasks ?? []).filter((task) => matchesMemberFilter(task, memberFilter));
  const filteredScheduled = scheduledTasks.filter((task) => matchesMemberFilter(task, memberFilter));
  const visibleCompleted = sortByStart
    ? [...filteredCompleted].sort((a, b) => (a.actual_end_day_exclusive - b.actual_end_day_exclusive) || a.id.localeCompare(b.id))
    : filteredCompleted;
  const visibleScheduled = sortByStart
    ? [...filteredScheduled].sort((a, b) => (a.start_day - b.start_day) || (a.end_day - b.end_day) || a.id.localeCompare(b.id))
    : filteredScheduled;
  const filterMemberName = memberFilter && memberFilter !== "unassigned" ? memberById.get(memberFilter) : "";

  // Ưu tiên cấu hình lịch làm việc tại thời điểm giải lịch (plan.workCalendar) để việc bật/tắt
  // "Nghỉ T7/CN" sau đó không vẽ đè nền "Nghỉ" lên lịch cũ chưa bấm tính lại.
  // Với bản lưu cũ chưa có plan.workCalendar, kiểm tra xem lịch đã giải có ngày làm rơi vào T7/CN không.
  const hasScheduledWeekendWork = scheduledTasks.some((task) => {
    const days = task.working_days && task.working_days.length > 0
      ? task.working_days
      : Array.from({ length: Math.max(0, task.end_day - task.start_day) }, (_, i) => task.start_day + i);
    return days.some((d) => isWeekendIso(dateAtOffset(start, d)));
  });
  const activeWorkCalendar: WorkCalendarConfig | undefined = plan.workCalendar
    ? plan.workCalendar
    : workCalendar && workCalendar.exclude_weekends && hasScheduledWeekendWork
      ? { ...workCalendar, exclude_weekends: false }
      : workCalendar;

  // Tập ngày làm việc thực tế của từng task (đã loại T7/CN, ngày lễ, ngày bận cá nhân)
  // và số ngày thực sự phải chờ người làm rảnh (không tính nhầm ngày nghỉ/cuối tuần/bận riêng).
  const workingDaysByTask = new Map<string, Set<number>>();
  const activeProjectDays = new Set<number>();
  const busyWaitDaysByTask = new Map<string, number>();
  const firstBusyWaitByTask = new Map<string, number>();
  let totalBusyWait = 0;
  for (const task of scheduledTasks) {
    const workSet = resolveWorkingDays(task, start, mergedMembersMap, activeWorkCalendar);
    workingDaysByTask.set(task.id, workSet);
    for (const day of workSet) {
      if (finish === null || day < finish) activeProjectDays.add(day);
    }
    const assignedMembers = taskAssigneeIds(task)
      .map((id) => mergedMembersMap.get(id))
      .filter((m): m is ProjectMember => Boolean(m));
    let busyWait = 0;
    let firstBusy: number | null = null;
    for (let day = task.earliest_ready_day; day < task.start_day; day += 1) {
      const iso = dateAtOffset(start, day);
      if (getDayOffInfo(iso, assignedMembers, activeWorkCalendar) === null) {
        busyWait += 1;
        if (firstBusy === null) firstBusy = day;
      }
    }
    busyWaitDaysByTask.set(task.id, busyWait);
    if (firstBusy !== null) firstBusyWaitByTask.set(task.id, firstBusy);
    totalBusyWait += busyWait;
  }

  // Tóm tắt dễ hiểu bằng tiếng Việt đời thường cho người mới đọc lịch.
  const projectOffDays = finish !== null ? Math.max(0, finish - activeProjectDays.size) : 0;
  const criticalTasksOrdered = scheduledTasks
    .filter((task) => critical.has(task.id))
    .sort((a, b) => (a.start_day - b.start_day) || (a.end_day - b.end_day) || a.id.localeCompare(b.id));
  const criticalChainText = criticalTasksOrdered.length > 5
    ? `${criticalTasksOrdered.slice(0, 4).map((t) => `${t.id} (${t.name})`).join(" → ")} → … (+${criticalTasksOrdered.length - 4} việc)`
    : criticalTasksOrdered.map((t) => `${t.id} (${t.name})`).join(" → ");
  const waitingTasksOrdered = scheduledTasks
    .filter((task) => (busyWaitDaysByTask.get(task.id) ?? 0) > 0)
    .sort((a, b) => ((busyWaitDaysByTask.get(b.id) ?? 0) - (busyWaitDaysByTask.get(a.id) ?? 0)) || (a.start_day - b.start_day));
  const waitSummaryItems = waitingTasksOrdered.slice(0, 3).map((task) => {
    const who = formatAssignees(taskAssigneeIds(task), memberById);
    const days = busyWaitDaysByTask.get(task.id) ?? 0;
    return `${task.id} (chờ ${who} ${days} ngày)`;
  });
  const waitSummaryText = waitingTasksOrdered.length > 3
    ? `${waitSummaryItems.join(", ")} và ${waitingTasksOrdered.length - 3} việc khác`
    : waitSummaryItems.join(", ");

  // Chú thích ngày nghỉ phải khớp cài đặt: dự án làm cả T7/CN thì không được gọi cuối tuần là ngày nghỉ.
  const weekendsOff = Boolean(activeWorkCalendar?.exclude_weekends);
  const offDayLegend = weekendsOff ? "Nghỉ cuối tuần / Lễ / Bận riêng" : "Nghỉ lễ / Bận riêng";
  const offDayExamples = weekendsOff ? "T7/CN, lễ, hoặc ngày bận riêng" : "lễ hoặc ngày bận riêng";
  const workingWeekendNote = weekendsOff ? "" : " Dự án này làm cả T7/CN nên cột cuối tuần chỉ tô nhạt để dễ nhìn, vẫn được xếp việc.";

  // Danh sách từng ngày trong khung lịch (dùng cho chế độ "Chi tiết từng ngày" và "Lịch từng ngày theo thành viên").
  const dayColumns = Array.from({ length: endDay }, (_, day) => {
    const iso = dateAtOffset(start, day);
    const weekday = weekdayShortVi(iso);
    const shortDate = formatDate(iso).slice(0, 5);
    const weekend = isWeekendIso(iso);
    const holiday = Boolean(activeWorkCalendar?.holidays?.includes(iso));
    const globalOff = holiday
      ? { kind: "holiday" as const, shortLabel: "Lễ", detail: "Ngày nghỉ lễ chung của nhóm" }
      : activeWorkCalendar?.exclude_weekends && weekend
        ? { kind: "weekend" as const, shortLabel: "Nghỉ", detail: "Nghỉ cuối tuần (Thứ 7 / Chủ nhật)" }
        : null;
    return {
      day,
      iso,
      weekday,
      shortDate,
      weekend,
      holiday,
      globalOff,
      isDeadlineDay: deadline !== null && iso === deadline,
      isReplanDay: replanningDay !== null && day === replanningDay,
    };
  });

  // Danh sách thành viên hiển thị trong bảng "Lịch từng ngày theo thành viên".
  const matrixMembers = memberFilter && memberFilter !== "unassigned"
    ? allMembers.filter((m) => m.id === memberFilter)
    : allMembers;

  const exportMenu = useRef<HTMLDetailsElement>(null);
  function runExport(action: () => void) {
    if (exportMenu.current) exportMenu.current.open = false;
    action();
  }

  function handleExportIcs() {
    const ics = buildIcsCalendar(plan, allMembers, projectName, memberFilter || undefined);
    const name = `${exportSlug(projectName, filterMemberName || "lich")}.ics`;
    downloadTextFile(ics, name, "text/calendar;charset=utf-8");
    onExportNotice?.(`Đã xuất lịch ${name} (nhập được vào Google Calendar / Outlook).`);
  }

  function handleExportCsv() {
    const csv = buildScheduleCsv(plan, allMembers, critical, memberFilter || undefined);
    const name = `${exportSlug(projectName, filterMemberName || "lich")}.csv`;
    downloadTextFile(csv, name, "text/csv;charset=utf-8");
    onExportNotice?.(`Đã xuất bảng lịch ${name}.`);
  }

  function handleExportPng() {
    if (exportGanttPng(plan, allMembers, projectName, deadline, critical, memberFilter || undefined)) {
      onExportNotice?.("Đã tải ảnh biểu đồ Gantt (.png).");
    }
  }

  function handlePrintPdf() {
    if (!exportGanttPrintReport(plan, allMembers, projectName, deadline, critical, memberFilter || undefined)) {
      onExportNotice?.("Trình duyệt đang chặn cửa sổ in. Hãy cho phép popup rồi thử lại.");
    }
  }

  const dailyCellWidth = 46;
  const dailyLabelWidth = 224;
  const dailyMinWidth = dailyLabelWidth + endDay * dailyCellWidth;
  // Dùng minmax(46px, 1fr) để dự án ngắn ngày (VD 7–15 ngày) tự dàn đều kín khung màn hình, không bị cụt bên phải;
  // dự án dài ngày vẫn giữ tối thiểu 46px/cột và cuộn ngang mượt.
  const dailyGridColumns = `repeat(${endDay}, minmax(${dailyCellWidth}px, 1fr))`;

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

      <div className="schedule-toolbar">
        <div className="schedule-view-switch" role="tablist" aria-label="Chế độ xem lịch">
          <button type="button" role="tab" aria-selected={viewMode === "daily"}
            className={`button ${viewMode === "daily" ? "primary" : ""}`}
            onClick={() => setViewMode("daily")}>
            <InkCalendar size={17} /> Chi tiết từng ngày
          </button>
          <button type="button" role="tab" aria-selected={viewMode === "member-matrix"}
            className={`button ${viewMode === "member-matrix" ? "primary" : ""}`}
            onClick={() => setViewMode("member-matrix")}>
            <InkPeople size={17} /> Lịch từng ngày theo thành viên
          </button>
          <button type="button" role="tab" aria-selected={viewMode === "overview"}
            className={`button ${viewMode === "overview" ? "primary" : ""}`}
            onClick={() => setViewMode("overview")}>
            <InkGantt size={17} /> Tổng quan
          </button>
        </div>

        <div className="schedule-toolbar-right">
          {viewMode !== "member-matrix" && visibleScheduled.length > 1 && (
            <button
              type="button"
              className="button quiet"
              aria-pressed={sortByStart}
              onClick={() => setSortByStart((current) => !current)}
              title={sortByStart
                ? "Đang xếp việc làm trước lên trên theo dòng thời gian. Bấm để quay về thứ tự bảng công việc."
                : "Đang hiện theo thứ tự bảng công việc. Bấm để xếp theo ngày bắt đầu từ trái qua phải."}
            >
              <ArrowUpDown size={14} aria-hidden="true" />
              {sortByStart ? "Theo ngày bắt đầu" : "Theo thứ tự gốc"}
            </button>
          )}

          {/* Bốn cách xuất gom vào một menu để màn lịch bớt nút. Chọn xong thì menu tự đóng. */}
          <details ref={exportMenu} className="schedule-export-menu">
            <summary className="button" aria-label="Xuất lịch và báo cáo">
              <InkSheet size={17} /> Xuất <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <div className="schedule-export-panel" role="group" aria-label="Xuất lịch và báo cáo">
              <button type="button" className="button quiet" onClick={() => runExport(handleExportIcs)} disabled={visibleScheduled.length === 0}>
                <InkCalendarAdd size={17} /> Lịch cho Google/Apple Calendar (.ics){filterMemberName ? ` · ${filterMemberName}` : ""}
              </button>
              <button type="button" className="button quiet" onClick={() => runExport(handleExportCsv)} disabled={visibleScheduled.length === 0 && visibleCompleted.length === 0}>
                <InkSheet size={17} /> Bảng tính Excel (.csv)
              </button>
              <button type="button" className="button quiet" onClick={() => runExport(handleExportPng)} disabled={visibleScheduled.length === 0}>
                <InkImage size={17} /> Ảnh Gantt (.png)
              </button>
              <button type="button" className="button quiet" onClick={() => runExport(handlePrintPdf)} disabled={visibleScheduled.length === 0}>
                <InkPrinter size={17} /> In / Lưu PDF
              </button>
              {onOpenWeeklyReport && (
                <button type="button" className="button quiet" onClick={() => runExport(onOpenWeeklyReport)}>
                  <Sparkles size={15} aria-hidden="true" /> Tạo báo cáo gửi nhóm (AI)
                </button>
              )}
            </div>
          </details>
        </div>
      </div>

      {recovery?.remaining_horizon_days === 0 ? (
        <p className="notice success">Không còn công việc cần lập lịch.</p>
      ) : (
        <div className="schedule-plain-summary" aria-label="Hiểu nhanh lịch này">
          <div className="schedule-plain-summary-title">Hiểu nhanh lịch này</div>
          <ul className="schedule-plain-summary-list">
            <li>
              <strong>Tổng thời gian:</strong> Dự án chạy từ <strong>{formatDate(start)}</strong>
              {calendar.final_work_date ? <> đến <strong>{formatDate(calendar.final_work_date)}</strong></> : null}
              {finish !== null && finish > 0 ? (
                projectOffDays > 0
                  ? <> — tổng <strong>{finish} ngày trên lịch</strong> (gồm {activeProjectDays.size} ngày nhóm thực sự làm việc và {projectOffDays} ngày nghỉ/bận máy tự bỏ qua).</>
                  : <> — tổng <strong>{finish} ngày làm việc liên tục</strong> (không vướng ngày nghỉ).</>
              ) : "."}
              {recovery && (
                <>
                  {recovery.replanning_start_date ? ` Đang lập lại lịch từ ${formatDate(recovery.replanning_start_date)}` : " Đang lập lại lịch"}
                  {` (${recovery.remaining_horizon_days} ngày còn lại).`}
                </>
              )}
            </li>
            {criticalTasksOrdered.length > 0 && (
              <li>
                <strong>Không thể trễ ({criticalTasksOrdered.length} việc viền đỏ):</strong> {criticalChainText}. Chỉ cần 1 việc trong chuỗi này chậm 1 ngày, ngày xong cả dự án sẽ bị lùi theo.
              </li>
            )}
            <li>
              {totalBusyWait > 0 ? (
                <>
                  <strong>Chờ người làm rảnh ({totalBusyWait} ngày làm việc):</strong> {waitSummaryText} — đã xong việc trước đó nhưng phải đợi người phụ trách rảnh tay mới bắt đầu được.
                </>
              ) : (
                <>
                  <strong>Nhịp làm việc mượt:</strong> Không có việc nào phải ngồi chờ người phụ trách rảnh.
                </>
              )}
            </li>
          </ul>
        </div>
      )}

      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--ink)]" aria-label="Chú giải biểu đồ">
        <li className="flex items-center gap-1.5"><span className="gantt-bar h-2.5 w-4 rounded-sm border" data-note-tone="1" aria-hidden="true" /> Mỗi màu là một bạn</li>
        {critical.size > 0 && (
          <li className="flex items-center gap-1.5" title="Nằm trên chuỗi quyết định ngày hoàn thành: trễ 1 ngày là cả dự án trễ">
            <span className="gantt-bar is-critical h-2.5 w-4 rounded-sm border" data-note-tone="0" aria-hidden="true" /> Không thể trễ
          </li>
        )}
        {totalBusyWait > 0 && (
          <li className="flex items-center gap-1.5" title="Việc đã đủ điều kiện chạy nhưng người làm đang bận việc khác">
            <span className="gantt-wait h-2.5 w-4 rounded-sm" aria-hidden="true" /> Chờ người làm rảnh
          </li>
        )}
        {viewMode !== "overview" && (
          <li className="flex items-center gap-1.5"><span className="gantt-day-skip-swatch" aria-hidden="true" /> {offDayLegend}</li>
        )}
        {!!recovery?.completed_tasks.length && <li className="flex items-center gap-1.5"><span className="mx-1 size-2 rotate-45 bg-emerald-400" aria-hidden="true" /> Hoàn thành thực tế</li>}
        {deadlineBoundary !== null && deadline !== null && <li className="flex items-center gap-1.5"><span className="mx-1 h-3 border-l border-dashed border-amber-400" aria-hidden="true" /> Hết hạn ngày {formatDate(deadline)}</li>}
        {recovery?.replanning_start_date && <li className="flex items-center gap-1.5"><span className="mx-1 h-3 border-l-2 border-sky-400" aria-hidden="true" />
          Lập lại lịch từ {formatDate(recovery.replanning_start_date)} · Tiến độ đến hết {formatDate(recovery.progress_as_of_date)}
        </li>}
      </ul>

      {/* ===================================================================== */}
      {/* CHẾ ĐỘ 1: GANTT CHI TIẾT TỪNG NGÀY                                     */}
      {/* ===================================================================== */}
      {viewMode === "daily" && (
        <>
          <p className="helper">
            Hiển thị từng ngày cụ thể. Ô tô màu là ngày thực sự làm việc; ô nét đứt là ngày nghỉ ({offDayExamples}) máy tự bỏ qua.{workingWeekendNote} Cuộn ngang để xem toàn bộ lịch.
          </p>
          <div className="panel overflow-x-auto" role="region" aria-label="Biểu đồ Gantt" tabIndex={0}>
            <div className="daily-gantt" style={{ minWidth: dailyMinWidth }}>
              <div className="daily-gantt-row daily-gantt-head">
                <div className="daily-gantt-label">
                  Việc và người làm
                </div>
                <div className="daily-gantt-cells" style={{ gridTemplateColumns: dailyGridColumns }}>
                  {dayColumns.map((col) => (
                    <div key={col.day}
                      className={`daily-gantt-dayhead ${col.globalOff ? "is-offday" : col.weekend ? "is-weekend-soft" : ""} ${col.isDeadlineDay ? "is-deadline" : ""} ${col.isReplanDay ? "is-replan" : ""}`}
                      title={`${col.weekday}, ${formatDate(col.iso)}${col.globalOff ? ` · ${col.globalOff.detail}` : ""}${col.isDeadlineDay ? " · Hạn chót" : ""}`}>
                      <span className="daily-weekday">{col.weekday}</span>
                      <span className="daily-date">{col.shortDate}</span>
                      {col.globalOff && <span className="daily-off-tag">{col.globalOff.shortLabel}</span>}
                    </div>
                  ))}
                </div>
              </div>

              {visibleCompleted.map((task) => {
                const assignedIds = taskAssigneeIds(task);
                const memberText = formatAssignees(assignedIds, memberById);
                return (
                  <div key={`done-${task.id}`} className={`daily-gantt-row ${criticalOnly ? "is-dimmed" : ""}`}>
                    <div className="daily-gantt-label">
                      <div className="text-xs font-semibold"><span className="mr-1.5 font-mono text-zinc-400">{task.id}</span>{task.name}</div>
                      <div className="mt-0.5 text-xs text-zinc-400">{memberText}</div>
                      <div className="text-xs text-emerald-300">Xong · {formatDate(task.actual_finish_date)}</div>
                    </div>
                    <div className="daily-gantt-cells" style={{ gridTemplateColumns: dailyGridColumns }}>
                      {dayColumns.map((col) => {
                        const isFinish = col.day === task.actual_end_day_exclusive - 1;
                        return (
                          <div key={col.day}
                            className={`daily-gantt-cell ${col.globalOff ? "is-offday" : col.weekend ? "is-weekend-soft" : ""} ${col.isDeadlineDay ? "is-deadline" : ""}`}>
                            {isFinish && (
                              <span className="size-2.5 rotate-45 rounded-[1px] bg-emerald-500"
                                title={`Hoàn thành thực tế · ${formatDate(task.actual_finish_date)}`} />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {visibleScheduled.map((task) => {
                const plannedTask = taskById.get(task.id);
                const assignedIds = taskAssigneeIds(task);
                const assignedMembers = assignedIds
                  .map((id) => mergedMembersMap.get(id))
                  .filter((m): m is ProjectMember => Boolean(m));
                const memberText = formatAssignees(assignedIds, memberById);
                const dates = `${formatDate(dateAtOffset(start, task.start_day))} – ${formatDate(dateAtOffset(start, task.end_day - 1))}`;
                const calendarSpan = Math.max(0, task.end_day - task.start_day);
                const offDaysInTask = Math.max(0, calendarSpan - task.duration);
                const duration = recovery && plannedTask?.status === "Doing"
                  ? `Còn ${task.duration} ngày làm`
                  : `${task.duration} ngày làm`;
                const isDimmed = criticalOnly && !critical.has(task.id);
                const isCritical = critical.has(task.id);
                const workSet = workingDaysByTask.get(task.id) ?? new Set<number>();
                const busyWaitDays = busyWaitDaysByTask.get(task.id) ?? 0;
                const firstBusyWait = firstBusyWaitByTask.get(task.id) ?? null;
                const tone = memberTone.get(assignedIds[0] ?? "") ?? "none";
                let workDayCounter = 0;

                return (
                  <div key={task.id} className={`daily-gantt-row ${isDimmed ? "is-dimmed" : ""}`}>
                    <div className="daily-gantt-label">
                      <div className="flex flex-wrap items-center gap-1 text-xs font-semibold">
                        <span className="font-mono text-[11px] text-zinc-400">{task.id}</span>
                        <span>{task.name}</span>
                        {isCritical && (
                          <span className="gantt-critical-tag" title="Nằm trên chuỗi quyết định ngày hoàn thành: trễ 1 ngày là cả dự án trễ">
                            Không thể trễ
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-zinc-400">
                        {assignedIds.length > 1 && <span className="daily-collab-pill" title={`Cùng làm: ${memberText}`}>{assignedIds.length} người</span>}
                        <span className="break-words">{memberText}</span>
                      </div>
                      <div className="text-[11px] text-zinc-400">{dates} · {duration}</div>
                      {offDaysInTask > 0 && (
                        <div className="daily-span-note">
                          Trải {calendarSpan} ngày (vướng {offDaysInTask} ngày nghỉ)
                        </div>
                      )}
                    </div>

                    <div className="daily-gantt-cells" style={{ gridTemplateColumns: dailyGridColumns }}>
                      {dayColumns.map((col) => {
                        const inSpan = col.day >= task.start_day && col.day < task.end_day;
                        const isWorking = inSpan && workSet.has(col.day);
                        const offInfo = getDayOffInfo(col.iso, assignedMembers, activeWorkCalendar);
                        const isWaiting = col.day >= task.earliest_ready_day && col.day < task.start_day && offInfo === null;
                        const isFirstWait = isWaiting && col.day === firstBusyWait;
                        const prevWorking = isWorking && workSet.has(col.day - 1);
                        const nextWorking = isWorking && workSet.has(col.day + 1);
                        if (isWorking) workDayCounter += 1;
                        const workIndex = workDayCounter;

                        return (
                          <div key={col.day}
                            className={`daily-gantt-cell ${!isWorking && (col.globalOff || offInfo) ? "is-offday" : col.weekend ? "is-weekend-soft" : ""} ${col.isDeadlineDay ? "is-deadline" : ""} ${col.isReplanDay ? "is-replan" : ""}`}
                            title={isWorking
                              ? `${task.id} ${task.name} · ${memberText}\n${col.weekday}, ${formatDate(col.iso)} (Ngày làm việc ${workIndex}/${task.duration})`
                              : inSpan && offInfo
                                ? `${task.id} ${task.name} · ${col.weekday}, ${formatDate(col.iso)}\n${offInfo.detail}`
                                : isWaiting
                                  ? `${task.id} đã đủ điều kiện từ ${formatDate(dateAtOffset(start, firstBusyWait ?? task.earliest_ready_day))}, đang chờ ${memberText} rảnh (${busyWaitDays} ngày làm việc)`
                                  : `${col.weekday}, ${formatDate(col.iso)}${offInfo ? ` · ${offInfo.detail}` : ""}`}>
                            {isWaiting && <span className="daily-wait-bar">{isFirstWait ? "Chờ" : ""}</span>}
                            {isWorking && (
                              <span
                                className={`daily-work-seg ${isCritical ? "is-critical" : ""} ${!prevWorking ? "is-start" : ""} ${!nextWorking ? "is-end" : ""}`}
                                data-note-tone={tone}>
                                {!prevWorking ? (assignedIds.length > 1 ? `${assignedIds.length}N` : (memberById.get(assignedIds[0] ?? "")?.slice(0, 4) ?? task.id)) : `N${workIndex}`}
                              </span>
                            )}
                            {inSpan && !isWorking && (
                              <span className="daily-skip-seg">
                                {offInfo?.shortLabel ?? "Nghỉ"}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* CHẾ ĐỘ 2: LỊCH TỪNG NGÀY THEO THÀNH VIÊN (MA TRẬN THÀNH VIÊN × NGÀY)   */}
      {/* ===================================================================== */}
      {viewMode === "member-matrix" && (
        <>
          <p className="helper">
            Mỗi hàng là một thành viên, mỗi cột là một ngày cụ thể — nhìn vào là biết ngay từng bạn cần làm việc gì trong ngày hôm đó. Công việc gán nhiều người sẽ hiện đồng thời ở hàng của tất cả các bạn cùng làm.
          </p>
          <div className="panel overflow-x-auto" role="region" aria-label="Lịch từng ngày theo thành viên" tabIndex={0}>
            <table className="member-matrix-table">
              <thead>
                <tr>
                  <th scope="col" className="member-matrix-sticky-col">Thành viên</th>
                  {dayColumns.map((col) => (
                    <th key={col.day} scope="col"
                      className={`member-matrix-dayhead ${col.globalOff ? "is-offday" : col.weekend ? "is-weekend-soft" : ""} ${col.isDeadlineDay ? "is-deadline" : ""}`}
                      title={`${col.weekday}, ${formatDate(col.iso)}${col.globalOff ? ` · ${col.globalOff.detail}` : ""}${col.isDeadlineDay ? " · Hạn chót" : ""}`}>
                      <span className="daily-weekday">{col.weekday}</span>
                      <span className="daily-date">{col.shortDate}</span>
                      {col.globalOff && <span className="daily-off-tag">{col.globalOff.shortLabel}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixMembers.map((member) => {
                  const memberTasks = visibleScheduled.filter((task) => taskAssigneeIds(task).includes(member.id));
                  const totalDays = memberTasks.reduce((sum, task) => sum + task.duration, 0);
                  const tone = memberTone.get(member.id) ?? "0";

                  // Map nhanh day -> danh sách task thành viên làm trong ngày đó
                  const dayTasks = new Map<number, typeof visibleScheduled>();
                  for (const task of memberTasks) {
                    const workSet = workingDaysByTask.get(task.id) ?? new Set<number>();
                    for (const d of workSet) {
                      const list = dayTasks.get(d) ?? [];
                      list.push(task);
                      dayTasks.set(d, list);
                    }
                  }

                  return (
                    <tr key={member.id}>
                      <th scope="row" className="member-matrix-sticky-col">
                        <div className="flex items-center gap-2">
                          <MemberFace member={member} members={allMembers} className="member-matrix-avatar" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold">{member.name}</div>
                            <div className="text-[11px] font-normal text-zinc-400">
                              {totalDays} ngày · {memberTasks.length} việc
                            </div>
                          </div>
                        </div>
                      </th>
                      {dayColumns.map((col) => {
                        const activeTasks = dayTasks.get(col.day) ?? [];
                        const offInfo = getDayOffInfo(col.iso, [member], activeWorkCalendar);

                        return (
                          <td key={col.day}
                            className={`member-matrix-cell ${activeTasks.length === 0 && offInfo ? "is-offday" : col.weekend ? "is-weekend-soft" : ""} ${col.isDeadlineDay ? "is-deadline" : ""}`}>
                            {activeTasks.length > 0 ? (
                              <div className="space-y-1">
                                {activeTasks.map((task) => {
                                  const assignedIds = taskAssigneeIds(task);
                                  const collaborators = assignedIds
                                    .filter((id) => id !== member.id)
                                    .map((id) => memberById.get(id) ?? id);
                                  const isCritical = critical.has(task.id);
                                  const isDimmed = criticalOnly && !isCritical;
                                  return (
                                    <div key={task.id}
                                      className={`matrix-task-pill ${isCritical ? "is-critical" : ""} ${isDimmed ? "is-dimmed" : ""}`}
                                      data-note-tone={tone}
                                      title={`${task.id}: ${task.name}\n${col.weekday}, ${formatDate(col.iso)} · Dự kiến ${task.duration} ngày${collaborators.length > 0 ? `\nCùng làm với: ${collaborators.join(", ")}` : ""}`}>
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="font-mono text-[10px] font-bold">{task.id}</span>
                                        {collaborators.length > 0 && (
                                          <span className="matrix-collab-badge" title={`Cùng làm với ${collaborators.join(", ")}`}>
                                            +{collaborators.length}
                                          </span>
                                        )}
                                      </div>
                                      <div className="matrix-task-name">{task.name}</div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : offInfo ? (
                              <span className={`matrix-off-pill is-${offInfo.kind}`} title={`${col.weekday}, ${formatDate(col.iso)} · ${offInfo.detail}`}>
                                {offInfo.shortLabel}
                              </span>
                            ) : (
                              <span className="matrix-free-dash" aria-label="Trống">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* CHẾ ĐỘ 3: BIỂU ĐỒ GANTT TỔNG QUAN (GỌN TRÊN 1 MÀN HÌNH)                */}
      {/* ===================================================================== */}
      {viewMode === "overview" && (
        <>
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
              {visibleCompleted.map((task) => {
                const memberText = formatAssignees(taskAssigneeIds(task), memberById);
                return (
                  <div key={task.id} className={`gantt-row ${criticalOnly ? "is-dimmed" : ""}`}>
                    <div className="gantt-label px-3 py-2 text-xs">
                      <div><span className="mr-1.5 font-mono text-zinc-400">{task.id}</span>{task.name}</div>
                      <div className="mt-0.5 text-zinc-400">{memberText}</div>
                      <div className="text-emerald-300">Xong · {formatDate(task.actual_finish_date)}</div>
                    </div>
                    <div className="gantt-lane" role="img" tabIndex={0} title={`Hoàn thành thực tế · ${formatDate(task.actual_finish_date)}`}
                      aria-label={`${task.name} · Hoàn thành thực tế ${formatDate(task.actual_finish_date)}`}>
                      {grid}
                      <span aria-hidden="true" className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1px] bg-emerald-400"
                        style={{ left: position(task.actual_end_day_exclusive - 0.5) }} />
                    </div>
                  </div>
                );
              })}
              {visibleScheduled.map((task) => {
                const plannedTask = taskById.get(task.id);
                const category = plannedTask ? taskCategory(plannedTask) : task.kanban_stage;
                const assignedIds = taskAssigneeIds(task);
                const member = formatAssignees(assignedIds, memberById);
                // Solver intervals are [start_day, end_day). Show the last occupied calendar date.
                const dates = `${formatDate(dateAtOffset(start, task.start_day))} – ${formatDate(dateAtOffset(start, task.end_day - 1))}`;
                const calendarSpan = Math.max(0, task.end_day - task.start_day);
                const offDaysInTask = Math.max(0, calendarSpan - task.duration);
                const duration = recovery && plannedTask?.status === "Doing"
                  ? `Còn ${task.duration} ngày làm · Ban đầu ${plannedTask.duration} ngày`
                  : `${task.duration} ngày làm`;
                const timing = offDaysInTask > 0
                  ? `${dates} · ${duration} (trải ${calendarSpan} ngày, vướng ${offDaysInTask} ngày nghỉ)`
                  : `${dates} · ${duration}`;
                const isDimmed = criticalOnly && !critical.has(task.id);
                const busyWaitDays = busyWaitDaysByTask.get(task.id) ?? 0;
                const firstBusyWait = firstBusyWaitByTask.get(task.id) ?? task.earliest_ready_day;
                return (
                  <div key={task.id} className={`gantt-row ${isDimmed ? "is-dimmed" : ""}`}>
                    <div className="gantt-label px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1 font-semibold">
                        <span className="font-mono text-[11px] text-zinc-400">{task.id}</span>
                        <span>{task.name}</span>
                        {critical.has(task.id) && (
                          <span className="gantt-critical-tag" title="Nằm trên chuỗi quyết định ngày hoàn thành: trễ 1 ngày là cả dự án trễ">
                            Không thể trễ
                          </span>
                        )}
                        {assignedIds.length > 1 && <span className="daily-collab-pill">{assignedIds.length} người</span>}
                      </div>
                      <div className="mt-0.5 break-words text-zinc-400">{member}, {dates}</div>
                      <div className="text-zinc-300">{duration}</div>
                      {offDaysInTask > 0 && (
                        <div className="daily-span-note">
                          Trải {calendarSpan} ngày (vướng {offDaysInTask} ngày nghỉ)
                        </div>
                      )}
                    </div>
                    <div className="gantt-lane" role="img" tabIndex={0}
                      aria-label={`${task.name} · ${member} · ${timing}${busyWaitDays ? ` · Chờ ${member} rảnh ${busyWaitDays} ngày` : ""}`}>
                      {grid}
                      {busyWaitDays > 0 && (
                        <span className="gantt-wait absolute top-1/2 h-4 -translate-y-1/2 rounded-sm"
                          title={`${task.id} đã đủ điều kiện từ ${formatDate(dateAtOffset(start, firstBusyWait))}, chờ ${member} rảnh (${busyWaitDays} ngày làm việc)`}
                          style={{ left: position(firstBusyWait), width: position(task.start_day - firstBusyWait) }}>
                          <span className="gantt-wait-label">Chờ {busyWaitDays}n</span>
                        </span>
                      )}
                      <span className={`gantt-bar absolute top-1/2 h-6 min-w-px -translate-y-1/2 rounded-sm border ${critical.has(task.id) ? "is-critical" : ""}`}
                        data-note-tone={memberTone.get(assignedIds[0] ?? "") ?? "none"}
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
        </>
      )}
    </div>
  );
}
