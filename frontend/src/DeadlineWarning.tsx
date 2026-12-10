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
    <div className="late-note">
      <div role="status">
        <p className="late-note-title">{accepted ? `Lịch đang dùng trễ ${daysLate} ngày` : `Lịch này trễ ${daysLate} ngày`}</p>
        <p>Hạn nộp <time dateTime={deadline}>{formatDate(deadline)}</time>, nhưng lịch xong ngày <time dateTime={finalDate}>{formatDate(finalDate)}</time>.
          {accepted ? " Lịch vẫn được giữ, bạn sửa kế hoạch rồi xếp lại nhé." : " Lịch trễ hạn thì chưa chấp nhận được. Thử cách cứu hạn bên dưới nhé."}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onFindRescue && (
          <button type="button" className="button primary" disabled={rescueLoading} onClick={onFindRescue}>
            {rescueLoading ? <LoaderCircle size={14} className="busy-icon" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
            {rescueLoading ? "Đang tìm cách cứu hạn…" : "Tìm cách cứu hạn"}
          </button>
        )}
        <button type="button" className={`button ${onFindRescue ? "" : "primary"}`} onClick={onRevise}>Sửa kế hoạch</button>
      </div>
      {rescueError && <p className="date-error" role="alert">{rescueError}</p>}
      {rescueOptions && rescueOptions.length > 0 && (
        <div className="rescue-options" role="region" aria-label="Phương án cứu trễ hạn đề xuất">
          <p className="rescue-options-title">Máy tìm được {rescueOptions.length} cách:</p>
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
