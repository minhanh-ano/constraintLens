import { dateAtOffset, dayOffset, formatDate } from "./calendar.ts";
import { assessDeadline, type Plan } from "./plans.ts";
import type { ProjectMember, ScheduledTask } from "./types";

// Tiện ích xuất lịch và báo cáo: iCal (.ics), CSV (Excel), ảnh Gantt (.png) và báo cáo in PDF.

const NOTE_FILLS = ["#ffe27a", "#a8dcff", "#ffc2d1", "#bfeaa9", "#dccfff", "#ffd3a6"];

function slugify(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "du-an";
}

function icsDate(iso: string) {
  return iso.replace(/-/g, "");
}

function icsEscape(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
}

function csvEscape(value: string | number) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function htmlEscape(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function filterScheduled(tasks: ScheduledTask[], memberFilter?: string) {
  if (!memberFilter) return tasks;
  if (memberFilter === "unassigned") return tasks.filter((task) => !task.assignee_id);
  return tasks.filter((task) => task.assignee_id === memberFilter);
}

export function exportSlug(projectName: string, suffix = "", now = new Date()) {
  const base = slugify(projectName);
  const extra = suffix ? `-${slugify(suffix)}` : "";
  return `${base}${extra}-${now.toISOString().slice(0, 10)}`;
}

/** Tạo nội dung file iCalendar (.ics) theo chuẩn RFC 5545 để nhập Google Calendar / Outlook. */
export function buildIcsCalendar(
  plan: Plan,
  members: ProjectMember[],
  projectName: string,
  memberFilter?: string,
  now = new Date(),
): string {
  const start = plan.calendar.project_start_date;
  const memberById = new Map([...plan.members, ...members].map((member) => [member.id, member.name]));
  const tasks = filterScheduled(plan.scheduledTasks, memberFilter);
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const filterName = memberFilter && memberFilter !== "unassigned" ? memberById.get(memberFilter) : "";
  const calName = filterName ? `${projectName} · ${filterName}` : projectName;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ConstraintLens//Schedule Export//VI",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsEscape(calName)}`,
  ];

  for (const task of tasks) {
    const startIso = dateAtOffset(start, task.start_day);
    // DTEND của sự kiện cả ngày trong iCalendar là ngày kết thúc exclusive, khớp với end_day của CP-SAT.
    const endIsoExclusive = dateAtOffset(start, task.end_day);
    const assignee = memberById.get(task.assignee_id ?? "") ?? "Chưa phân công";
    const descParts = [
      `Dự án: ${projectName}`,
      `Mã việc: ${task.id}`,
      `Người phụ trách: ${assignee}`,
      `Thời lượng: ${task.duration} ngày`,
    ];
    if (task.dependencies.length > 0) descParts.push(`Tiên quyết: ${task.dependencies.join(", ")}`);
    if (task.queue_wait_days > 0) descParts.push(`Chờ rảnh: ${task.queue_wait_days} ngày`);

    lines.push(
      "BEGIN:VEVENT",
      `UID:${slugify(projectName)}-${task.id}-${icsDate(startIso)}@constraintlens`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(startIso)}`,
      `DTEND;VALUE=DATE:${icsDate(endIsoExclusive)}`,
      `SUMMARY:${icsEscape(`[${task.id}] ${task.name}`)}`,
      `DESCRIPTION:${icsEscape(descParts.join("\n"))}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}

/** Tạo nội dung CSV có UTF-8 BOM để Excel mở tiếng Việt có dấu không bị lỗi font. */
export function buildScheduleCsv(
  plan: Plan,
  members: ProjectMember[],
  criticalIds: ReadonlySet<string>,
  memberFilter?: string,
): string {
  const start = plan.calendar.project_start_date;
  const memberById = new Map([...plan.members, ...members].map((member) => [member.id, member.name]));
  const taskById = new Map(plan.tasks.map((task) => [task.id, task]));
  const rows: (string | number)[][] = [[
    "Mã việc",
    "Tên công việc",
    "Nhóm",
    "Người phụ trách",
    "Trạng thái",
    "Số ngày",
    "Ngày bắt đầu",
    "Ngày kết thúc",
    "Tiên quyết",
    "Chờ rảnh (ngày)",
    "Việc gấp",
  ]];

  for (const done of plan.recovery?.completed_tasks ?? []) {
    if (memberFilter && memberFilter !== "unassigned" && done.assignee_id !== memberFilter) continue;
    if (memberFilter === "unassigned" && done.assignee_id) continue;
    const planned = taskById.get(done.id);
    rows.push([
      done.id,
      done.name,
      planned?.category ?? planned?.kanban_stage ?? "",
      memberById.get(done.assignee_id) ?? "Chưa phân công",
      "Xong (đã xác nhận)",
      planned?.duration ?? "",
      "",
      formatDate(done.actual_finish_date),
      planned?.dependencies.join(", ") ?? "",
      0,
      "Không",
    ]);
  }

  for (const task of filterScheduled(plan.scheduledTasks, memberFilter)) {
    const planned = taskById.get(task.id);
    rows.push([
      task.id,
      task.name,
      planned?.category ?? planned?.kanban_stage ?? task.kanban_stage,
      memberById.get(task.assignee_id ?? "") ?? "Chưa phân công",
      planned?.status === "Doing" ? "Đang làm" : planned?.status === "Done" ? "Xong" : "Cần làm",
      task.duration,
      formatDate(dateAtOffset(start, task.start_day)),
      formatDate(dateAtOffset(start, task.end_day - 1)),
      task.dependencies.join(", "),
      task.queue_wait_days,
      criticalIds.has(task.id) ? "Có" : "Không",
    ]);
  }

  return "\uFEFF" + rows.map((row) => row.map(csvEscape).join(",")).join("\r\n") + "\r\n";
}

export function downloadTextFile(content: string, fileName: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Vẽ biểu đồ Gantt độ phân giải cao (2x) ra Canvas và tải xuống thành file ảnh PNG. */
export function exportGanttPng(
  plan: Plan,
  members: ProjectMember[],
  projectName: string,
  deadline: string | null,
  criticalIds: ReadonlySet<string>,
  memberFilter?: string,
) {
  const start = plan.calendar.project_start_date;
  const finish = plan.calendar.project_finish_day_exclusive ?? 1;
  const deadlineDay = deadline && deadline >= start ? dayOffset(start, deadline) + 1 : null;
  const totalDays = Math.max(1, finish, deadlineDay ?? 0);
  const allMembers = [...plan.members, ...members];
  const memberById = new Map(allMembers.map((member) => [member.id, member.name]));
  const memberTone = new Map(allMembers.map((member, _i, list) => [member.id, list.findIndex((m) => m.id === member.id) % 6]));
  const tasks = filterScheduled(plan.scheduledTasks, memberFilter);
  const assessment = assessDeadline(plan, deadline);

  const labelW = 240;
  const dayW = Math.max(24, Math.min(48, Math.floor(760 / totalDays)));
  const chartW = Math.max(520, totalDays * dayW);
  const headerH = 88;
  const axisH = 32;
  const rowH = 40;
  const pad = 24;
  const width = pad * 2 + labelW + chartW;
  const height = pad * 2 + headerH + axisH + Math.max(1, tasks.length) * rowH + 28;

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.scale(scale, scale);

  // Nền giấy sáng
  ctx.fillStyle = "#fbf8f1";
  ctx.fillRect(0, 0, width, height);

  // Tiêu đề
  ctx.fillStyle = "#2b2a33";
  ctx.font = "700 18px Lexend, system-ui, sans-serif";
  ctx.fillText(projectName || "Lịch dự án", pad, pad + 20);

  const filterName = memberFilter && memberFilter !== "unassigned" ? ` · Lọc: ${memberById.get(memberFilter) ?? ""}` : "";
  const deadlineText = deadline
    ? ` · Hạn chót: ${formatDate(deadline)}${assessment?.daysLate ? ` (trễ ${assessment.daysLate} ngày)` : " (đúng hạn)"}`
    : "";
  ctx.fillStyle = "#5c574e";
  ctx.font = "400 12px Lexend, system-ui, sans-serif";
  ctx.fillText(
    `Bắt đầu: ${formatDate(start)} · Kết thúc: ${plan.calendar.final_work_date ? formatDate(plan.calendar.final_work_date) : "—"} (${finish} ngày)${deadlineText}${filterName}`,
    pad,
    pad + 42,
  );

  // Chú giải nhỏ
  ctx.fillStyle = "#d6452f";
  ctx.fillRect(pad, pad + 56, 14, 6);
  ctx.fillStyle = "#4f4a42";
  ctx.font = "600 11px Lexend, system-ui, sans-serif";
  ctx.fillText("Viền đỏ: Việc gấp (đường găng)", pad + 20, pad + 63);
  if (deadlineDay !== null) {
    ctx.strokeStyle = "#c47f00";
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(pad + 220, pad + 54);
    ctx.lineTo(pad + 220, pad + 66);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillText(`Hạn chót ${formatDate(deadline!)}`, pad + 228, pad + 63);
  }

  const topY = pad + headerH;
  const chartX = pad + labelW;
  const chartH = axisH + Math.max(1, tasks.length) * rowH;

  // Khung bảng
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(pad, topY, labelW + chartW, chartH);
  ctx.fillStyle = "#f4efe3";
  ctx.fillRect(pad, topY, labelW + chartW, axisH);
  ctx.strokeStyle = "#ddd5c3";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad, topY, labelW + chartW, chartH);

  // Tiêu đề trục
  ctx.fillStyle = "#2b2a33";
  ctx.font = "600 11px Lexend, system-ui, sans-serif";
  ctx.fillText("Công việc · Người phụ trách", pad + 10, topY + 20);

  // Đường lưới ngày
  const tickStep = totalDays > 25 ? Math.ceil(totalDays / 10) : totalDays > 12 ? 2 : 1;
  for (let d = 0; d < totalDays; d += tickStep) {
    const x = chartX + (d / totalDays) * chartW;
    ctx.strokeStyle = "#e6dfd0";
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x, topY + chartH);
    ctx.stroke();
    ctx.fillStyle = "#5c574e";
    ctx.font = "400 10px Lexend, system-ui, sans-serif";
    const label = formatDate(dateAtOffset(start, d)).slice(0, 5);
    ctx.fillText(label, x + 4, topY + 20);
  }

  // Các hàng công việc
  tasks.forEach((task, index) => {
    const y = topY + axisH + index * rowH;
    ctx.strokeStyle = "#ece6d8";
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(pad + labelW + chartW, y);
    ctx.stroke();

    const memberName = memberById.get(task.assignee_id ?? "") ?? "Chưa phân công";
    const title = `${task.id} ${task.name}`;
    ctx.fillStyle = "#2b2a33";
    ctx.font = "600 11px Lexend, system-ui, sans-serif";
    ctx.fillText(title.length > 30 ? title.slice(0, 29) + "…" : title, pad + 10, y + 17);
    ctx.fillStyle = "#5c574e";
    ctx.font = "400 10px Lexend, system-ui, sans-serif";
    ctx.fillText(`${memberName} · ${task.duration} ngày`, pad + 10, y + 32);

    const barX = chartX + (task.start_day / totalDays) * chartW;
    const barW = Math.max(4, ((task.end_day - task.start_day) / totalDays) * chartW);
    const tone = memberTone.get(task.assignee_id ?? "");
    ctx.fillStyle = tone !== undefined ? NOTE_FILLS[tone] : "#e4f3ef";
    ctx.fillRect(barX, y + 8, barW, rowH - 16);

    if (criticalIds.has(task.id)) {
      ctx.strokeStyle = "#d6452f";
      ctx.lineWidth = 2;
      ctx.strokeRect(barX + 1, y + 9, Math.max(2, barW - 2), rowH - 18);
      ctx.lineWidth = 1;
    } else {
      ctx.strokeStyle = "rgba(43,42,51,0.22)";
      ctx.strokeRect(barX, y + 8, barW, rowH - 16);
    }

    if (barW >= 36) {
      ctx.fillStyle = "#2b2a33";
      ctx.font = "600 10px Lexend, system-ui, sans-serif";
      const barLabel = memberName.length > 14 ? memberName.slice(0, 13) + "…" : memberName;
      ctx.fillText(barLabel, barX + 6, y + 23);
    }
  });

  // Đường hạn chót
  if (deadlineDay !== null) {
    const dx = chartX + Math.min(1, deadlineDay / totalDays) * chartW;
    ctx.strokeStyle = "#c47f00";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(dx, topY);
    ctx.lineTo(dx, topY + chartH);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const url = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.href = url;
  link.download = `${exportSlug(projectName, "gantt")}.png`;
  document.body.append(link);
  link.click();
  link.remove();
  return true;
}

/** Mở bản báo cáo A4 ngang sạch sẽ để người dùng in hoặc Lưu thành PDF (Save as PDF). */
export function exportGanttPrintReport(
  plan: Plan,
  members: ProjectMember[],
  projectName: string,
  deadline: string | null,
  criticalIds: ReadonlySet<string>,
  memberFilter?: string,
) {
  const popup = window.open("", "_blank", "width=1100,height=780");
  if (!popup) return false;
  const start = plan.calendar.project_start_date;
  const finish = plan.calendar.project_finish_day_exclusive ?? 1;
  const deadlineDay = deadline && deadline >= start ? dayOffset(start, deadline) + 1 : null;
  const totalDays = Math.max(1, finish, deadlineDay ?? 0);
  const allMembers = [...plan.members, ...members];
  const memberById = new Map(allMembers.map((member) => [member.id, member.name]));
  const memberTone = new Map(allMembers.map((member, _i, list) => [member.id, list.findIndex((m) => m.id === member.id) % 6]));
  const tasks = filterScheduled(plan.scheduledTasks, memberFilter);
  const assessment = assessDeadline(plan, deadline);

  const rowsHtml = tasks.map((task) => {
    const member = memberById.get(task.assignee_id ?? "") ?? "Chưa phân công";
    const startDate = formatDate(dateAtOffset(start, task.start_day));
    const endDate = formatDate(dateAtOffset(start, task.end_day - 1));
    const leftPct = (task.start_day / totalDays) * 100;
    const widthPct = Math.max(1, ((task.end_day - task.start_day) / totalDays) * 100);
    const tone = memberTone.get(task.assignee_id ?? "");
    const fill = tone !== undefined ? NOTE_FILLS[tone] : "#e4f3ef";
    const critical = criticalIds.has(task.id);
    return `<tr>
      <td><b>${htmlEscape(task.id)}</b> ${htmlEscape(task.name)}${critical ? ' <span class="crit">Gấp</span>' : ""}</td>
      <td>${htmlEscape(member)}</td>
      <td>${task.duration} ngày</td>
      <td>${startDate} – ${endDate}</td>
      <td class="bar-cell"><div class="track"><span class="bar${critical ? " is-crit" : ""}" style="left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;background:${fill}"></span></div></td>
    </tr>`;
  }).join("");

  const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>${htmlEscape(projectName)} — Báo cáo lịch</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: Lexend, "Segoe UI", Arial, sans-serif; color: #2b2a33; margin: 0; padding: 16px; font-size: 12px; }
    h1 { margin: 0 0 4px; font-size: 20px; }
    .meta { color: #5c574e; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #ddd5c3; padding: 6px 8px; text-align: left; }
    th { background: #f4efe3; font-weight: 700; }
    .crit { display: inline-block; padding: 1px 5px; border-radius: 4px; background: #d6452f; color: #fff; font-size: 10px; font-weight: 700; }
    .bar-cell { width: 38%; }
    .track { position: relative; height: 18px; background: #f8f5ec; border-radius: 3px; }
    .bar { position: absolute; top: 2px; bottom: 2px; border-radius: 2px; border: 1px solid rgba(43,42,51,0.22); }
    .bar.is-crit { border: 2px solid #d6452f; }
  </style></head><body>
    <h1>${htmlEscape(projectName)} — Lịch dự án ConstraintLens</h1>
    <p class="meta">Bắt đầu: <b>${formatDate(start)}</b> · Ngày làm cuối: <b>${plan.calendar.final_work_date ? formatDate(plan.calendar.final_work_date) : "—"}</b> (${finish} ngày)${deadline ? ` · Hạn chót: <b>${formatDate(deadline)}</b> (${assessment?.daysLate ? `Trễ ${assessment.daysLate} ngày` : "Đúng hạn"})` : ""}</p>
    <table><thead><tr><th>Công việc</th><th>Phụ trách</th><th>Thời lượng</th><th>Thời gian</th><th>Tiến trình Gantt</th></tr></thead><tbody>${rowsHtml}</tbody></table>
    <script>window.addEventListener("load", () => { window.print(); });</script>
  </body></html>`;

  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  return true;
}
