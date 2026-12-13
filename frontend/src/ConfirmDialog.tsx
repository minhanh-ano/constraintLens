import { useEffect, useRef } from "react";
import { AlertTriangle, X } from "lucide-react";

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
  onConfirm: () => void;
}

export function ConfirmDialog({
  dialog,
  onClose,
}: {
  dialog: ConfirmDialogState | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (dialog) {
      if (!el.open) el.showModal();
    } else if (el.open) {
      el.close();
    }
  }, [dialog]);

  if (!dialog) return null;

  const isDanger = dialog.tone === "danger";

  return (
    <dialog
      ref={ref}
      className="modal max-w-md"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full ${
                isDanger ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"
              }`}
              aria-hidden="true"
            >
              <AlertTriangle size={18} />
            </span>
            <h2 id="confirm-dialog-title" className="text-base font-bold text-[var(--ink)]">
              {dialog.title}
            </h2>
          </div>
          <button
            type="button"
            className="button quiet icon-button"
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <p id="confirm-dialog-message" className="text-sm leading-relaxed text-[var(--pencil)]">
          {dialog.message}
        </p>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
          <button type="button" className="button" onClick={onClose}>
            {dialog.cancelLabel ?? "Hủy"}
          </button>
          <button
            type="button"
            className={`button ${isDanger ? "danger" : "primary"}`}
            onClick={() => {
              const action = dialog.onConfirm;
              onClose();
              action();
            }}
          >
            {dialog.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
