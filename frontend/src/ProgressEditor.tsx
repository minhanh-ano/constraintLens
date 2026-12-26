import { useState } from "react";
import { Check, LoaderCircle, Minus, Play, Plus, RotateCcw, Sparkles } from "lucide-react";
import { taskAssigneeIds } from "./assignees";
import { dateAtOffset, formatDate, parseDateInput } from "./calendar";
import { DateField } from "./DateField";
import { MemberFace, memberTone } from "./memberLook";
import { assessDeadline, type Plan } from "./plans";
import { parseRemainingDuration, plannedRemainingDays, remainingDurationDifference } from "./progressReport";
import type { todoTasksDueForReview } from "./progressReview";
import { niceName } from "./teamHealth";
import type { CompletedTask, KanbanStatus, ProjectCalendar, ProjectMember, StandupProgressResponse, StandupTaskUpdate, Task } from "./types";

interface ProgressEditorProps {
  acceptedPlan: Plan | null;
  proposalPlan: Plan | null;
  calendar: ProjectCalendar;
  tasks: Task[];
  members: ProjectMember[];
  asOf: string;
  asOfInput: string;
  minimumAsOf: string;
  entries: ReadonlyMap<string, string>;
  completed: ReadonlyMap<string, CompletedTask>;
  canRequest: boolean;
  projectNeedsCorrections: boolean;
  phase: "checkingProgress" | "rescheduling" | "preparingRecovery" | null;
  pendingMessage: string;
  feedback: { message: string; errors: string[] } | null;
  hasProposal: boolean;
  hasPendingEdits: boolean;
  confirmedAsOf: string;
  todoReview: ReturnType<typeof todoTasksDueForReview>;
  todoConfirmed: boolean;
  onConfirmTodo: (confirmed: boolean) => void;
  onOpenKanban: () => void;
  onOpenPlanning: () => void;
  onOpenSetup: () => void;
  onDateChange: (date: string) => void;
  onEntryChange: (id: string, value: string) => void;
  onStatusChange: (id: string, status: KanbanStatus) => void;
  onParseStandup?: (noteText: string, asOfDate: string) => Promise<StandupProgressResponse>;
  onApplyStandup?: (updates: StandupTaskUpdate[]) => void;
  onOpenWeeklyReport?: () => void;
  onRequest: (solve: boolean) => void;
}

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const short = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Lúc chưa có lịch: một màn chào nhỏ, không phải hộp trắng. */
function NoPlanYet({ hasTasks, onOpenPlanning, onOpenSetup }: { hasTasks: boolean; onOpenPlanning: () => void; onOpenSetup: () => void }) {
  return (
    <section className="progress-empty" aria-labelledby="recovery-heading">
      <div className="progress-empty-copy">
        <h2 id="recovery-heading" tabIndex={-1} className="progress-title">Chưa có lịch để theo dõi</h2>
        <p className="progress-lead">
          {hasTasks ? "Xếp lịch cho nhóm trước. Xong rồi quay lại đây, mỗi ngày bấm vài cái là biết nhóm có kịp hạn không."
            : "Ghi các việc cần làm và xếp lịch trước. Xong rồi quay lại đây báo nhóm làm tới đâu."}
        </p>
        <button type="button" className="progress-cta" id="progress-heading"
          onClick={hasTasks ? onOpenPlanning : onOpenSetup}>
          {hasTasks ? "Đi xếp lịch" : "Ghi việc cần làm"}
        </button>
      </div>
      <ol className="progress-empty-board" aria-label="Ở trang này bạn sẽ làm ba việc">
        <li className="progress-empty-note" data-note-tone="0"><b>Bấm “Bắt đầu”</b><span>khi ai đó nhận việc</span></li>
        <li className="progress-empty-note" data-note-tone="1"><b>Còn 2 ngày</b><span>chỉnh số ngày còn lại</span></li>
        <li className="progress-empty-note" data-note-tone="3"><b>Xong rồi</b><span>đóng dấu là xong</span></li>
        <li className="progress-empty-verdict"><small>Có kịp hạn không?</small><strong>Kịp hạn</strong><span>Trễ thì máy xếp lại lịch giúp</span></li>
      </ol>
    </section>
  );
}

