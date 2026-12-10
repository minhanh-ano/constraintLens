import { LoaderCircle, Sparkles } from "lucide-react";
import { formatDate } from "./calendar";
import type { assessDeadline } from "./plans";
import type { RescueOption } from "./types";

export function DeadlineWarning({
  assessment,
  accepted,
  onRevise,
  rescueOptions,
  rescueLoading,
  rescueError,
  onFindRescue,
  onApplyRescue,
}: {
  assessment: NonNullable<ReturnType<typeof assessDeadline>>;
  accepted?: boolean;
  onRevise: () => void;
  rescueOptions?: RescueOption[] | null;
  rescueLoading?: boolean;
  rescueError?: string;
  onFindRescue?: () => void;
  onApplyRescue?: (option: RescueOption) => void;
}) {
  const { deadline, finalDate, daysLate } = assessment;
  return (
    <div className="notice warning space-y-2.5">
      <div role="status">
        <p className="font-semibold">{accepted ? "Lịch đang áp dụng không đáp ứng hạn chót" : "Kế hoạch không đáp ứng hạn chót"}</p>
        <p>Hạn chót <time dateTime={deadline}>{formatDate(deadline)}</time> · {accepted ? "Hoàn thành theo lịch" : "Hoàn thành theo đề xuất"} <time dateTime={finalDate}>{formatDate(finalDate)}</time> · Trễ {daysLate} ngày</p>
        <p>{accepted ? "Lịch này vẫn được giữ. Hãy điều chỉnh kế hoạch và lập lịch lại."
          : "Bạn chỉ có thể chấp nhận lịch đáp ứng hạn chót. Hãy điều chỉnh kế hoạch và lập lịch lại."}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="button primary" onClick={onRevise}>Điều chỉnh kế hoạch</button>
        {onFindRescue && (
          <button type="button" className="button" disabled={rescueLoading} onClick={onFindRescue}>
            {rescueLoading ? <LoaderCircle size={14} className="busy-icon" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
            {rescueLoading ? "Đang tìm phương án cứu hạn…" : "Tìm phương án cứu hạn (CP-SAT)"}
          </button>
        )}
      </div>
      {rescueError && <p className="date-error" role="alert">{rescueError}</p>}
      {rescueOptions && rescueOptions.length > 0 && (
        <div className="rescue-options" role="region" aria-label="Phương án cứu trễ hạn đề xuất">
          <p className="rescue-options-title">Top {rescueOptions.length} phương án cứu hạn từ CP-SAT:</p>
          <ul className="rescue-options-list">
            {rescueOptions.map((option) => (
              <li key={option.id} className="rescue-option-card">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="text-xs font-bold text-[var(--ink)]">{option.title}</strong>
                    {option.meets_deadline && <span className="badge badge-success">Kịp hạn ✓</span>}
                    {option.days_saved > 0 && <span className="badge badge-accent">Giảm {option.days_saved} ngày</span>}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--pencil)]">{option.description}</p>
                  {option.new_final_work_date && (
                    <p className="mt-0.5 text-[11px] text-[var(--pencil)]">
                      Dự kiến xong: <b>{formatDate(option.new_final_work_date)}</b> ({option.new_makespan} ngày)
                    </p>
                  )}
                </div>
                {onApplyRescue && (
                  <button type="button" className="button primary shrink-0" onClick={() => onApplyRescue(option)}>
                    Áp dụng
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
