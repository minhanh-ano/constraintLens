import { useState, type ReactNode } from "react";
import { GitCompareArrows } from "lucide-react";
import { formatDate } from "./calendar";
import { comparePlans, hasTaskChange, type ScheduleComparison, type TaskComparison } from "./comparison";
import { ComparisonTimeline, taskTiming } from "./ComparisonTimeline";
import { comparisonPair, type ComparisonReference, type PlanState } from "./plans";

const LABELS = {
  proposal: { previous: "Lịch đang dùng", revised: "Lịch mới" },
  previous: { previous: "Lịch trước đó", revised: "Lịch đang dùng" },
  baseline: { previous: "Lịch gốc", revised: "Lịch đang dùng" },
};
const FILTERS = { all: "Tất cả", changed: "Có thay đổi", completed: "Đã hoàn thành" };
type Filter = keyof typeof FILTERS;

function signed(days: number) {
  return days > 0 ? `+${days}` : String(days);
}

function deadlineLabel(result: NonNullable<ScheduleComparison["deadline"]>["revised"]) {
  if (!result) return "Chưa rõ";
  return result.status === "on_time" ? "Đúng hạn" : `Trễ ${result.daysLate} ngày`;
}

const short = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Ba tờ note: lịch cũ xong ngày nào, lịch mới xong ngày nào, có kịp hạn không. */
function ComparisonSummary({ comparison, labels }: {
  comparison: ScheduleComparison;
  labels: typeof LABELS.previous;
}) {
  const { previousFinish, revisedFinish, finishDelta, deadline } = comparison;
  const revisedDeadline = deadline?.revised ?? null;
  const late = revisedDeadline?.status === "late";
  const shift = finishDelta === null ? "" : finishDelta === 0 ? "Không đổi ngày xong"
    : `${finishDelta > 0 ? "Muộn" : "Sớm"} hơn ${Math.abs(finishDelta)} ngày`;
  const counts = [
    comparison.movedCount > 0 && `${comparison.movedCount} việc dời ngày`,
    comparison.unchangedCount > 0 && `${comparison.unchangedCount} việc giữ nguyên`,
    comparison.confirmedCount > 0 && `${comparison.confirmedCount} việc đã xong`,
  ].filter(Boolean).join(", ");
  return (
    <div className="compare-summary">
      <div className="compare-notes">
        <div className="compare-note is-old">
          <small>{labels.previous}</small>
          <strong>{previousFinish.finalDate ? short(previousFinish.finalDate) : "?"}</strong>
          <span>{previousFinish.actual ? "ngày xong thật" : "ngày xong"}</span>
        </div>
        <span className="compare-arrow" aria-hidden="true">→</span>
        <div className="compare-note is-new">
          <small>{labels.revised}</small>
          <strong>{revisedFinish.finalDate ? short(revisedFinish.finalDate) : "?"}</strong>
          <span className={finishDelta && finishDelta > 0 ? "is-late" : finishDelta && finishDelta < 0 ? "is-ok" : ""}>{shift || "ngày xong"}</span>
        </div>
        {deadline && <div className={`compare-note is-verdict ${late ? "is-late" : "is-ok"}`}>
          <small>Hạn nộp {short(deadline.target)}</small>
          <strong>{revisedDeadline ? (late ? `Trễ ${revisedDeadline.daysLate} ngày` : "Kịp hạn") : "Chưa rõ"}</strong>
          <span>{deadline.previous ? `${labels.previous}: ${deadlineLabel(deadline.previous).toLocaleLowerCase("vi")}` : ""}</span>
        </div>}
      </div>
      {counts && <p className="compare-counts">{counts}{comparison.newlyConfirmedCount > 0 && ` (${comparison.newlyConfirmedCount} vừa xong)`}.</p>}
    </div>
  );
}

function taskClassifications(task: TaskComparison) {
  const labels = [];
  if (task.moved) labels.push("Đổi lịch");
  if (task.unchanged) labels.push(task.dependenciesChanged ? "Giữ nguyên ngày dự kiến" : "Giữ nguyên lịch");
  if (task.durationChanged) {
    labels.push(`Đổi thời lượng (${task.previous?.interval?.duration} → ${task.revised?.interval?.duration} ngày)`);
  }
  if (task.confirmed) labels.push(task.newlyConfirmed ? "Mới xác nhận hoàn thành" : "Đã xác nhận hoàn thành");
  if (task.assigneeChanged) labels.push("Đổi thông tin phân công");
  if (task.dependenciesChanged) labels.push("Đổi tiên quyết");
  if (!task.previous) labels.push("Mới thêm");
  if (!task.revised) labels.push("Đã bỏ");
  return labels.length ? labels.join(" · ") : "Thiếu ngày dự kiến để đối chiếu";
}

