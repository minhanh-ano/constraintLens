import { ArrowRight, LoaderCircle } from "lucide-react";
import { InkClipboard } from "./inkIcons";
import { dateAtOffset, formatDate, parseDateInput } from "./calendar";
import { DateField } from "./DateField";
import type { Plan } from "./plans";
import { STATUS_LABELS } from "./ProjectEditor";
import { parseRemainingDuration, plannedRemainingDays, remainingDurationDifference } from "./progressReport";
import type { todoTasksDueForReview } from "./progressReview";
import type { CompletedTask, ProjectCalendar, Task } from "./types";

interface ProgressEditorProps {
  acceptedPlan: Plan | null;
  calendar: ProjectCalendar;
  tasks: Task[];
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
  onDateChange: (date: string) => void;
  onEntryChange: (id: string, value: string) => void;
  onRequest: (solve: boolean) => void;
}

export function ProgressEditor(props: ProgressEditorProps) {
  const { acceptedPlan, calendar, tasks, asOf, asOfInput, minimumAsOf, completed, entries, phase, feedback, todoReview, todoConfirmed } = props;
  const nextDate = asOf && asOf >= minimumAsOf && asOf < "9999-12-31" ? dateAtOffset(asOf, 1) : null;
  const plannedDays = plannedRemainingDays(acceptedPlan, nextDate ? asOf : "");
  const replanning = phase === "rescheduling" || phase === "preparingRecovery";
  const needsReview = todoReview.length > 0 && !todoConfirmed;
  const hasInlineErrors = tasks.some((task) => {
    const status = task.status ?? "To Do";
    if (completed.has(task.id)) return false;
    const value = entries.get(task.id) ?? "";
    if (!value.trim()) return false;
    if (status === "Doing") return parseRemainingDuration(value) === null;
    if (status === "Done") {
      const parsed = parseDateInput(value);
      if (!parsed) return true;
      if (calendar.project_start_date && parsed < calendar.project_start_date) return true;
      if (asOf && parsed > asOf) return true;
    }
    return false;
  });
  return (
    <section className="panel section-pad space-y-3" aria-labelledby="progress-heading">
      <h3 id="progress-heading" tabIndex={-1} className="section-title">
        <InkClipboard size={18} className="section-icon" /> Báo cáo tiến độ
      </h3>
      {!acceptedPlan ? (
        <div className="empty-state items-center justify-between flex-wrap">
          <p>Chưa có lịch để so. Bạn qua trang Kế hoạch, bấm tính lịch rồi chấp nhận là quay lại đây cập nhật được nhé.</p>
          <button className="button" onClick={props.onOpenPlanning}>Đến mục Lập lịch <ArrowRight size={14} aria-hidden="true" /></button>
        </div>
      ) : (
        <div className="space-y-3">
          {props.hasPendingEdits && <div className="notice warning" role="status">
            <p className="font-medium">Bạn vừa sửa tiến độ nhưng lịch chưa tính lại theo đó.</p>
            {props.confirmedAsOf && <p>Báo cáo gần nhất đã xác nhận đến hết <time dateTime={props.confirmedAsOf}>{formatDate(props.confirmedAsOf)}</time>.</p>}
            <p>Bấm Đề xuất lịch mới để máy xếp lại ngày cho các việc còn lại. Nút Kiểm tra tiến độ chỉ soát lỗi, không đổi lịch.</p>
          </div>}
          <div className="progress-dates">
            <DateField label="Tiến độ xác nhận đến hết ngày" value={asOfInput} min={minimumAsOf || undefined} max="9999-12-30"
              onChange={props.onDateChange} describedBy="reporting-boundary" />
            <div id="reporting-boundary" className="progress-boundary">
              <p className="helper">Bắt đầu lịch mới</p>
              <p className="font-medium tabular-nums">{nextDate ? formatDate(nextDate) : "Ngày kế tiếp ngày báo cáo"}</p>
            </div>
          </div>
          <div className="helper">
            <p id="remaining-duration-help">Ô “Còn lại thực tế”: việc đó còn cần bao nhiêu ngày nữa mới xong, tính từ ngày bắt đầu lịch mới.</p>
          </div>
          <div className="panel overflow-x-auto" role="region" aria-label="Tiến độ công việc" tabIndex={0}>
            <table className="data-table w-full min-w-[540px] table-fixed text-left">
              <colgroup><col /><col className="w-24" /><col className="w-[23%]" /><col className="w-[29%]" /></colgroup>
              <thead className="table-head border-b border-zinc-800">
                <tr>
                  <th scope="col" className="p-2">Công việc</th>
                  <th scope="col" className="p-2">Trạng thái</th>
                  <th scope="col" className="p-2">Còn theo kế hoạch</th>
                  <th scope="col" className="p-2">Còn lại thực tế</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {tasks.map((task) => {
                  const status = task.status ?? "To Do";
                  const confirmed = completed.get(task.id);
                  const value = entries.get(task.id) ?? "";
                  const planned = plannedDays.get(task.id);
                  const actual = parseRemainingDuration(value);
                  const difference = remainingDurationDifference(planned, actual);
                  const invalid = value !== "" && actual === null;
                  const errorId = `remaining-duration-error-${task.id}`;
                  return (
                    <tr key={task.id} className="align-top">
                      <th scope="row" className="break-words p-2 font-medium">
                        <span className="mr-2 font-mono text-zinc-400">{task.id}</span>{task.name}
                        {status === "Doing" && <span className="helper mt-1 block font-normal">Ước tính ban đầu: {task.duration} ngày</span>}
                      </th>
                      <td className="p-2">
                        <span className={`badge ${status === "Done" ? "badge-success" : status === "Doing" ? "badge-accent" : ""}`}>{STATUS_LABELS[status as keyof typeof STATUS_LABELS] ?? status}</span>
                      </td>
                      {status === "Doing" && !confirmed ? (
                        <>
                          <td className="break-words p-2 tabular-nums">
                            {planned === undefined ? <span className="helper">Chưa có lịch tham chiếu</span> : `${planned} ngày`}
                          </td>
                          <td className="break-words p-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <input type="number" min={1} step={1} inputMode="numeric" className="control w-full max-w-24 tabular-nums"
                                aria-label={`Số ngày thực tế còn lại của ${task.id}`} value={value}
                                aria-invalid={invalid || undefined}
                                aria-describedby={invalid ? `remaining-duration-help ${errorId}` : "remaining-duration-help"}
                                onChange={(event) => props.onEntryChange(task.id, event.target.value)} />
                              {invalid && <p className="date-error" id={errorId}>Ghi một số ngày, ví dụ 2.</p>}
                              {difference !== null && (
                                <span className={`badge ${difference > 0 ? "badge-warning" : difference < 0 ? "badge-success" : ""}`}>
                                  {difference > 0 ? `+${difference} ngày so với kế hoạch`
                                    : difference < 0 ? `Ít hơn kế hoạch ${-difference} ngày` : "Không thay đổi"}
                                </span>
                              )}
                            </div>
                          </td>
                        </>
                      ) : <td colSpan={2} className="p-2">
                        {confirmed ? <span className="badge badge-success">Đã xác nhận · {formatDate(confirmed.actual_finish_date)}</span>
                          : status === "Done" ? <div className="max-w-48">
                            <DateField label={`Ngày hoàn thành thực tế của ${task.id}`}
                              min={calendar.project_start_date || undefined} max={asOf || undefined} value={value}
                              onChange={(value) => props.onEntryChange(task.id, value)} />
                          </div>
                          : <span className="text-zinc-400">{task.duration} ngày theo ước tính</span>}
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {todoReview.length > 0 && (
            <section className="notice warning progress-review" aria-labelledby="progress-review-heading">
              <h4 id="progress-review-heading" className="font-semibold">Xác nhận công việc chưa bắt đầu</h4>
              <p role="status">Ngày bắt đầu dự kiến của {todoReview.length} việc đã tới, nhưng trạng thái vẫn là “Chưa làm (To Do)”. Hãy kiểm tra danh sách; nếu các việc này thật sự chưa bắt đầu, đánh dấu ô xác nhận bên dưới.</p>
              <ul className="review-list">
                {todoReview.map(({ id, name, plannedStart }) => (
                  <li key={id}>
                    <span className="min-w-0 break-words font-medium">{name}</span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums">
                      <time dateTime={plannedStart}>{formatDate(plannedStart)}</time>
                      <span className="badge">To Do</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="section-bar">
                <label className="review-confirmation">
                  <input type="checkbox" checked={todoConfirmed} onChange={(event) => props.onConfirmTodo(event.target.checked)} />
                  Tôi xác nhận các công việc trên chưa bắt đầu
                </label>
                <button type="button" className="button quiet" onClick={props.onOpenKanban}>Cập nhật trên Kanban</button>
              </div>
            </section>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button className="button" disabled={!props.canRequest} onClick={() => props.onRequest(false)}>Kiểm tra tiến độ</button>
            <button className="button primary schedule-action" disabled={!props.canRequest || needsReview || hasInlineErrors}
              aria-describedby={needsReview ? "progress-review-heading" : undefined} onClick={() => props.onRequest(true)}>
              {replanning && <LoaderCircle size={15} className="busy-icon" aria-hidden="true" />}
              {replanning ? props.pendingMessage : "Đề xuất lịch mới"}
            </button>
            {phase === "checkingProgress" && <span className="helper">{props.pendingMessage}</span>}
          </div>
          {props.projectNeedsCorrections && <p className="notice warning">Sửa các điều kiện trong mục <button className="underline" onClick={props.onOpenPlanning}>Lập lịch</button> trước khi gửi tiến độ.</p>}
          {!asOfInput && <p className="helper">Chọn hôm nay là ngày mấy để mình tính tiếp từ đó.</p>}
          {feedback && (
            <div className={`notice ${feedback.errors.length ? "error" : "success"}`} role={feedback.errors.length ? "alert" : undefined}>
              <p className="font-medium">{feedback.message}</p>
              {feedback.errors.length > 0 && <ul className="mt-1 list-disc space-y-1 whitespace-pre-line pl-4">
                {feedback.errors.map((error, index) => <li key={index}>{error}</li>)}
              </ul>}
              {props.hasProposal && <a href="#schedule-proposal" className="mt-1 inline-block underline">Xem lịch đề xuất</a>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
