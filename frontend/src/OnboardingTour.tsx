import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, CalendarOff, Check, FlaskConical, Sparkles, UsersRound, X } from "lucide-react";

export const TOUR_STORAGE_KEY = "constraintlens.tour.v1.seen";

interface TourStep {
  title: string;
  badge: string;
  body: string;
  tip: string;
  icon: typeof CalendarOff;
  actionLabel?: string;
  target?: "setup" | "board" | "timeline" | "whatif";
}

const TOUR_STEPS: TourStep[] = [
  {
    badge: "Bước 1 / 5",
    title: "Khai báo Kỹ năng & Ngày bận riêng",
    body: "Trong mục Thiết lập, bấm nút “Kỹ năng & ngày bận” ở từng thành viên để gắn vai trò (Frontend, Backend, Design…) và nhập lịch thi, ngày nghỉ phép. Khi tính lịch, máy tối ưu sẽ tự né sạch các ngày bận này.",
    tip: "Bạn cũng có thể tick “Nghỉ Thứ 7 và Chủ nhật” hoặc thêm ngày lễ chung ngay ở phần Lịch làm việc.",
    icon: CalendarOff,
    actionLabel: "Mở Thiết lập",
    target: "setup",
  },
  {
    badge: "Bước 2 / 5",
    title: "Chia nhiều người cho công việc khó",
    body: "Một việc lớn có thể cần 2–3 bạn cùng làm. Ngay trên thẻ Kanban (hoặc khi bấm sửa việc), bấm “+ Thêm người” để chọn thêm thành viên cùng thực hiện.",
    tip: "Máy tối ưu sẽ tự tìm khoảng ngày mà tất cả các bạn tham gia đều rảnh — không bao giờ xếp trùng 2 việc cùng lúc.",
    icon: UsersRound,
    actionLabel: "Xem Bảng việc",
    target: "board",
  },
  {
    badge: "Bước 3 / 5",
    title: "Để máy tự chia việc cân bằng",
    body: "Nếu nhóm chưa biết giao việc nào cho ai, hãy bấm “Tự động phân công” ở đầu trang Kế hoạch. Máy tối ưu sẽ chia việc đúng kỹ năng, né lịch bận và cân bằng số ngày làm giữa mọi người.",
    tip: "Với việc dài từ 6 ngày trở lên, hộp thoại sửa việc còn tự gợi ý để AI chia nhỏ giúp bạn.",
    icon: Sparkles,
    actionLabel: "Tới Kế hoạch",
    target: "board",
  },
  {
    badge: "Bước 4 / 5",
    title: "Xem lịch từng ngày theo từng thành viên",
    body: "Sau khi bấm Tính lịch → Chấp nhận lịch, mở tab Lịch để xem thẻ “Hiểu nhanh lịch này”, biểu đồ Gantt chi tiết từng ngày và bảng “Lịch từng ngày theo thành viên” để biết sáng nay ai làm việc gì.",
    tip: "Có thể bấm nút “Xuất” để tải thẳng lịch vào Google Calendar (.ics), Excel (.csv) hoặc nhờ AI viết tin nhắn gửi nhóm Zalo.",
    icon: CalendarDays,
    actionLabel: "Mở trang Lịch",
    target: "timeline",
  },
  {
    badge: "Bước 5 / 5",
    title: "Thử kịch bản “Nếu–Thì” & Cứu trễ hạn",
    body: "Mở tab “Thử kịch bản” để hỏi bằng tiếng Việt tự nhiên (VD: “Nếu thêm 1 bạn Backend thì xong sớm hơn mấy ngày?”). Nếu dự án bị trễ deadline, máy còn tự gợi ý 3 phương án cứu hạn để áp dụng bằng 1 chạm.",
    tip: "Đừng quên gắn link Figma/Docs, checklist nhỏ và bình luận ngay trong từng thẻ việc để cả nhóm làm việc hằng ngày!",
    icon: FlaskConical,
    actionLabel: "Mở Thử kịch bản",
    target: "whatif",
  },
];

export function markTourSeen(storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(TOUR_STORAGE_KEY, "1");
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage
  }
}

export function hasSeenTour(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(TOUR_STORAGE_KEY) === "1";
  } catch {
    return true;
  }
}

export function OnboardingTour({
  onJump,
  onClose,
}: {
  onJump?: (target: "setup" | "board" | "timeline" | "whatif") => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const step = TOUR_STEPS[stepIndex];
  const Icon = step.icon;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  useEffect(() => {
    const modal = dialog.current;
    if (modal && !modal.open) modal.showModal();
  }, []);

  function finish() {
    markTourSeen();
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog ref={dialog} className="modal tour-modal max-w-lg" aria-labelledby="tour-step-title" onClose={() => { markTourSeen(); onClose(); }}>
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="tour-step-icon" aria-hidden="true"><Icon size={18} /></span>
            <div>
              <span className="eyebrow">{step.badge} · Làm quen nhanh 30 giây</span>
              <h2 id="tour-step-title" className="text-base font-bold text-[var(--ink)]">{step.title}</h2>
            </div>
          </div>
          <button type="button" className="button quiet icon-button" aria-label="Bỏ qua hướng dẫn" onClick={finish}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="tour-progress-dots" role="tablist" aria-label="Các bước hướng dẫn">
          {TOUR_STEPS.map((item, idx) => (
            <button
              key={item.title}
              type="button"
              role="tab"
              aria-selected={idx === stepIndex}
              aria-label={`Bước ${idx + 1}: ${item.title}`}
              className={`tour-dot ${idx === stepIndex ? "is-active" : idx < stepIndex ? "is-done" : ""}`}
              onClick={() => setStepIndex(idx)}
            />
          ))}
        </div>

        <p className="text-sm leading-relaxed text-[var(--ink)]">{step.body}</p>

        <div className="tour-tip-box">
          <strong>Mẹo nhỏ:</strong> {step.tip}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          <button type="button" className="text-link" onClick={finish}>Bỏ qua</button>
          <div className="flex flex-wrap items-center gap-2">
            {step.target && onJump && (
              <button type="button" className="button quiet text-xs" onClick={() => { onJump(step.target!); finish(); }}>
                {step.actionLabel}
              </button>
            )}
            {stepIndex > 0 && (
              <button type="button" className="button text-xs" onClick={() => setStepIndex((i) => Math.max(0, i - 1))}>
                <ArrowLeft size={14} aria-hidden="true" /> Quay lại
              </button>
            )}
            {!isLast ? (
              <button type="button" className="button primary text-xs" onClick={() => setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}>
                Tiếp theo <ArrowRight size={14} aria-hidden="true" />
              </button>
            ) : (
              <button type="button" className="button primary text-xs" onClick={finish}>
                <Check size={14} aria-hidden="true" /> Bắt đầu dùng ngay
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