function ComparisonDetails({ comparison, labels }: {
  comparison: ScheduleComparison;
  labels: typeof LABELS.previous;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const rows = filter === "all" ? comparison.tasks :
    comparison.tasks.filter(filter === "changed" ? hasTaskChange : (task) => task.confirmed);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Chi tiết thay đổi</p>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Lọc thay đổi công việc">
          {(Object.keys(FILTERS) as Filter[]).map((value) => (
            <button key={value} type="button" aria-pressed={filter === value}
              className="button aria-pressed:border-[var(--accent-border)] aria-pressed:text-[var(--accent)]"
              onClick={() => setFilter(value)}>{FILTERS[value]}</button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? <p className="notice text-[var(--pencil)]" role="status">
        {filter === "changed" ? "Không có công việc thay đổi." : filter === "completed" ? "Chưa có công việc đã xác nhận hoàn thành." : "Không có công việc để so sánh."}
      </p> : (
        <div className="panel overflow-x-auto" role="region" aria-label="Bảng thay đổi công việc" tabIndex={0}>
          <table className="data-table w-full min-w-[730px] text-left">
            <thead className="table-head">
              <tr>
                {["Công việc", labels.previous, labels.revised, "Chênh lệch ngày", "Thay đổi"].map((label) => (
                  <th key={label} scope="col" className="px-3 py-2 font-medium">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
              {rows.map((task) => (
                <tr key={task.id}>
                  <th scope="row" className="px-3 py-2 font-medium">
                    <span className="mr-1.5 font-mono text-[var(--pencil)]">{task.id}</span>{task.revised?.name ?? task.previous?.name}
                  </th>
                  <td className="whitespace-nowrap px-3 py-2 text-[var(--ink)]">{taskTiming(task.previous)}</td>
                  <td className={`whitespace-nowrap px-3 py-2 ${task.confirmed ? "text-emerald-300" : "text-[var(--ink)]"}`}>{taskTiming(task.revised)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-[var(--ink)]">
                    {task.startDelta !== null && task.finishDelta !== null ? (
                      <>Bắt đầu {signed(task.startDelta)}<br />Kết thúc {signed(task.finishDelta)}</>
                    ) : "—"}
                  </td>
                  <td className="px-3 py-2 text-[var(--ink)]">{taskClassifications(task)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function PlanComparison({ plans, proposalExplanation }: { plans: PlanState; proposalExplanation?: ReactNode }) {
  const [reference, setReference] = useState<ComparisonReference>("previous");
  const pair = comparisonPair(plans, reference);
  if (!pair) return <div className="empty-state">
    <GitCompareArrows size={18} aria-hidden="true" />
    <div><p className="font-medium text-[var(--ink)]">Chưa có hai lịch để so sánh</p><p>Gửi báo cáo tiến độ và đề xuất lịch mới để so sánh và giải thích thay đổi.</p></div>
  </div>;
  const comparison = comparePlans(pair.previous, pair.revised);
  const labels = LABELS[pair.mode];
  const Heading = pair.mode === "proposal" ? "h5" : "h4";
  return (
    <section id="schedule-comparison" aria-labelledby="comparison-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Heading id="comparison-heading" className="sr-only">So sánh lịch</Heading>
          <p className="compare-quality">
            {pair.revised.status === "OPTIMAL" ? "Máy đã tìm lịch ngắn nhất có thể."
              : pair.revised.status === "FEASIBLE" ? "Lịch làm được, có thể còn ngắn hơn." : pair.revised.status}
          </p>
        </div>
        {pair.mode !== "proposal" && plans.baseline && plans.baseline !== plans.previous && (
          <label className="flex items-center gap-2 text-xs text-[var(--pencil)]">Mốc so sánh
            <select className="control" value={reference} onChange={(event) => setReference(event.target.value as ComparisonReference)}>
              <option value="previous">Lịch trước đó</option>
              <option value="baseline">Lịch gốc</option>
            </select>
          </label>
        )}
      </div>
      {pair.mode !== "proposal" && plans.acceptedRevision !== plans.revision && (
        <p className="notice warning">Bạn vừa sửa dự án. Xếp lại lịch để so với dữ liệu mới.</p>
      )}
      {comparison ? (
        <>
          <ComparisonSummary comparison={comparison} labels={labels} />
          {pair.mode === "proposal" && proposalExplanation}
          <ComparisonTimeline comparison={comparison} labels={labels} />
          <details className="comparison-details">
            <summary>Xem bảng chi tiết từng việc</summary>
            <ComparisonDetails key={pair.mode} comparison={comparison} labels={labels} />
          </details>
        </>
      ) : <p className="notice text-amber-200" role="status">Chưa có hai kết quả lập lịch hợp lệ để so sánh.</p>}
    </section>
  );
}
