import { useEffect, useRef, useState } from "react";
import { Bell, Check, Copy, LoaderCircle, Mail, Send, X } from "lucide-react";

import { formatReminderMessage, type ReminderItem } from "./reminders";
import type { ReminderSettings } from "./types";

export function ReminderDialog({
  projectName,
  hasAcceptedPlan,
  items,
  settings,
  onUpdateSettings,
  onSendWebhook,
  onClose,
}: {
  projectName: string;
  hasAcceptedPlan: boolean;
  items: ReminderItem[];
  settings: ReminderSettings;
  onUpdateSettings: (patch: Partial<ReminderSettings>) => void;
  onSendWebhook: (webhookUrl: string, message: string) => Promise<{ sent: boolean; detail: string }>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const [browserNote, setBrowserNote] = useState("");
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookStatus, setWebhookStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    const modal = dialog.current;
    if (modal && !modal.open) modal.showModal();
  }, []);

  const message = formatReminderMessage(projectName, items, settings.lead_days);
  const mailtoHref = `mailto:?subject=${encodeURIComponent(`[ConstraintLens] Nhắc việc dự án ${projectName}`)}&body=${encodeURIComponent(message)}`;

  async function toggleBrowserNotifications(enabled: boolean) {
    setBrowserNote("");
    if (!enabled) {
      onUpdateSettings({ browser_enabled: false });
      return;
    }
    if (typeof window === "undefined" || !("Notification" in window)) {
      setBrowserNote("Trình duyệt này chưa hỗ trợ thông báo đẩy. Bạn vẫn có thể xem chuông nhắc việc trên web hoặc sao chép gửi Zalo/Email.");
      return;
    }
    if (Notification.permission === "granted") {
      onUpdateSettings({ browser_enabled: true });
      setBrowserNote("Đã bật thông báo trình duyệt. Máy sẽ tự nhắc khi có việc sắp đến hạn.");
      return;
    }
    if (Notification.permission === "denied") {
      setBrowserNote("Trình duyệt đang chặn thông báo cho trang này. Hãy bật lại quyền Thông báo ở biểu tượng ổ khóa trên thanh địa chỉ.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        onUpdateSettings({ browser_enabled: true });
        setBrowserNote("Đã bật thông báo trình duyệt thành công!");
      } else {
        onUpdateSettings({ browser_enabled: false });
        setBrowserNote("Bạn chưa cấp quyền thông báo cho trình duyệt.");
      }
    } catch {
      setBrowserNote("Không xin được quyền thông báo trình duyệt.");
    }
  }

  function triggerTestNotification() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setBrowserNote("Trình duyệt không hỗ trợ Notification API.");
      return;
    }
    if (Notification.permission !== "granted") {
      void toggleBrowserNotifications(true);
      return;
    }
    const body = items.length > 0
      ? `${items[0].title}: ${items[0].detail}`
      : `Dự án "${projectName}" hiện chưa có việc nào sắp quá hạn trong ${settings.lead_days} ngày tới.`;
    new Notification(`Nhắc việc · ${projectName}`, { body });
    setBrowserNote("Đã gửi thử 1 thông báo lên góc màn hình trình duyệt.");
  }

  async function copyForZalo() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setBrowserNote("Trình duyệt chặn tự sao chép. Hãy chọn nội dung bên dưới rồi bấm Ctrl+C.");
    }
  }

  async function sendToDiscord() {
    const url = settings.discord_webhook_url.trim();
    if (!url) {
      setWebhookStatus({ tone: "error", text: "Hãy dán đường dẫn Discord Webhook trước khi gửi." });
      return;
    }
    setWebhookBusy(true);
    setWebhookStatus(null);
    try {
      const res = await onSendWebhook(url, message);
      setWebhookStatus({ tone: "success", text: res.detail });
    } catch (failure) {
      setWebhookStatus({
        tone: "error",
        text: failure instanceof Error ? failure.message : "Chưa gửi được sang Discord.",
      });
    } finally {
      setWebhookBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="modal max-w-2xl" aria-labelledby="reminder-dialog-title" onClose={onClose}>
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="reminder-dialog-title" className="flex items-center gap-2 text-base font-bold text-[var(--ink)]">
              <Bell size={17} aria-hidden="true" /> Nhắc việc tự động &amp; Thông báo nhóm
            </h2>
            <p className="helper mt-0.5">
              Tự quét các việc sắp bắt đầu, sắp đến hạn hoặc quá hạn theo lịch đã chốt để nhắc nhóm kịp thời.
            </p>
          </div>
          <button type="button" className="button quiet icon-button" aria-label="Đóng hộp thoại nhắc việc" onClick={() => dialog.current?.close()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="grid gap-3 rounded-lg border border-[var(--line)] bg-[var(--inset)] p-3 min-[560px]:grid-cols-2">
          <label className="field">Nhắc trước hạn
            <select className="control mt-1 w-full text-xs" value={settings.lead_days}
              onChange={(event) => onUpdateSettings({ lead_days: Number(event.target.value) || 2 })}>
              <option value={1}>Trước 1 ngày</option>
              <option value={2}>Trước 2 ngày (khuyên dùng)</option>
              <option value={3}>Trước 3 ngày</option>
              <option value={5}>Trước 5 ngày</option>
            </select>
          </label>
          <div className="flex flex-col justify-between gap-1.5">
            <span className="text-xs font-semibold text-[var(--ink)]">Thông báo trình duyệt</span>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs text-[var(--ink)]">
                <input type="checkbox" checked={settings.browser_enabled}
                  onChange={(event) => void toggleBrowserNotifications(event.target.checked)} />
                Tự báo khi mở web
              </label>
              <button type="button" className="button quiet text-xs" onClick={triggerTestNotification}>
                Thử thông báo
              </button>
            </div>
          </div>
        </div>
        {browserNote && <p className="notice text-xs" role="status">{browserNote}</p>}

        <section className="space-y-2" aria-label="Danh sách nhắc việc">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--pencil)]">
              Cần chú ý trong {settings.lead_days} ngày tới ({items.length})
            </h3>
          </div>
          {!hasAcceptedPlan ? (
            <p className="notice warning text-xs">
              Bạn chưa chốt lịch chính thức. Hãy bấm <strong>Tính lịch</strong> rồi <strong>Chấp nhận lịch</strong> để máy tự theo dõi ngày bắt đầu và hạn từng việc.
            </p>
          ) : items.length === 0 ? (
            <p className="notice success text-xs">
              Tuyệt vời! Không có công việc nào quá hạn hoặc sắp đến hạn trong {settings.lead_days} ngày tới.
            </p>
          ) : (
            <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {items.map((item) => (
                <li key={item.id} className={`reminder-item is-${item.kind}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-1">
                    <strong className="text-xs text-[var(--ink)]">{item.title}</strong>
                    <span className="badge">{item.assignees}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--pencil)]">{item.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-2 border-t border-[var(--line)] pt-3" aria-label="Gửi nhắc việc qua Zalo, Email, Discord">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--pencil)]">Gửi nhanh qua Zalo / Email / Discord</h3>
          <textarea readOnly rows={4} className="control w-full font-sans text-xs leading-relaxed" value={message} aria-label="Nội dung tin nhắn nhắc việc" />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button primary text-xs" onClick={() => void copyForZalo()}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copied ? "Đã chép tin nhắn ✓" : "Sao chép gửi Zalo / Chat"}
            </button>
            <a href={mailtoHref} className="button text-xs">
              <Mail size={14} aria-hidden="true" /> Mở Email gửi nhóm
            </a>
          </div>
          <div className="space-y-1.5 pt-1">
            <label className="field">Discord Webhook (tùy chọn — dán link webhook kênh Discord của nhóm)
              <div className="mt-1 flex flex-wrap gap-2">
                <input className="control min-w-[220px] flex-1 text-xs" maxLength={500}
                  placeholder="https://discord.com/api/webhooks/..."
                  value={settings.discord_webhook_url}
                  onChange={(event) => {
                    setWebhookStatus(null);
                    onUpdateSettings({ discord_webhook_url: event.target.value });
                  }} />
                <button type="button" className="button text-xs" disabled={webhookBusy || !settings.discord_webhook_url.trim()}
                  onClick={() => void sendToDiscord()}>
                  {webhookBusy ? <LoaderCircle size={14} className="busy-icon" aria-hidden="true" /> : <Send size={14} aria-hidden="true" />}
                  {webhookBusy ? "Đang gửi…" : "Gửi qua Discord"}
                </button>
              </div>
            </label>
            {webhookStatus && (
              <p className={`notice text-xs ${webhookStatus.tone === "success" ? "success" : "error"}`} role="status">
                {webhookStatus.text}
              </p>
            )}
          </div>
        </section>

        <div className="flex justify-end">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>Đóng</button>
        </div>
      </div>
    </dialog>
  );
}
