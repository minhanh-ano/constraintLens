import { useEffect, useRef, useState } from "react";
import { Check, Copy, LoaderCircle, Sparkles, X } from "lucide-react";
import type { WeeklyReportResponse } from "./types";

interface WeeklyReportDialogProps {
  projectName: string;
  onGenerate: (tone: "messenger" | "report") => Promise<WeeklyReportResponse>;
  onClose: () => void;
}

export function WeeklyReportDialog({ projectName, onGenerate, onClose }: WeeklyReportDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tone, setTone] = useState<"messenger" | "report">("messenger");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [report, setReport] = useState<WeeklyReportResponse | null>(null);
  const [draftText, setDraftText] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const modal = dialog.current;
    if (modal && !modal.open) modal.showModal();
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    setCopied(false);
    void onGenerate(tone)
      .then((res) => {
        if (!alive) return;
        setReport(res);
        setDraftText(res.markdown);
      })
      .catch((failure) => {
        if (!alive) return;
        setError(failure instanceof Error ? failure.message : "Chưa tạo được báo cáo. Hãy thử lại.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [tone, onGenerate]);

  async function copyReport() {
    if (!draftText.trim()) return;
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Trình duyệt không cho phép sao chép tự động. Bạn có thể bôi đen và Ctrl+C trực tiếp ở ô bên dưới.");
    }
  }

  return (
    <dialog ref={dialog} className="modal max-w-2xl" aria-labelledby="weekly-report-title" onClose={onClose}>
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="weekly-report-title" className="flex items-center gap-2 text-base font-bold text-[var(--ink)]">
              <Sparkles size={17} aria-hidden="true" /> Báo cáo gửi nhóm — {projectName}
            </h2>
            <p className="helper mt-0.5">
              Tổng hợp trực tiếp từ lịch CP-SAT hiện tại (không tự bịa ngày). Bạn có thể chỉnh sửa lại trước khi sao chép gửi nhóm.
            </p>
          </div>
          <button type="button" className="button quiet icon-button" aria-label="Đóng hộp thoại báo cáo" onClick={() => dialog.current?.close()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Chọn kiểu báo cáo">
          <button type="button" role="tab" aria-selected={tone === "messenger"}
            className={`button ${tone === "messenger" ? "primary" : ""}`}
            onClick={() => setTone("messenger")}>
            Tin nhắn nhóm gọn (Zalo / Messenger)
          </button>
          <button type="button" role="tab" aria-selected={tone === "report"}
            className={`button ${tone === "report" ? "primary" : ""}`}
            onClick={() => setTone("report")}>
            Báo cáo tuần chi tiết (Markdown)
          </button>
        </div>

        {loading && (
          <p className="notice flex items-center gap-2" role="status">
            <LoaderCircle size={15} className="busy-icon" aria-hidden="true" /> Đang tổng hợp báo cáo từ dữ kiện lịch hiện tại…
          </p>
        )}

        {error && <p className="notice error" role="alert">{error}</p>}

        {!loading && report && (
          <div className="space-y-3">
            {report.risks.length > 0 && (
              <div className="notice warning space-y-1">
                <p className="text-xs font-semibold">Điểm rủi ro nổi bật ({report.risks.length}):</p>
                <ul className="list-disc pl-4 text-xs space-y-0.5">
                  {report.risks.map((risk, idx) => <li key={idx}>{risk}</li>)}
                </ul>
              </div>
            )}

            <label className="field">
              Nội dung báo cáo (chỉnh sửa tự do trước khi gửi)
              <textarea
                className="control min-h-[220px] w-full font-sans text-xs leading-relaxed"
                value={draftText}
                onChange={(event) => { setDraftText(event.target.value); setCopied(false); }}
                aria-label="Nội dung báo cáo gửi nhóm"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="helper">
                Nguồn: {report.source === "gemini" ? "AI Gemini + dữ kiện CP-SAT" : "Tổng hợp trực tiếp từ dữ kiện CP-SAT"}
              </span>
              <div className="flex gap-2">
                <button type="button" className="button" onClick={() => dialog.current?.close()}>Đóng</button>
                <button type="button" className="button primary" onClick={() => void copyReport()} disabled={!draftText.trim()}>
                  {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copied ? "Đã sao chép ✓" : "Sao chép gửi nhóm"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