export function ProgressEditor(props: ProgressEditorProps) {
  const { acceptedPlan, calendar, tasks, members, asOf, asOfInput, minimumAsOf, completed, entries, phase, feedback, todoReview, todoConfirmed } = props;
  const [standupOpen, setStandupOpen] = useState(false);
  const [standupText, setStandupText] = useState("");
  const [standupLoading, setStandupLoading] = useState(false);
  const [standupError, setStandupError] = useState("");
  const [standupDraft, setStandupDraft] = useState<StandupProgressResponse | null>(null);
  const [selectedUpdateIds, setSelectedUpdateIds] = useState<Set<string>>(new Set());
  if (!acceptedPlan) return <NoPlanYet hasTasks={tasks.length > 0} onOpenPlanning={props.onOpenPlanning} onOpenSetup={props.onOpenSetup} />;

  const validDate = !!asOf && asOf >= minimumAsOf && asOf < "9999-12-31";
  const nextDate = validDate ? dateAtOffset(asOf, 1) : null;
  const plannedDays = plannedRemainingDays(acceptedPlan, validDate ? asOf : "");
  const plannedStart = new Map(acceptedPlan.scheduledTasks.map((task) => [task.id, dateAtOffset(acceptedPlan.calendar.project_start_date, task.start_day)]));
  const replanning = phase === "rescheduling" || phase === "preparingRecovery";
  const needsReview = todoReview.length > 0 && !todoConfirmed;
  const dueIds = new Set(todoReview.map(({ id }) => id));
  const today = localToday();
  const yesterday = dateAtOffset(today, -1);
  const statusOf = (task: Task) => (task.status ?? "To Do") as KanbanStatus;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const ready = (task: Task) => task.dependencies.every((id) => (byId.get(id)?.status ?? "To Do") === "Done");

  const doing = tasks.filter((task) => statusOf(task) === "Doing");
  const upNext = tasks.filter((task) => statusOf(task) === "To Do" && ready(task));
  const waiting = tasks.filter((task) => statusOf(task) === "To Do" && !ready(task)).length;
  const done = tasks.filter((task) => statusOf(task) === "Done");

  // Ngày báo cáo mặc định: hôm nay (không sớm hơn ngày được phép).
  function ensureDate() {
    if (validDate) return asOf;
    const day = today < minimumAsOf ? minimumAsOf : today;
    props.onDateChange(formatDate(day));
    return day;
  }
  function start(task: Task) {
    const day = ensureDate();
    const planned = plannedRemainingDays(acceptedPlan, day).get(task.id);
    props.onStatusChange(task.id, "Doing");
    props.onEntryChange(task.id, String(planned && planned > 0 ? planned : task.duration));
  }
  function finish(task: Task) {
    const day = ensureDate();
    props.onStatusChange(task.id, "Done");
    props.onEntryChange(task.id, formatDate(day));
  }

  async function runStandupParse() {
    if (!props.onParseStandup || standupLoading || standupText.trim().length < 3) return;
    const day = ensureDate();
    setStandupLoading(true);
    setStandupError("");
    setStandupDraft(null);
    try {
      const res = await props.onParseStandup(standupText.trim(), day);
      setStandupDraft(res);
      setSelectedUpdateIds(new Set(res.updates.map((u) => u.task_id)));
    } catch (failure) {
      setStandupError(failure instanceof Error ? failure.message : "Chưa đọc được ghi chú tiến độ. Hãy thử lại.");
    } finally {
      setStandupLoading(false);
    }
  }

  function applySelectedStandup() {
    if (!standupDraft || !props.onApplyStandup) return;
    ensureDate();
    const chosen = standupDraft.updates.filter((u) => selectedUpdateIds.has(u.task_id));
    if (chosen.length === 0) return;
    props.onApplyStandup(chosen);
    setStandupDraft(null);
    setStandupText("");
    setStandupOpen(false);
  }

  const missing = tasks.filter((task) => {
    if (completed.has(task.id)) return false;
    const value = (entries.get(task.id) ?? "").trim();
    if (statusOf(task) === "Doing") return parseRemainingDuration(value) === null;
    if (statusOf(task) === "Done") {
      const parsed = parseDateInput(value);
      return !parsed || (!!calendar.project_start_date && parsed < calendar.project_start_date) || (!!asOf && parsed > asOf);
    }
    return false;
  }).length;
  const slipping = doing.filter((task) => {
    const diff = remainingDurationDifference(plannedDays.get(task.id), parseRemainingDuration(entries.get(task.id) ?? ""));
    return diff !== null && diff > 0;
  }).length;

  const assessment = assessDeadline(acceptedPlan);
  const late = assessment?.daysLate ?? 0;
  const doneCount = done.length;
  const proposed = props.hasProposal && props.proposalPlan ? assessDeadline(props.proposalPlan) : null;
  const proposedLate = proposed?.daysLate ?? 0;

  const blocker = !validDate ? "Chọn ngày ở bước 1 trước nhé."
    : props.projectNeedsCorrections ? "Dự án còn chỗ cần sửa ở trang Kế hoạch."
    : missing > 0 ? `Còn ${missing} tờ note chưa điền đủ (số ngày hoặc ngày xong).`
    : null;

  const memberOf = (task: Task) => members.find((member) => member.id === taskAssigneeIds(task)[0]);
  const who = (task: Task) => {
    const names = taskAssigneeIds(task).map((id) => members.find((member) => member.id === id)?.name).filter(Boolean) as string[];
    return names.length ? names.map(niceName).join(", ") : "Chưa có người";
  };
  const noteHead = (task: Task) => (
    <div className="pnote-head">
      <MemberFace member={memberOf(task)} members={members} />
      <span className="pnote-who">{who(task)}</span>
    </div>
  );

  return (
    <div className="progress-page">
      <header className="progress-hero">
        <div>
          <h2 id="recovery-heading" tabIndex={-1} className="progress-title">Nhóm làm tới đâu rồi?</h2>
          <p className="progress-lead">Bấm trên từng tờ note: bắt đầu, còn mấy ngày, hay xong rồi. Chậm thì máy xếp lại lịch.</p>
        </div>
        <aside className="progress-verdict" aria-label="Có kịp hạn không">
          {proposed ? <>
            <small>Lịch mới vừa xếp</small>
            {proposedLate > 0 ? <strong className="is-late">Vẫn trễ {proposedLate} ngày</strong> : <strong className="is-ok">Kịp hạn</strong>}
            <span>{proposed.finalDate ? `Dự kiến xong ${short(proposed.finalDate)}, hạn nộp ${short(proposed.deadline)}. ` : ""}{proposedLate > 0 ? "Chưa chấp nhận được, xem cách sửa ở dưới." : "Xem ở dưới rồi bấm Chấp nhận."}</span>
          </> : <>
            <small>Có kịp hạn không?</small>
            {late > 0 ? <strong className="is-late">Đang trễ {late} ngày</strong>
              : slipping > 0 ? <strong className="is-warn">Có thể trễ</strong>
              : <strong className="is-ok">Kịp hạn</strong>}
            <span>
              {slipping > 0 && late === 0 ? `${slipping} việc đang chậm. Xếp lại lịch để biết chắc.`
                : assessment ? `Dự kiến xong ${short(assessment.finalDate)}, hạn nộp ${short(assessment.deadline)}.` : "Lịch chưa có hạn nộp."}
            </span>
          </>}
          <div className="progress-verdict-meter" aria-label={`Xong ${doneCount} trên ${tasks.length} việc`}>
            <i style={{ width: `${tasks.length ? Math.round(doneCount / tasks.length * 100) : 0}%` }} />
          </div>
          <span className="progress-verdict-count">Xong {doneCount}/{tasks.length} việc</span>
        </aside>
      </header>

      <section className="progress-step" aria-labelledby="progress-date-heading">
        <h3 id="progress-date-heading" className="progress-step-title"><span className="step-dot" aria-hidden="true">1</span>Tính đến hết ngày nào?</h3>
        <div className="progress-date-row">
          <DateField label="Ngày báo cáo" hideLabel value={asOfInput} min={minimumAsOf || undefined} max="9999-12-30"
            onChange={props.onDateChange} describedBy="reporting-boundary" />
          {[[today, "Hôm nay"], [yesterday, "Hôm qua"]].map(([iso, label]) => (
            <button key={label} type="button" className="chip-button" aria-pressed={asOf === iso}
              disabled={iso < minimumAsOf} onClick={() => props.onDateChange(formatDate(iso))}>{label}</button>
          ))}
          <p id="reporting-boundary" className="progress-date-note">
            {nextDate ? <>Lịch mới chạy từ <b>{short(nextDate)}</b></> : "Chọn ngày để bắt đầu"}
          </p>
        </div>
        {(props.onParseStandup || props.onOpenWeeklyReport) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {props.onParseStandup && (
              <button type="button" className="button" aria-expanded={standupOpen}
                onClick={() => setStandupOpen((open) => !open)}>
                <Sparkles size={14} aria-hidden="true" />
                {standupOpen ? "Ẩn ô nhập tiến độ bằng AI" : "Dán tin nhắn tiến độ để AI điền nhanh"}
              </button>
            )}
            {props.onOpenWeeklyReport && (
              <button type="button" className="button quiet" onClick={props.onOpenWeeklyReport}>
                <Sparkles size={14} aria-hidden="true" /> Tạo báo cáo gửi nhóm (AI)
              </button>
            )}
          </div>
        )}
        {standupOpen && props.onParseStandup && (
          <div className="phase3-ai-box mt-3 space-y-2.5" role="region" aria-label="Nhập tiến độ bằng tiếng Việt tự nhiên">
            <p className="text-xs text-[var(--ink)]">
              Dán vài dòng cập nhật từ nhóm (VD: <i>“{tasks[0]?.id ?? "T1"} đã xong hôm nay, {tasks[1]?.id ?? "T2"} đang làm còn 2 ngày nữa”</i>). AI sẽ điền nháp để bạn kiểm tra trước khi xếp lại lịch.
            </p>
            <textarea
              className="control min-h-[76px] w-full text-xs"
              placeholder={`VD: ${tasks[0]?.id ?? "T1"} xong hôm nay. ${tasks[1]?.id ?? "T2"} đang làm còn 2 ngày nữa.`}
              aria-label="Tin nhắn cập nhật tiến độ của nhóm"
              value={standupText}
              onChange={(event) => setStandupText(event.target.value)}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="text-link text-xs"
                onClick={() => setStandupText(`${tasks[0]?.id ?? "T1"} đã xong hôm nay. ${tasks[1]?.id ?? "T2"} đang làm còn 2 ngày nữa.`)}>
                Điền thử câu mẫu
              </button>
              <button type="button" className="button primary" disabled={standupLoading || standupText.trim().length < 3}
                onClick={() => void runStandupParse()}>
                {standupLoading ? <LoaderCircle size={14} className="busy-icon" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
                {standupLoading ? "Đang đọc ghi chú…" : "AI đọc & điền nháp"}
              </button>
            </div>
            {standupError && <p className="date-error" role="alert">{standupError}</p>}
            {standupDraft && (
              <div className="space-y-2 border-t border-[var(--line)] pt-2">
                <p className="text-xs font-semibold text-[var(--ink)]">{standupDraft.summary}</p>
                {standupDraft.updates.length > 0 && (
                  <ul className="space-y-1">
                    {standupDraft.updates.map((upd) => (
                      <li key={upd.task_id} className="flex items-start gap-2 rounded bg-[var(--paper-sheet)] px-2.5 py-1.5 text-xs">
                        <input type="checkbox" className="mt-0.5"
                          checked={selectedUpdateIds.has(upd.task_id)}
                          onChange={(event) => setSelectedUpdateIds((cur) => {
                            const next = new Set(cur);
                            if (event.target.checked) next.add(upd.task_id); else next.delete(upd.task_id);
                            return next;
                          })} />
                        <div className="min-w-0 flex-1">
                          <strong>{upd.task_id} · {upd.task_name}</strong>
                          {" → "}
                          <span className={`badge ${upd.suggested_status === "Done" ? "badge-success" : "badge-accent"}`}>
                            {upd.suggested_status === "Done"
                              ? `Xong ngày ${upd.actual_finish_date ? formatDate(upd.actual_finish_date) : short(ensureDate())}`
                              : `Đang làm · còn ${upd.remaining_duration} ngày`}
                          </span>
                          {upd.evidence && <p className="mt-0.5 text-[11px] text-[var(--pencil)]">Từ câu: “{upd.evidence}”</p>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {standupDraft.unmatched_notes.length > 0 && (
                  <p className="helper">Chưa rõ để bạn tự kiểm tra: {standupDraft.unmatched_notes.join(" · ")}</p>
                )}
                {standupDraft.updates.length > 0 && (
                  <div className="flex justify-end gap-2">
                    <button type="button" className="button" onClick={() => setStandupDraft(null)}>Hủy nháp</button>
                    <button type="button" className="button primary" disabled={selectedUpdateIds.size === 0} onClick={applySelectedStandup}>
                      Áp dụng {selectedUpdateIds.size} cập nhật vào bảng
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="progress-step" aria-labelledby="progress-heading">
        <h3 id="progress-heading" tabIndex={-1} className="progress-step-title"><span className="step-dot" aria-hidden="true">2</span>Việc nào có thay đổi?</h3>
        <div className="progress-columns">
          <div className="progress-col" aria-labelledby="col-doing">
            <h4 id="col-doing" className="progress-col-label">Đang làm <span>{doing.length}</span></h4>
            {doing.length === 0 && <p className="progress-col-empty">Chưa ai đang làm việc nào.</p>}
            <ul>
              {doing.map((task) => {
                const value = entries.get(task.id) ?? "";
                const actual = parseRemainingDuration(value);
                const planned = plannedDays.get(task.id);
                const diff = remainingDurationDifference(planned, actual);
                const invalid = value !== "" && actual === null;
                const errorId = `remaining-duration-error-${task.id}`;
                const locked = completed.has(task.id);
                return (
                  <li key={task.id} className="pnote" data-note-tone={memberTone(memberOf(task), members)}>
                    {noteHead(task)}
                    <p className="pnote-name">{task.name}</p>
                    <div className="pnote-left">
                      <span className="pnote-ask">Còn</span>
                      <button type="button" className="step-button" aria-label={`Bớt một ngày cho ${task.name}`}
                        disabled={!actual || actual <= 1} onClick={() => props.onEntryChange(task.id, String((actual ?? 2) - 1))}><Minus size={14} aria-hidden="true" /></button>
                      <input type="number" min={1} step={1} inputMode="numeric" className="pnote-days" placeholder="?"
                        aria-label={`Số ngày thực tế còn lại của ${task.id}`} value={value}
                        aria-invalid={invalid || actual === null || undefined} aria-describedby={invalid ? errorId : undefined}
                        onChange={(event) => props.onEntryChange(task.id, event.target.value)} />
                      <button type="button" className="step-button" aria-label={`Thêm một ngày cho ${task.name}`}
                        onClick={() => props.onEntryChange(task.id, String((actual ?? 0) + 1))}><Plus size={14} aria-hidden="true" /></button>
                      <span className="pnote-ask">ngày</span>
                    </div>
                    {invalid && <p className="date-error" id={errorId}>Ghi một số ngày, ví dụ 2.</p>}
                    {actual === null && !invalid && planned !== undefined && planned > 0 && (
                      <button type="button" className="pnote-hint" onClick={() => props.onEntryChange(task.id, String(planned))}>
                        Đúng kế hoạch: còn {planned} ngày
                      </button>
                    )}
                    {diff !== null && <span className={`pnote-tag ${diff > 0 ? "is-late" : diff < 0 ? "is-ok" : ""}`}>
                      {diff > 0 ? `Chậm ${diff} ngày` : diff < 0 ? `Nhanh ${-diff} ngày` : "Đúng kế hoạch"}
                    </span>}
                    {!locked && <button type="button" className="pnote-action is-finish" onClick={() => finish(task)}>
                      <Check size={15} aria-hidden="true" /> Xong rồi
                    </button>}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="progress-col" aria-labelledby="col-next">
            <h4 id="col-next" className="progress-col-label">Tới lượt <span>{upNext.length}</span></h4>
            {upNext.length === 0 && <p className="progress-col-empty">Không có việc nào đang chờ bắt đầu.</p>}
            <ul>
              {upNext.map((task) => {
                const due = dueIds.has(task.id);
                const startDate = plannedStart.get(task.id);
                return (
                  <li key={task.id} className={`pnote is-plain ${due ? "is-due" : ""}`}>
                    {noteHead(task)}
                    <p className="pnote-name">{task.name}</p>
                    <span className={`pnote-tag ${due ? "is-late" : ""}`}>
                      {due && startDate ? `Lẽ ra bắt đầu ${short(startDate)}` : startDate ? `Bắt đầu ${short(startDate)}` : `${task.duration} ngày`}
                    </span>
                    <button type="button" className="pnote-action" onClick={() => start(task)}>
                      <Play size={14} aria-hidden="true" /> Bắt đầu làm
                    </button>
                  </li>
                );
              })}
            </ul>
            {waiting > 0 && <p className="progress-col-empty">Còn {waiting} việc chờ việc trước xong.</p>}
          </div>

          <div className="progress-col" aria-labelledby="col-done">
            <h4 id="col-done" className="progress-col-label">Xong rồi <span>{done.length}</span></h4>
            {done.length === 0 && <p className="progress-col-empty">Chưa có việc nào xong. Sắp rồi!</p>}
            <ul>
              {done.map((task) => {
                const confirmed = completed.get(task.id);
                const value = entries.get(task.id) ?? "";
                return (
                  <li key={task.id} className={`pnote is-done ${confirmed ? "is-filed" : ""}`}>
                    <p className="pnote-name">{task.name}</p>
                    {confirmed ? <span className="pnote-meta">Xong ngày {short(confirmed.actual_finish_date)}</span> : <>
                      <div className="pnote-date">
                        <DateField label={`Ngày hoàn thành thực tế của ${task.id}`} hideLabel
                          min={calendar.project_start_date || undefined} max={asOf || undefined} value={value}
                          onChange={(next) => props.onEntryChange(task.id, next)} />
                      </div>
                      <button type="button" className="pnote-undo" onClick={() => props.onStatusChange(task.id, "Doing")}>
                        <RotateCcw size={13} aria-hidden="true" /> Chưa xong
                      </button>
                    </>}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <p className="progress-board-link">Muốn kéo thả hay sửa việc? <button type="button" className="text-link" onClick={props.onOpenKanban}>Mở bảng việc</button></p>
      </section>

      <section className="progress-step" aria-labelledby="progress-send-heading">
        <h3 id="progress-send-heading" className="progress-step-title"><span className="step-dot" aria-hidden="true">3</span>Xếp lại lịch cho phần còn lại</h3>
        {todoReview.length > 0 && (
          <div className="progress-review" aria-labelledby="progress-review-heading">
            <p id="progress-review-heading" role="status">
              {todoReview.length} việc lẽ ra đã bắt đầu ({todoReview.map(({ name }) => name).join(", ")}). Đúng là chưa ai làm?
            </p>
            <label className="review-confirmation">
              <input type="checkbox" checked={todoConfirmed} onChange={(event) => props.onConfirmTodo(event.target.checked)} />
              Đúng, chưa bắt đầu
            </label>
          </div>
        )}
        <div className="progress-send">
          <button className="progress-cta" disabled={!props.canRequest || needsReview || missing > 0}
            aria-describedby="progress-send-status" onClick={() => props.onRequest(true)}>
            {replanning && <LoaderCircle size={17} className="busy-icon" aria-hidden="true" />}
            {replanning ? props.pendingMessage : "Xếp lại lịch"}
          </button>
          <button type="button" className="text-link" disabled={!props.canRequest} onClick={() => props.onRequest(false)}>
            {phase === "checkingProgress" ? props.pendingMessage : "Chỉ kiểm tra, chưa đổi lịch"}
          </button>
        </div>
        <p id="progress-send-status" className="progress-send-status">
          {blocker ?? (needsReview ? "Tick ô ở trên trước nhé."
            : props.hasProposal ? (proposedLate > 0 ? "Lịch mới vẫn trễ hạn nên chưa chấp nhận được. Xem cách sửa ở ngay bên dưới." : "Lịch mới ở ngay bên dưới. Xem rồi bấm Chấp nhận lịch.")
            : props.hasPendingEdits ? "Bạn vừa báo tiến độ mới. Lịch cũ vẫn giữ tới khi bạn chấp nhận lịch mới."
              : props.confirmedAsOf ? `Đã báo tiến độ đến hết ${short(props.confirmedAsOf)}. Chưa có gì mới.`
                : "Báo xong thì bấm để máy xếp lại các việc còn lại.")}
          {props.projectNeedsCorrections && <> <button type="button" className="text-link" onClick={props.onOpenPlanning}>Mở trang Kế hoạch</button></>}
        </p>
        {feedback && (
          <div className={`notice ${feedback.errors.length ? "error" : "success"}`} role={feedback.errors.length ? "alert" : undefined}>
            <p className="font-medium">{feedback.message}</p>
            {feedback.errors.length > 0 && <ul className="mt-1 list-disc space-y-1 whitespace-pre-line pl-4">
              {feedback.errors.map((error, index) => <li key={index}>{error}</li>)}
            </ul>}
            {props.hasProposal && <a href="#schedule-proposal" className="mt-1 inline-block underline">Xem lịch mới</a>}
          </div>
        )}
      </section>
    </div>
  );
}
