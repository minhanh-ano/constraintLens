import { useState } from "react";
import { CheckCircle2, CircleSlash, TriangleAlert, XCircle } from "lucide-react";
import type { TraceStep } from "./types";

const ICONS = { ok: CheckCircle2, warning: TriangleAlert, error: XCircle, skipped: CircleSlash } as const;
const STATUS_TEXT = { ok: "Đạt", warning: "Cần xem", error: "Có lỗi", skipped: "Bỏ qua" } as const;

/** Cho người dùng thấy máy đã làm gì để ra lịch: kiểm tra, xếp lịch, rồi tự soát lại. */
export function DecisionTrace({ steps }: { steps: TraceStep[] }) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <details className="decision-trace" open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary aria-expanded={isOpen}>Máy đã xếp lịch này như thế nào?</summary>
      <ol className="decision-trace-steps">
        {steps.map((step, index) => {
          const Icon = ICONS[step.status];
          return (
            <li key={step.stage} className="decision-trace-step" data-status={step.status}>
              <span className="decision-trace-number" aria-hidden="true">{index + 1}</span>
              <div>
                <p className="decision-trace-label">
                  {step.label} <span className="decision-trace-status"><Icon size={14} aria-hidden="true" />{STATUS_TEXT[step.status]}</span>
                </p>
                <p className="decision-trace-detail">{step.detail}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
