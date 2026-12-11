import { useEffect, useRef, useState } from "react";
import { History, Trash2, UserCheck, X } from "lucide-react";

import type { ActivityEntry, ProjectMember } from "./types";

function formatLogTime(iso: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ActivityLogDialog({
  entries,
  members,
  currentActor,
  onChangeActor,
  onClear,
  onClose,
}: {
  entries: ActivityEntry[];
  members: ProjectMember[];
  currentActor: string;
  onChangeActor: (actor: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const modal = dialog.current;
    if (modal && !modal.open) modal.showModal();
  }, []);

  const query = filter.trim().toLocaleLowerCase("vi");
  const visible = query
    ? entries.filter((item) => `${item.actor} ${item.action}`.toLocaleLowerCase("vi").includes(query))
    : entries;

  return (
    <dialog ref={dialog} className="modal max-w-2xl" aria-labelledby="activity-log-title" onClose={onClose}>
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="activity-log-title" className="flex items-center gap-2 text-base font-bold text-[var(--ink)]">
              <History size={17} aria-hidden="true" /> Lịch sử thay đổi của nhóm ({entries.length})
            </h2>
            <p className="helper mt-0.5">
              Tự động ghi lại ai vừa thêm/sửa việc, kéo cột Kanban, chốt lịch hay bình luận — đi cùng file JSON và link chia sẻ online.
            </p>
          </div>
          <button type="button" className="button quiet icon-button" aria-label="Đóng lịch sử thay đổi" onClick={() => dialog.current?.close()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-[var(--line)] bg-[var(--inset)] p-3">
          <label className="field min-w-[180px] flex-1">
            <span className="flex items-center gap-1"><UserCheck size={13} aria-hidden="true" /> Bạn đang thao tác với tên</span>
            <select className="control mt-1 w-full text-xs" value={currentActor}
              onChange={(event) => onChangeActor(event.target.value)}>
              {currentActor && !members.some((m) => m.name === currentActor) && currentActor !== "Tôi" && (
                <option value={currentActor}>{currentActor}</option>
              )}
              {members.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
              <option value="Tôi">Tôi</option>
            </select>
          </label>
          <label className="field min-w-[200px] flex-1">
            Lọc nhật ký
            <input className="control mt-1 w-full text-xs" placeholder="Tìm theo tên thành viên hoặc hành động…"
              value={filter} onChange={(event) => setFilter(event.target.value)} />
          </label>
        </div>

        {visible.length === 0 ? (
          <p className="notice text-xs">
            {entries.length === 0
              ? "Chưa có thay đổi nào được ghi nhận. Khi bạn hoặc thành viên trong nhóm sửa việc, kéo Kanban hay chốt lịch, lịch sử sẽ hiện tại đây."
              : "Không có mục lịch sử nào khớp bộ lọc."}
          </p>
        ) : (
          <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1" aria-label="Danh sách lịch sử hoạt động">
            {visible.map((entry) => (
              <li key={entry.id} className="activity-log-row">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <strong className="text-xs text-[var(--ink)]">{entry.actor}</strong>
                  <time className="font-mono text-[11px] text-[var(--pencil)]">{formatLogTime(entry.created_at)}</time>
                </div>
                <p className="mt-0.5 text-xs text-[var(--ink)]">{entry.action}</p>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          {entries.length > 0 ? (
            confirmClear ? (
              <div className="flex items-center gap-2 text-xs">
                <span>Xóa toàn bộ nhật ký dự án này?</span>
                <button type="button" className="button text-xs text-rose-300" onClick={() => { onClear(); setConfirmClear(false); }}>
                  Xác nhận xóa
                </button>
                <button type="button" className="button text-xs" onClick={() => setConfirmClear(false)}>Hủy</button>
              </div>
            ) : (
              <button type="button" className="button quiet text-xs text-rose-300" onClick={() => setConfirmClear(true)}>
                <Trash2 size={13} aria-hidden="true" /> Xóa nhật ký
              </button>
            )
          ) : <span />}
          <button type="button" className="button primary" onClick={() => dialog.current?.close()}>Đóng</button>
        </div>
      </div>
    </dialog>
  );
}
