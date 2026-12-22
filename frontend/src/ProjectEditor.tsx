import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CalendarOff, CheckSquare, ExternalLink, FileText, GripVertical, Link2, LoaderCircle, MessageSquare, Pencil, Plus, Sparkles, Tag, Trash2, UserPlus, UsersRound, X } from "lucide-react";
import { InkPeople } from "./inkIcons";
import { HelpButton } from "./ApplicationGuide";
import { formatAssignees, matchesMemberFilter, normalizeAssigneePatch, taskAssigneeIds } from "./assignees";
import { AvatarPicker } from "./AvatarPicker";
import { formatDate, parseDateInput } from "./calendar";
import type { EditableTask } from "./draft";
import { MemberFace, memberTone } from "./memberLook";
import type { ChecklistItem, DateRange, KanbanStatus, MemberAvatar, ProjectMember, SubtaskDraft, Task, TaskBreakdownRequest, TaskBreakdownResponse, TaskComment, TaskDurationSuggestion, TaskLink } from "./types";

const SKILL_PRESETS = ["Design", "Frontend", "Backend", "Testing", "QA", "DevOps"] as const;

const STATUSES: KanbanStatus[] = ["To Do", "Doing", "Done"];
const CATEGORY_TONES = ["blue", "violet", "teal", "amber", "pink", "indigo"] as const;
export const STATUS_LABELS: Record<KanbanStatus, string> = {
  "To Do": "Cần làm",
  Doing: "Đang làm",
  Done: "Xong",
};
// Mỗi thành viên có một màu giấy note riêng (xem memberLook.tsx); việc chưa ai nhận là giấy trắng.

export function taskCategory(task: Pick<Task, "category" | "kanban_stage">) {
  return task.category ?? task.kanban_stage;
}

function normalizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function linkShortLabel(link: TaskLink): string {
  if (link.title.trim()) return link.title.trim();
  try {
    const host = new URL(link.url).hostname.replace(/^www\./, "");
    return host || link.url;
  } catch {
    return link.url;
  }
}

function formatShortTimestamp(iso: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

interface MembersProps {
  members: ProjectMember[];
  tasks: Task[];
  onAdd: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  onUpdateMember?: (id: string, patch: Partial<ProjectMember>) => void;
  onAvatar?: (id: string, avatar: MemberAvatar) => void;
}

export function Members({ members, tasks, onAdd, onRename, onRemove, onUpdateMember, onAvatar }: MembersProps) {
  const [newName, setNewName] = useState("");
  const [memberError, setMemberError] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [styling, setStyling] = useState<string | null>(null);
  const [configuring, setConfiguring] = useState<string | null>(null);
  const [customSkill, setCustomSkill] = useState("");
  const [ptoStart, setPtoStart] = useState("");
  const [ptoEnd, setPtoEnd] = useState("");
  const [ptoNote, setPtoNote] = useState("");
  const [ptoError, setPtoError] = useState("");
  const assigned = tasks.filter((task) => removing !== null && taskAssigneeIds(task).includes(removing));
  const addInput = useRef<HTMLInputElement>(null);

  const hasDuplicateName = (candidate: string, ignoreId?: string) => {
    const normalized = candidate.trim().toLocaleLowerCase("vi");
    return members.some((member) => member.id !== ignoreId && member.name.trim().toLocaleLowerCase("vi") === normalized);
  };

  function toggleMemberSkill(member: ProjectMember, skill: string) {
    if (!onUpdateMember) return;
    const current = member.skills ?? [];
    const exists = current.some((s) => s.toLocaleLowerCase("vi") === skill.toLocaleLowerCase("vi"));
    const next = exists
      ? current.filter((s) => s.toLocaleLowerCase("vi") !== skill.toLocaleLowerCase("vi"))
      : [...current, skill];
    onUpdateMember(member.id, { skills: next });
  }

  function addCustomSkill(member: ProjectMember) {
    const trimmed = customSkill.trim();
    if (!trimmed || !onUpdateMember) return;
    const current = member.skills ?? [];
    if (!current.some((s) => s.toLocaleLowerCase("vi") === trimmed.toLocaleLowerCase("vi"))) {
      onUpdateMember(member.id, { skills: [...current, trimmed] });
    }
    setCustomSkill("");
  }

  function addPtoRange(member: ProjectMember) {
    if (!onUpdateMember) return;
    const startIso = parseDateInput(ptoStart);
    const endIso = parseDateInput(ptoEnd || ptoStart);
    if (!startIso) {
      setPtoError("Nhập ngày bắt đầu bận theo DD/MM/YYYY.");
      return;
    }
    if (!endIso) {
      setPtoError("Nhập ngày kết thúc bận theo DD/MM/YYYY.");
      return;
    }
    if (endIso < startIso) {
      setPtoError("Ngày kết thúc bận không được trước ngày bắt đầu.");
      return;
    }
    setPtoError("");
    const nextRange: DateRange = { start_date: startIso, end_date: endIso, note: ptoNote.trim() };
    onUpdateMember(member.id, { unavailable_ranges: [...(member.unavailable_ranges ?? []), nextRange] });
    setPtoStart("");
    setPtoEnd("");
    setPtoNote("");
  }

  function removePtoRange(member: ProjectMember, index: number) {
    if (!onUpdateMember) return;
    onUpdateMember(member.id, {
      unavailable_ranges: (member.unavailable_ranges ?? []).filter((_, idx) => idx !== index),
    });
  }

  return (
    <section aria-labelledby="members-heading" className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 id="members-heading" className="section-title"><InkPeople size={18} className="section-icon" /> Thành viên</h3>
        <span className="badge tabular-nums">{members.length}</span>
      </div>
      {members.length === 0 && <p className="text-xs text-zinc-400">Thêm tên các bạn trong nhóm, mỗi bạn sẽ có một màu giấy note riêng.</p>}
      {members.length > 0 && onAvatar && <p className="text-xs text-zinc-400">Bấm vào hình tròn cạnh tên để chọn màu note, emoji hoặc ảnh của bạn ấy.</p>}
      <ul className="member-list divide-y divide-zinc-800">
        {members.map((member) => (
          <li key={member.id} className="py-1.5 pr-1">
            {editing?.id === member.id ? (
              <form className="flex gap-1.5" onSubmit={(event) => {
                event.preventDefault();
                const trimmed = editing.name.trim();
                if (!trimmed) return;
                if (hasDuplicateName(trimmed, member.id)) {
                  setMemberError(`Tên "${trimmed}" đã có trong nhóm. Hãy đặt tên khác để dễ phân biệt.`);
                  return;
                }
                setMemberError("");
                onRename(member.id, trimmed);
                setEditing(null);
              }}>
                <input autoFocus required maxLength={80} aria-label="Tên hiển thị" className="control min-w-0 flex-1"
                  value={editing.name} onChange={(event) => { setMemberError(""); setEditing({ id: member.id, name: event.target.value }); }} />
                <button className="button" disabled={!editing.name.trim()}>Lưu</button>
                <button type="button" className="button" onClick={() => { setMemberError(""); setEditing(null); }}>Hủy</button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex min-w-[160px] flex-1 items-center gap-2">
                  {onAvatar ? (
                    <button type="button" className="avatar-button" aria-label={`Đổi màu và hình đại diện của ${member.name}`} title="Đổi màu, hình đại diện"
                      aria-expanded={styling === member.id} onClick={() => { setRemoving(null); setConfiguring(null); setStyling(styling === member.id ? null : member.id); }}>
                      <MemberFace member={member} members={members} />
                    </button>
                  ) : <MemberFace member={member} members={members} />}
                  <div className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium">{member.name}</span>
                    {((member.skills?.length ?? 0) > 0 || (member.unavailable_ranges?.length ?? 0) > 0) && (
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {(member.skills ?? []).map((skill) => <span key={skill} className="badge badge-accent">{skill}</span>)}
                        {(member.unavailable_ranges?.length ?? 0) > 0 && (
                          <span className="badge badge-warning">{member.unavailable_ranges!.length} lịch bận</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  {onUpdateMember && (
                    <button type="button" className="button quiet member-config-btn"
                      aria-label={`Kỹ năng và ngày bận của ${member.name}`}
                      aria-expanded={configuring === member.id}
                      title="Chỉnh kỹ năng và ngày bận riêng để máy tự né"
                      onClick={() => {
                        setRemoving(null);
                        setStyling(null);
                        setPtoError("");
                        setConfiguring((current) => current === member.id ? null : member.id);
                      }}>
                      <CalendarOff size={13} aria-hidden="true" /> Kỹ năng &amp; ngày bận
                    </button>
                  )}
                  <button className="button quiet icon-button" aria-label={`Đổi tên ${member.name}`} title="Đổi tên"
                    onClick={() => { setRemoving(null); setStyling(null); setConfiguring(null); setEditing(member); }}><Pencil size={14} aria-hidden="true" /></button>
                  <button className="button quiet icon-button" aria-label={`Xóa thành viên ${member.name}`} title="Xóa thành viên"
                    onClick={() => { setStyling(null); setConfiguring(null); setRemoving(member.id); }}><Trash2 size={14} aria-hidden="true" /></button>
                </div>
              </div>
            )}
            {configuring === member.id && onUpdateMember && (
              <div className="member-config-panel" role="region" aria-label={`Cấu hình kỹ năng và ngày bận cho ${member.name}`}>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[var(--ink)]"><Tag size={12} className="mr-1 inline" aria-hidden="true" />Kỹ năng / Vai trò</p>
                  <div className="flex flex-wrap gap-1">
                    {SKILL_PRESETS.map((skill) => {
                      const active = (member.skills ?? []).some((s) => s.toLocaleLowerCase("vi") === skill.toLocaleLowerCase("vi"));
                      return (
                        <button key={skill} type="button" className="filter-chip" aria-pressed={active}
                          onClick={() => toggleMemberSkill(member, skill)}>{skill}</button>
                      );
                    })}
                    {(member.skills ?? []).filter((s) => !SKILL_PRESETS.some((p) => p.toLocaleLowerCase("vi") === s.toLocaleLowerCase("vi"))).map((skill) => (
                      <button key={skill} type="button" className="filter-chip" aria-pressed={true}
                        onClick={() => toggleMemberSkill(member, skill)}>{skill} ×</button>
                    ))}
                  </div>
                  <div className="flex gap-1.5">
                    <input className="control min-w-0 flex-1" maxLength={40} placeholder="Thêm kỹ năng khác (VD: Mobile)"
                      aria-label={`Thêm kỹ năng cho ${member.name}`} value={customSkill}
                      onChange={(event) => setCustomSkill(event.target.value)}
                      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomSkill(member); } }} />
                    <button type="button" className="button" disabled={!customSkill.trim()} onClick={() => addCustomSkill(member)}>Thêm</button>
                  </div>
                </div>
                <div className="space-y-1.5 border-t border-[var(--line)] pt-2">
                  <p className="text-xs font-semibold text-[var(--ink)]"><CalendarOff size={12} className="mr-1 inline" aria-hidden="true" />Ngày bận riêng (máy tự né)</p>
                  {(member.unavailable_ranges ?? []).length > 0 && (
                    <ul className="space-y-1">
                      {(member.unavailable_ranges ?? []).map((rng, idx) => (
                        <li key={`${rng.start_date}-${rng.end_date}-${idx}`} className="flex items-center justify-between gap-2 rounded bg-[var(--inset)] px-2 py-1 text-xs">
                          <span>
                            {formatDate(rng.start_date)}{rng.end_date !== rng.start_date ? ` – ${formatDate(rng.end_date)}` : ""}
                            {rng.note ? ` · ${rng.note}` : ""}
                          </span>
                          <button type="button" className="text-link text-rose-300" aria-label={`Xóa lịch bận ${idx + 1}`}
                            onClick={() => removePtoRange(member, idx)}>Xóa</button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    <input className="control" placeholder="Từ DD/MM/YYYY" aria-label={`Ngày bắt đầu bận của ${member.name}`}
                      value={ptoStart} onChange={(event) => { setPtoError(""); setPtoStart(event.target.value); }} />
                    <input className="control" placeholder="Đến DD/MM/YYYY" aria-label={`Ngày kết thúc bận của ${member.name}`}
                      value={ptoEnd} onChange={(event) => { setPtoError(""); setPtoEnd(event.target.value); }} />
                  </div>
                  <div className="flex gap-1.5">
                    <input className="control min-w-0 flex-1" maxLength={60} placeholder="Lý do (VD: Bận thi)"
                      aria-label={`Lý do bận của ${member.name}`} value={ptoNote}
                      onChange={(event) => setPtoNote(event.target.value)} />
                    <button type="button" className="button" disabled={!ptoStart.trim()} onClick={() => addPtoRange(member)}>Thêm ngày bận</button>
                  </div>
                  {ptoError && <p className="date-error" role="alert">{ptoError}</p>}
                </div>
              </div>
            )}
            {styling === member.id && onAvatar && (
              <AvatarPicker member={member} members={members} onChange={(avatar) => onAvatar(member.id, avatar)} onClose={() => setStyling(null)} />
            )}
            {removing === member.id && (
              <div className="notice mt-2">
                {assigned.length > 0 ? (
                  <p role="alert">
                    Đổi người phụ trách hoặc bỏ phân công cho {assigned.map((task) => task.id).join(", ")} trong bảng công việc trước khi xóa {member.name}.
                  </p>
                ) : <p>Xóa {member.name} khỏi dự án?</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {assigned.length === 0 && (
                    <button className="button text-rose-300" onClick={() => { onRemove(member.id); setRemoving(null); addInput.current?.focus(); }}>Xác nhận xóa</button>
                  )}
                  <button className="button" onClick={() => setRemoving(null)}>{assigned.length ? "Đóng" : "Hủy"}</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <form className="flex gap-2" onSubmit={(event) => {
        event.preventDefault();
        const trimmed = newName.trim();
        if (!trimmed) return;
        if (hasDuplicateName(trimmed)) {
          setMemberError(`Tên "${trimmed}" đã có trong nhóm. Hãy đặt tên khác để dễ phân biệt.`);
          return;
        }
        setMemberError("");
        onAdd(trimmed);
        setNewName("");
      }}>
        <input ref={addInput} maxLength={80} aria-label="Tên thành viên mới" placeholder="Tên thành viên" value={newName}
          onChange={(event) => { setMemberError(""); setNewName(event.target.value); }} className="control min-w-0 flex-1" />
        <button className="button" disabled={!newName.trim()}><Plus size={14} aria-hidden="true" /> Thêm</button>
      </form>
      {memberError && <p className="date-error" role="alert">{memberError}</p>}
    </section>
  );
}

function AssigneeSelect({ members, task, onChange, disabled }: {
  members: ProjectMember[];
  task: Pick<Task, "id" | "assignee_id">;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}) {
  const assigneeId = task.assignee_id;
  const missing = assigneeId != null && !members.some((member) => member.id === assigneeId);
  return (
    <select className={`control w-full ${missing || !task.assignee_id ? "text-amber-300" : ""}`}
      aria-label={`Người phụ trách ${task.id}`} value={task.assignee_id ?? ""} disabled={disabled}
      onChange={(event) => onChange(event.target.value || null)}>
      <option value="">Chưa phân công</option>
      {missing && <option value={assigneeId}>Thành viên không hợp lệ</option>}
      {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
    </select>
  );
}

function StatusSelect({ task, onChange, disabled }: { task: Pick<Task, "id" | "status">; onChange: (status: KanbanStatus) => void; disabled?: boolean }) {
  return (
    <select className="control w-full" aria-label={`Trạng thái ${task.id}`} value={task.status ?? "To Do"} disabled={disabled}
      onChange={(event) => onChange(event.target.value as KanbanStatus)}>
      {STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
    </select>
  );
}

interface TaskListProps {
  tasks: Task[];
  members: ProjectMember[];
  lockedTasks: ReadonlySet<string>;
  onEdit: (index: number) => void;
}

export function Kanban({ tasks, members, lockedTasks, onEdit, onMove, onAssign, onAdd, onRemove, canRemove, searchQuery = "", pinned, remainingDurations, memberFilter = "", criticalOnly = false }: TaskListProps & {
  pinned?: ReadonlySet<string>;
  remainingDurations?: ReadonlyMap<string, number>;
  memberFilter?: string;
  criticalOnly?: boolean;
  onMove: (index: number, status: KanbanStatus) => void;
  onAssign?: (index: number, memberId: string | null) => void;
  searchQuery?: string;
  onAdd?: (status: KanbanStatus) => void;
  onRemove?: (index: number) => void;
  canRemove?: (index: number) => boolean;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [justDone, setJustDone] = useState<string | null>(null);
  const [over, setOver] = useState<KanbanStatus | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [moveNotice, setMoveNotice] = useState("");
  const board = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<number | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<{ index: number; x: number; y: number; anchor: HTMLElement; confirmDelete: boolean } | null>(null);
  const [confirmDeleteIndex, setConfirmDeleteIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const closeOutside = (event: PointerEvent) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) setContextMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setContextMenu(null);
      contextMenu.anchor.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [contextMenu]);

  useEffect(() => {
    contextMenuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [contextMenu]);

  useEffect(() => {
    if (restoreFocus.current !== null) {
      board.current?.querySelector<HTMLSelectElement>(`[data-status-index="${restoreFocus.current}"] select`)?.focus();
      restoreFocus.current = null;
    }
  }, [tasks]);

  function unfinishedPrerequisites(task: Task) {
    return task.dependencies
      .map((id) => tasks.find((item) => item.id === id))
      .filter((item): item is Task => !!item && (item.status ?? "To Do") !== "Done");
  }

  function activeDependents(task: Task) {
    return tasks.filter((item) => item.id !== task.id && item.dependencies.includes(task.id) && (item.status ?? "To Do") !== "To Do");
  }

  function move(index: number, status: KanbanStatus, enforceFromSnapshot = false) {
    const task = tasks[index];
    if (lockedTasks.has(task.id) || (task.status ?? "To Do") === status) return;
    if (enforceFromSnapshot && status !== "To Do") {
      const blocking = unfinishedPrerequisites(task);
      if (blocking.length > 0) {
        const message = `Chưa thể chuyển "${task.name || task.id}" sang ${STATUS_LABELS[status]} vì cần làm xong ${blocking.map((item) => item.name || item.id).join(", ")} trước.`;
        setMoveNotice(message);
        setAnnouncement(message);
        return;
      }
    }
    if (enforceFromSnapshot && (task.status ?? "To Do") === "Done" && status !== "Done") {
      const blockingDependents = activeDependents(task);
      if (blockingDependents.length > 0) {
        const message = `Chưa thể chuyển ngược "${task.name || task.id}" sang ${STATUS_LABELS[status]} vì ${blockingDependents.map((item) => item.name || item.id).join(", ")} phụ thuộc vào nó đã bắt đầu hoặc hoàn thành.`;
        setMoveNotice(message);
        setAnnouncement(message);
        return;
      }
    }
    setMoveNotice("");
    onMove(index, status);
    setJustDone(status === "Done" ? task.id : null);
    setAnnouncement(`${task.id} đã chuyển sang ${STATUS_LABELS[status]}.`);
  }

  const query = searchQuery.trim().toLocaleLowerCase("vi");

  return (
    <>
      <p className="sr-only" role="status">{announcement}</p>
      {moveNotice && (
        <div className="notice warning mb-2 flex items-center justify-between gap-2" role="alert">
          <span>{moveNotice}</span>
          <button type="button" className="text-link shrink-0" onClick={() => setMoveNotice("")}>Đóng</button>
        </div>
      )}
      <p className="helper min-[760px]:hidden">Kéo xuống để xem cột Đang làm và Xong.</p>
      <div ref={board} className="overflow-x-auto pb-1" role="region" aria-label="Các cột Kanban" tabIndex={0}>
        <div className="kanban-columns">
          {STATUSES.map((status) => {
            const columnTasks = tasks.map((task, index) => ({ task, index }))
              .filter(({ task }) => {
                if ((task.status ?? "To Do") !== status) return false;
                if (!matchesMemberFilter(task, memberFilter)) return false;
                if (!query) return true;
                const memberMap = new Map(members.map((m) => [m.id, m.name]));
                const names = formatAssignees(taskAssigneeIds(task), memberMap, "");
                return `${task.id} ${task.name} ${taskCategory(task)} ${names}`.toLocaleLowerCase("vi").includes(query);
              });
            return (
              <section key={status} aria-label={STATUS_LABELS[status]} data-status={status}
                className={`kanban-column ${over === status ? "is-over" : ""}`}
                onDragOver={(event) => {
                  if (dragging === null) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setOver(status);
                }}
                onDragLeave={(event) => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragging !== null) move(dragging, status, true);
                  setDragging(null);
                  setOver(null);
                }}>
                <div className="kanban-column-head">
                  <h4 className="kanban-column-label">{STATUS_LABELS[status]}</h4>
                  <span className="kanban-column-count tabular-nums" aria-label={`${columnTasks.length} việc`}>{columnTasks.length}</span>
                </div>
                {columnTasks.length === 0 && (
                  <p className="empty-state">{query || memberFilter ? "Không tìm thấy công việc phù hợp" : "Chưa có công việc"}</p>
                )}
                <ul className="space-y-2">
                  {columnTasks.map(({ task, index }) => {
                    const assignedIds = taskAssigneeIds(task);
                    const memberMap = new Map(members.map((m) => [m.id, m.name]));
                    const member = members.find((item) => item.id === assignedIds[0]);
                    const isMultiAssignee = assignedIds.length > 1;
                    const assigneeSummary = formatAssignees(assignedIds, memberMap);
                    const locked = lockedTasks.has(task.id);
                    const tone = memberTone(member, members);
                    const blockingPrerequisites = unfinishedPrerequisites(task);
                    const waitingOnPrerequisite = blockingPrerequisites.length > 0;
                    const blockingDependents = (task.status ?? "To Do") === "Done" ? activeDependents(task) : [];
                    const lockedByDependents = blockingDependents.length > 0;
                    const remainingDays = (task.status ?? "To Do") === "Doing" ? remainingDurations?.get(task.id) : undefined;
                    const durationText = remainingDays !== undefined && remainingDays !== task.duration
                      ? `Còn ${remainingDays} ngày (gốc ${task.duration} ngày)`
                      : `${task.duration} ngày`;
                    const isDimmed = criticalOnly && !pinned?.has(task.id);
                    return (
                      <li key={`${task.id}-${index}`} data-status={task.status ?? "To Do"} data-note-tone={tone} className={`kanban-card ${dragging === index ? "is-dragging" : ""} ${locked ? "" : "is-draggable"} ${pinned?.has(task.id) ? "has-pin" : ""} ${justDone === task.id ? "is-just-done" : ""} ${isDimmed ? "is-dimmed" : ""}`}
                        draggable={!locked} title={locked ? undefined : "Kéo tờ giấy sang cột khác"}
                        onDragStart={(event) => {
                          if ((event.target as HTMLElement).closest("select, input")) { event.preventDefault(); return; }
                          event.dataTransfer.setData("text/plain", task.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDragging(index);
                        }}
                        onDragEnd={() => { setDragging(null); setOver(null); }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setContextMenu({ index, x: Math.min(event.clientX, window.innerWidth - 256),
                            y: Math.min(event.clientY, window.innerHeight - 310),
                            anchor: event.currentTarget.querySelector<HTMLElement>("button") ?? event.currentTarget,
                            confirmDelete: false });
                        }}>
                        <div className="flex items-start gap-1.5">
                          {!locked && <GripVertical size={15} className="kanban-grip" aria-hidden="true" />}
                          {locked ? <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug">{task.name}</span>
                            : <button type="button" className="min-w-0 flex-1 break-words rounded text-left text-sm font-semibold leading-snug hover:text-[var(--accent)]"
                              onClick={() => onEdit(index)} aria-label={`Sửa công việc ${task.id} trên Kanban: ${task.name}`}>{task.name}</button>}
                          {!locked && onRemove && (!canRemove || canRemove(index)) && (
                            <button type="button" className="kanban-card-delete"
                              aria-label={`Xóa công việc ${task.id}: ${task.name}`} title="Xóa công việc"
                              onClick={(event) => {
                                event.stopPropagation();
                                setConfirmDeleteIndex((current) => current === index ? null : index);
                              }}>
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          )}
                          <span className="sr-only">{task.id}</span>
                        </div>
                        <p className="kanban-card-meta">{durationText}{task.dependencies.length > 0 &&
                          `, sau ${task.dependencies.map((id) => tasks.find((item) => item.id === id)?.name ?? id).join(" và ")}`}</p>
                        {((task.checklist?.length ?? 0) > 0 || (task.links?.length ?? 0) > 0 || (task.comments?.length ?? 0) > 0 || Boolean(task.notes?.trim())) && (
                          <div className="kanban-card-extras">
                            {(task.checklist?.length ?? 0) > 0 && (() => {
                              const doneItems = task.checklist!.filter((c) => c.done).length;
                              const totalItems = task.checklist!.length;
                              return (
                                <button type="button" className={`kanban-extra-chip ${doneItems === totalItems ? "is-complete" : ""}`}
                                  onClick={() => !locked && onEdit(index)} title={`Checklist: ${doneItems}/${totalItems} mục đã xong`}>
                                  <CheckSquare size={11} aria-hidden="true" /> {doneItems}/{totalItems}
                                </button>
                              );
                            })()}
                            {(task.links ?? []).slice(0, 2).map((link, linkIdx) => (
                              <a key={`${link.url}-${linkIdx}`} href={link.url} target="_blank" rel="noopener noreferrer"
                                className="kanban-extra-chip is-link" title={`Mở tài liệu: ${link.url}`}
                                onClick={(event) => event.stopPropagation()}>
                                <Link2 size={11} aria-hidden="true" /> {linkShortLabel(link)}
                              </a>
                            ))}
                            {(task.links?.length ?? 0) > 2 && (
                              <button type="button" className="kanban-extra-chip" onClick={() => !locked && onEdit(index)}>
                                +{task.links!.length - 2} link
                              </button>
                            )}
                            {(task.comments?.length ?? 0) > 0 && (
                              <button type="button" className="kanban-extra-chip" onClick={() => !locked && onEdit(index)}
                                title={`${task.comments!.length} bình luận`}>
                                <MessageSquare size={11} aria-hidden="true" /> {task.comments!.length}
                              </button>
                            )}
                            {Boolean(task.notes?.trim()) && (
                              <button type="button" className="kanban-extra-chip" onClick={() => !locked && onEdit(index)}
                                title="Có ghi chú chi tiết">
                                <FileText size={11} aria-hidden="true" /> Ghi chú
                              </button>
                            )}
                          </div>
                        )}
                        {confirmDeleteIndex === index && onRemove && (() => {
                          const dependents = tasks.filter((item) => item.id !== task.id && item.dependencies.includes(task.id));
                          return (
                            <div className="kanban-delete-confirm" role="alert">
                              <p>
                                Xóa <strong>{task.name || task.id}</strong>?
                                {dependents.length > 0 && ` Sẽ tự gỡ phụ thuộc khỏi ${dependents.map((item) => item.name || item.id).join(", ")}.`}
                              </p>
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                <button type="button" className="button text-rose-300" onClick={() => {
                                  setConfirmDeleteIndex(null);
                                  onRemove(index);
                                  setAnnouncement(`Đã xóa công việc ${task.id}.`);
                                }}>Xác nhận xóa</button>
                                <button type="button" className="button" onClick={() => setConfirmDeleteIndex(null)}>Hủy</button>
                              </div>
                            </div>
                          );
                        })()}
                        <div className="kanban-card-footer" data-status-index={index}>
                          {isMultiAssignee ? (
                            !locked ? (
                              <button type="button" className="kanban-assignee has-assignee is-multi"
                                onClick={() => onEdit(index)}
                                title={`Cùng thực hiện (${assignedIds.length} người): ${assigneeSummary}. Bấm để sửa người làm.`}>
                                <span className="avatar" aria-hidden="true"><UsersRound size={12} /></span>
                                <span className="kanban-assignee-name">{assigneeSummary}</span>
                              </button>
                            ) : (
                              <span className="kanban-assignee has-assignee is-multi" title={assigneeSummary}>
                                <span className="avatar" aria-hidden="true"><UsersRound size={12} /></span>
                                <span className="kanban-assignee-name">{assigneeSummary}</span>
                              </span>
                            )
                          ) : onAssign && !locked ? (
                            <div className="kanban-assignee-group">
                              <label className={`kanban-assignee ${member ? "has-assignee" : "is-unassigned"}`}>
                                <MemberFace member={member} members={members} />
                                <select className="kanban-assignee-select" aria-label={`Người phụ trách ${task.id}`} value={task.assignee_id ?? ""}
                                  onChange={(event) => onAssign(index, event.target.value || null)}>
                                  <option value="">Chưa phân công</option>
                                  {members.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                                </select>
                              </label>
                              {members.length > 1 && (
                                <button type="button" className="kanban-add-member-btn"
                                  aria-label={`Thêm người cùng làm ${task.id}`}
                                  title="Gán thêm người cùng làm việc khó này"
                                  onClick={() => onEdit(index)}>
                                  <UserPlus size={11} aria-hidden="true" /> + Thêm người
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className={`kanban-assignee ${member ? "has-assignee" : "is-unassigned"}`}>
                              <MemberFace member={member} members={members} />
                              <span className="kanban-assignee-name">{member?.name ?? (task.assignee_id == null ? "Chưa phân công" : "Thành viên không hợp lệ")}</span>
                            </span>
                          )}
                          {task.status === "Done" ? <span className="kanban-status-tag is-done">✓ Xong</span>
                            : !locked && waitingOnPrerequisite
                              ? <span className="kanban-waiting" title={`Cần làm xong ${blockingPrerequisites.map((item) => item.name || item.id).join(", ")} trước`}>Chờ việc trước</span>
                            : !locked && <button type="button" className={`kanban-quick-move ${status === "Doing" ? "is-finish" : ""}`}
                              aria-label={`${status === "Doing" ? "Đánh dấu xong" : "Bắt đầu làm"} ${task.id}: ${task.name}`}
                              onClick={() => move(index, status === "Doing" ? "Done" : "Doing", true)}>
                              {status === "Doing" ? "Xong rồi ✓" : "Bắt đầu làm"}
                            </button>}
                          {locked ? <span className="badge badge-success">Đã xác nhận</span> : (
                            <select className="control move-select" aria-label={`Di chuyển ${task.id}: ${task.name}`}
                              title={waitingOnPrerequisite
                                ? `Cần làm xong ${blockingPrerequisites.map((item) => item.name || item.id).join(", ")} trước`
                                : lockedByDependents
                                  ? `Không thể chuyển ngược vì ${blockingDependents.map((item) => item.name || item.id).join(", ")} đã bắt đầu hoặc hoàn thành`
                                  : undefined}
                              value="" onChange={(event) => {
                                restoreFocus.current = index;
                                move(index, event.target.value as KanbanStatus);
                              }}>
                              <option value="" disabled>Dời cột</option>
                              {STATUSES.filter((option) => option !== status).map((option) => {
                                const blockedForward = waitingOnPrerequisite && option !== "To Do";
                                const blockedReverse = lockedByDependents && option !== "Done";
                                const disabledOption = blockedForward || blockedReverse;
                                return <option key={option} value={option} disabled={disabledOption}>
                                  {blockedForward ? `${STATUS_LABELS[option]} (chờ việc trước)`
                                    : blockedReverse ? `${STATUS_LABELS[option]} (có việc sau đang chạy)`
                                      : STATUS_LABELS[option]}
                                </option>;
                              })}
                            </select>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {onAdd && (
                  <button type="button" className="kanban-add-card" onClick={() => onAdd(status)}>
                    <Plus size={15} aria-hidden="true" /> Thêm công việc
                  </button>
                )}
              </section>
            );
          })}
        </div>
      </div>
      {contextMenu && (() => {
        const task = tasks[contextMenu.index];
        if (!task) return null;
        const memberMap = new Map(members.map((m) => [m.id, m.name]));
        const assigneeText = formatAssignees(taskAssigneeIds(task), memberMap);
        const prerequisiteNames = task.dependencies.map((id) => {
          const prerequisite = tasks.find((item) => item.id === id);
          return prerequisite ? `${id}: ${prerequisite.name}` : id;
        });
        const dependents = tasks.filter((item) => item.id !== task.id && item.dependencies.includes(task.id));
        const deletable = canRemove?.(contextMenu.index) ?? false;
        const editable = !lockedTasks.has(task.id);
        return <div ref={contextMenuRef} role="menu" aria-label={`Thao tác với ${task.name}`} className="task-context-menu"
          style={{ left: Math.max(8, contextMenu.x), top: Math.max(8, contextMenu.y) }}
          onKeyDown={(event) => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const items = [...(contextMenuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? [])];
            const current = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
              : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
          }}>
          <div className="task-context-summary">
            <div className="task-context-title"><strong>{task.name}</strong><span>{task.id}</span></div>
            {!contextMenu.confirmDelete ? <>
              <dl>
                <div><dt>Trạng thái</dt><dd>{task.status ?? "To Do"}</dd></div>
                <div><dt>Nhóm</dt><dd>{taskCategory(task)}</dd></div>
                <div><dt>Thời lượng</dt><dd>{task.duration} ngày</dd></div>
                <div><dt>Phụ trách</dt><dd>{assigneeText}</dd></div>
                <div><dt>Tiên quyết</dt><dd>{prerequisiteNames.length ? prerequisiteNames.join(", ") : "Không có"}</dd></div>
              </dl>
              <div className="task-context-actions">
                {editable && <button type="button" role="menuitem" onClick={() => { setContextMenu(null); onEdit(contextMenu.index); }}><Pencil size={14} aria-hidden="true" /> Chỉnh sửa công việc</button>}
                {onRemove && <button type="button" role="menuitem" className="task-context-delete" disabled={!deletable}
                  onClick={() => setContextMenu({ ...contextMenu, confirmDelete: true })}>
                  <Trash2 size={14} aria-hidden="true" /> Xóa công việc
                </button>}
                {!deletable && onRemove && <p className="task-context-note">Việc đã bắt đầu hoặc đã báo tiến độ thì không xóa được, để lịch sử nhóm không bị mất.</p>}
              </div>
            </> : <div className="task-context-confirm" role="alert">
              <p>Xóa công việc này? {dependents.length > 0 && `Các việc ${dependents.map((item) => item.id).join(", ")} sẽ mất liên kết tiên quyết với ${task.id}.`}</p>
              <div>
                <button type="button" role="menuitem" onClick={() => setContextMenu({ ...contextMenu, confirmDelete: false })}>Giữ lại</button>
                <button type="button" role="menuitem" className="task-context-delete" onClick={() => {
                  setContextMenu(null);
                  onRemove?.(contextMenu.index);
                }}>Xóa công việc</button>
              </div>
            </div>}
          </div>
        </div>;
      })()}
    </>
  );
}

export function TaskTable({ tasks, members, lockedTasks, onEdit, onAssign, onAdd, onRemove, canRemove, memberFilter = "", criticalOnly = false, pinned }: TaskListProps & {
  onAssign: (index: number, assignee: string | null) => void;
  onAdd: () => void;
  onRemove?: (index: number) => void;
  canRemove?: (index: number) => boolean;
  memberFilter?: string;
  criticalOnly?: boolean;
  pinned?: ReadonlySet<string>;
}) {
  const [confirmDeleteIndex, setConfirmDeleteIndex] = useState<number | null>(null);
  const visibleTasks = tasks.map((task, index) => ({ task, index })).filter(({ task }) => matchesMemberFilter(task, memberFilter));
  const memberById = new Map(members.map((m) => [m.id, m.name]));
  return (
    <div className="panel overflow-hidden">
      <div className="relative overflow-x-auto" role="region" aria-label="Bảng công việc" tabIndex={0}>
        <table className="data-table w-full min-w-[680px] table-fixed text-left">
          <thead className="table-head border-b border-zinc-800">
            <tr>
              <th scope="col" className="px-3 py-2.5">Công việc</th>
              <th scope="col" className="w-[13%] px-3 py-2.5">Nhóm</th>
              <th scope="col" className="w-20 px-3 py-2.5" title="Ước tính ban đầu">Số ngày</th>
              <th scope="col" className="w-[17%] px-3 py-2.5">Tiên quyết</th>
              <th scope="col" className="w-[25%] px-3 py-2.5">Người phụ trách</th>
              <th scope="col" className="w-24 px-3 py-2.5">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {visibleTasks.map(({ task, index }) => {
              const locked = lockedTasks.has(task.id);
              const removable = !locked && !!onRemove && (!canRemove || canRemove(index));
              const dependents = confirmDeleteIndex === index
                ? tasks.filter((item) => item.id !== task.id && item.dependencies.includes(task.id))
                : [];
              const isDimmed = criticalOnly && !pinned?.has(task.id);
              return (
              <tr key={`${task.id}-${index}`} className={`hover:bg-white/[0.025] ${isDimmed ? "is-dimmed" : ""}`}>
                <td className="px-3 py-2">
                  <div className="flex items-baseline gap-2">
                    <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-zinc-400" title={task.id}>{task.id}</span>
                    <span className="min-w-0 break-words font-medium">{task.name}</span>
                  </div>
                  {((task.checklist?.length ?? 0) > 0 || (task.links?.length ?? 0) > 0 || (task.comments?.length ?? 0) > 0) && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                      {(task.checklist?.length ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5"><CheckSquare size={11} aria-hidden="true" /> {task.checklist!.filter((c) => c.done).length}/{task.checklist!.length}</span>
                      )}
                      {(task.links?.length ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5"><Link2 size={11} aria-hidden="true" /> {task.links!.length} link</span>
                      )}
                      {(task.comments?.length ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5"><MessageSquare size={11} aria-hidden="true" /> {task.comments!.length}</span>
                      )}
                    </div>
                  )}
                  {locked ? <span className="helper">Đã xác nhận</span> : (
                    <div className="mt-1 flex flex-wrap items-center gap-3">
                      <button type="button" className="text-link" onClick={() => onEdit(index)}
                        aria-label={`Chỉnh sửa ${task.id}: ${task.name}`}>Chỉnh sửa</button>
                      {removable && (
                        <button type="button" className="text-link text-rose-300"
                          aria-label={`Xóa công việc ${task.id}: ${task.name}`}
                          onClick={() => setConfirmDeleteIndex((current) => current === index ? null : index)}>
                          Xóa
                        </button>
                      )}
                    </div>
                  )}
                  {confirmDeleteIndex === index && removable && onRemove && (
                    <div className="notice mt-2" role="alert">
                      <p>
                        Xóa <strong>{task.name || task.id}</strong>?
                        {dependents.length > 0 && ` Sẽ tự gỡ phụ thuộc khỏi ${dependents.map((item) => item.name || item.id).join(", ")}.`}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        <button type="button" className="button text-rose-300" onClick={() => {
                          setConfirmDeleteIndex(null);
                          onRemove(index);
                        }}>Xác nhận xóa</button>
                        <button type="button" className="button" onClick={() => setConfirmDeleteIndex(null)}>Hủy</button>
                      </div>
                    </div>
                  )}
                </td>
                <td className="max-w-28 break-words px-3 py-2 text-zinc-400">{taskCategory(task)}</td>
                <td className="px-3 py-2 tabular-nums">{task.duration}</td>
                <td className="px-3 py-2">
                  {task.dependencies.length ? (
                    <ul className="flex flex-wrap gap-1" role="list" aria-label={`Công việc tiên quyết của ${task.id}`}>
                      {task.dependencies.map((id) => <li key={id} className="badge font-mono">{id}</li>)}
                    </ul>
                  ) : (
                    <span className="helper"><span aria-hidden="true">—</span><span className="sr-only">Không có công việc tiên quyết</span></span>
                  )}
                </td>
                <td className="w-40 px-3 py-2">
                  {taskAssigneeIds(task).length > 1 ? (
                    <div className="space-y-1">
                      <span className="badge badge-accent inline-flex items-center gap-1" title={formatAssignees(taskAssigneeIds(task), memberById)}>
                        <UsersRound size={12} aria-hidden="true" /> {formatAssignees(taskAssigneeIds(task), memberById)}
                      </span>
                      {!locked && (
                        <div>
                          <button type="button" className="text-link text-[11px]" onClick={() => onEdit(index)}>Đổi người làm</button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <AssigneeSelect task={task} members={members} disabled={lockedTasks.has(task.id)} onChange={(id) => onAssign(index, id)} />
                      {!locked && members.length > 1 && (
                        <button type="button" className="text-link text-[11px]" onClick={() => onEdit(index)}>+ Thêm người cùng làm</button>
                      )}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  <span className={`badge ${task.status === "Done" ? "badge-success" : task.status === "Doing" ? "badge-accent" : ""}`}>{task.status ?? "To Do"}</span>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {tasks.length === 0 ? (
        <div className="section-pad">
          <p className="helper">Chưa có việc nào. Thêm việc đầu tiên, hoặc qua Thiết lập chọn một mẫu có sẵn cho nhanh.</p>
          <button className="button mt-3" onClick={onAdd}><Plus size={14} aria-hidden="true" /> Thêm công việc</button>
        </div>
      ) : visibleTasks.length === 0 && (
        <div className="section-pad">
          <p className="helper">Không có công việc nào khớp bộ lọc đang chọn.</p>
        </div>
      )}
    </div>
  );
}

export function TaskDialog<T extends EditableTask>({ task, tasks, members = [], currentActor = "", draftReview, planningOnly, lockId, projectName, onSuggestDuration, onBreakdownTask, onReplaceWithSubtasks, onSave, onRemove, onClose }: {
  task: T;
  tasks: T[];
  members?: ProjectMember[];
  currentActor?: string;
  draftReview?: { duration: boolean; dependencies: boolean };
  planningOnly?: boolean;
  lockId?: boolean;
  projectName?: string;
  onSuggestDuration?: (input: { project_name: string; task_name: string; category: string; prerequisites: string[] }) => Promise<TaskDurationSuggestion>;
  onBreakdownTask?: (input: TaskBreakdownRequest) => Promise<TaskBreakdownResponse>;
  onReplaceWithSubtasks?: (subtasks: SubtaskDraft[]) => void;
  onSave: (updated: T, review: { duration: boolean; dependencies: boolean }) => string | void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fields, setFields] = useState(task);
  const [duration, setDuration] = useState(task.duration === null ? "" : String(task.duration));
  const [durationReviewed, setDurationReviewed] = useState(false);
  const [dependenciesReviewed, setDependenciesReviewed] = useState(false);
  const [error, setError] = useState<{ field: "name" | "id" | "category" | "duration" | "dependencies"; message: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [durationSuggestion, setDurationSuggestion] = useState<TaskDurationSuggestion | null>(null);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [breakdown, setBreakdown] = useState<TaskBreakdownResponse | null>(null);
  const [breakdownDrafts, setBreakdownDrafts] = useState<SubtaskDraft[]>([]);
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [breakdownError, setBreakdownError] = useState("");
  const [newLinkTitle, setNewLinkTitle] = useState("");
  const [newLinkUrl, setNewLinkUrl] = useState("");
  const [linkError, setLinkError] = useState("");
  const [newCheckText, setNewCheckText] = useState("");
  const [commentAuthor, setCommentAuthor] = useState(() => currentActor || members[0]?.name || "Tôi");
  const [newCommentText, setNewCommentText] = useState("");
  const parsedDurationNumber = Number(duration.trim());
  const showLongTaskNudge = !draftReview && Boolean(onBreakdownTask) && Number.isFinite(parsedDurationNumber) && parsedDurationNumber >= 6;
  const dependencies = new Map(tasks.filter((item) => item !== task).map((item) => [item.id, item.name]));
  const dependencyOptions = new Set([...dependencies.keys(), ...fields.dependencies]);
  const sharesId = tasks.some((item) => item !== task && item.id === task.id);
  const dependents = sharesId ? [] : tasks.filter((item) => item !== task && item.dependencies.includes(task.id));

  useEffect(() => {
    const modal = dialog.current;
    if (modal && !modal.open) modal.showModal();
    modal?.querySelector<HTMLInputElement>('[name="name"]')?.focus();
  }, []);

  function invalid(field: NonNullable<typeof error>["field"], message: string) {
    setError({ field, message });
    dialog.current?.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
  }

  function validationProps(field: NonNullable<typeof error>["field"]) {
    return { name: field, "aria-invalid": error?.field === field || undefined,
      "aria-describedby": error?.field === field ? "task-field-error" : undefined };
  }

  async function runBreakdown() {
    if (!onBreakdownTask || breakdownLoading) return;
    const trimmedName = fields.name.trim();
    if (!trimmedName) {
      setBreakdownError("Nhập tên công việc trước khi nhờ AI gợi ý kỹ năng và chia nhỏ việc.");
      return;
    }
    setBreakdownLoading(true);
    setBreakdownError("");
    setBreakdown(null);
    try {
      const parsedDays = Number(duration.trim());
      const availableSkills = [...new Set(members.flatMap((m) => m.skills ?? []))];
      const res = await onBreakdownTask({
        task_name: trimmedName,
        duration: Number.isInteger(parsedDays) && parsedDays >= 1 ? parsedDays : 3,
        category: taskCategory(fields).trim() || "Coding",
        project_name: projectName?.trim() || "Dự án mới",
        available_skills: availableSkills,
        existing_task_names: tasks.filter((t) => t !== task).map((t) => t.name).filter(Boolean),
        member_names: members.map((m) => m.name).filter(Boolean),
      });
      setBreakdown(res);
      setBreakdownDrafts(res.subtasks);
    } catch (failure) {
      setBreakdownError(failure instanceof Error ? failure.message : "Chưa lấy được gợi ý chia nhỏ việc.");
    } finally {
      setBreakdownLoading(false);
    }
  }

  async function suggestDuration() {
    if (!onSuggestDuration) return;
    setSuggestionLoading(true);
    setSuggestionError("");
    setDurationSuggestion(null);
    try {
      const prerequisites = fields.dependencies.map((id) => {
        const prerequisite = tasks.find((item) => item.id === id);
        return prerequisite ? `${prerequisite.name} (${prerequisite.duration ?? "chưa rõ"} ngày)` : id;
      });
      setDurationSuggestion(await onSuggestDuration({
        project_name: projectName?.trim() || "Dự án mới",
        task_name: fields.name.trim() || "Công việc chưa đặt tên",
        category: taskCategory(fields).trim() || "Chưa phân loại",
        prerequisites,
      }));
    } catch (failure) {
      setSuggestionError(failure instanceof Error ? failure.message : "Chưa lấy được gợi ý. Hãy thử lại.");
    } finally {
      setSuggestionLoading(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const id = fields.id.trim();
    const name = fields.name.trim();
    const category = taskCategory(fields).trim();
    const days = draftReview && !duration.trim() ? null : Number(duration);
    if (!name) return invalid("name", "Nhập tên công việc.");
    if (!id) return invalid("id", "Nhập mã công việc.");
    if (!category) return invalid("category", "Nhập nhóm công việc.");
    if (tasks.some((item) => item !== task && item.id === id)) {
      invalid("id", `Mã ${id} đã được sử dụng. Hãy chọn mã khác.`);
      return;
    }
    if (id.length > 40 || /\s/.test(id)) {
      invalid("id", "Mã công việc tối đa 40 ký tự và không chứa khoảng trắng.");
      return;
    }
    if (draftReview && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(id)) {
      invalid("id", "Mã công việc dùng tối đa 40 ký tự gồm chữ cái, số, gạch dưới hoặc gạch ngang và bắt đầu bằng chữ hoặc số.");
      return;
    }
    if (days !== null && (!Number.isSafeInteger(days) || days < 1)) {
      invalid("duration", "Thời lượng phải là số nguyên dương tính theo ngày.");
      return;
    }
    if (days !== null && days > 3650) {
      invalid("duration", "Thời lượng tối đa 3.650 ngày (10 năm).");
      return;
    }
    if (fields.dependencies.length > 0) {
      const depsById = new Map(tasks.filter((item) => item !== task).map((item) => [item.id, item.dependencies]));
      const stack = [...fields.dependencies];
      const visited = new Set<string>();
      while (stack.length) {
        const dep = stack.pop()!;
        if (dep === task.id || dep === id) {
          setError({ field: "dependencies", message: "Phụ thuộc này tạo vòng lặp giữa các công việc. Hãy bỏ bớt một công việc tiên quyết." });
          return;
        }
        if (visited.has(dep)) continue;
        visited.add(dep);
        for (const nextDep of depsById.get(dep) ?? []) stack.push(nextDep);
      }
    }
    const idError = onSave({ ...fields, id, name, category, duration: days }, { duration: durationReviewed, dependencies: dependenciesReviewed });
    if (idError) return invalid("id", idError);
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} aria-labelledby="task-dialog-heading" onClose={onClose} className="task-dialog panel">
      <form noValidate onSubmit={save} onChange={() => { if (error) setError(null); }}>
        <header className="dialog-header flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <p className="eyebrow">{draftReview ? "Bản nháp Gemini" : "Công việc dự án"}</p>
            <h2 id="task-dialog-heading" className="mt-0.5 text-base font-semibold">{onRemove || lockId ? `Sửa công việc ${task.id}` : "Thêm công việc"}</h2>
          </div>
          <div className="flex items-center gap-2">
            <HelpButton />
            <button type="button" className="button icon-button" aria-label="Đóng trình chỉnh sửa" onClick={() => dialog.current?.close()}><X size={16} aria-hidden="true" /></button>
          </div>
        </header>
        <div className="space-y-3 p-4">
          <label className="field">Tên công việc
            <input {...validationProps("name")} required maxLength={draftReview ? 180 : undefined} className="control w-full" value={fields.name}
              onChange={(event) => setFields({ ...fields, name: event.target.value })} />
          </label>
          <div className="grid gap-3 min-[480px]:grid-cols-2">
            <label className="field">Mã công việc
              <input {...validationProps("id")} required readOnly={lockId} className="control w-full font-mono" value={fields.id} onChange={(event) => setFields({ ...fields, id: event.target.value })} />
            </label>
            <div className="field">
              <label htmlFor="task-duration">Thời lượng (ngày)</label>
              <div className="mt-1 flex gap-2">
                <input id="task-duration" {...validationProps("duration")} type="number" required={!draftReview} min="1" step="1" className="control w-full" value={duration}
                  onChange={(event) => { setDuration(event.target.value); setDurationSuggestion(null); }} />
                {onSuggestDuration && !draftReview && (
                  <button type="button" className="button shrink-0" onClick={() => void suggestDuration()} disabled={suggestionLoading}>
                    {suggestionLoading ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
                    {suggestionLoading ? "Đang tính" : "AI gợi ý"}
                  </button>
                )}
              </div>
              {suggestionError && <p className="mt-1 text-xs text-rose-300" role="alert">{suggestionError}</p>}
              {showLongTaskNudge && (
                <div className="duration-nudge mt-1.5" role="status">
                  <span>Việc này hơi dài ({parsedDurationNumber} ngày), muốn AI chia nhỏ giúp không?</span>
                  <button type="button" className="text-link font-semibold" disabled={breakdownLoading || !fields.name.trim()}
                    onClick={() => void runBreakdown()}>
                    {breakdownLoading ? "Đang chia…" : "AI chia nhỏ ngay"}
                  </button>
                </div>
              )}
              {durationSuggestion && (
                <div className="notice mt-2 flex flex-wrap items-center justify-between gap-2" role="status">
                  <p className="min-w-0 flex-1 text-xs"><strong>AI đề xuất {durationSuggestion.duration_days} ngày.</strong> {durationSuggestion.reason} <span className="text-zinc-400">Đây chỉ là gợi ý, bạn xem lại cho chắc nhé.</span></p>
                  <button type="button" className="button primary shrink-0" onClick={() => { setDuration(String(durationSuggestion.duration_days)); setDurationSuggestion(null); }}>Dùng {durationSuggestion.duration_days} ngày</button>
                </div>
              )}
            </div>
          </div>
          <label className="field">Nhóm công việc
            <input {...validationProps("category")} required maxLength={draftReview ? 180 : undefined} className="control w-full" value={taskCategory(fields)}
              onChange={(event) => setFields({ ...fields, category: event.target.value })} />
          </label>
          {!draftReview && (
            <fieldset className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <legend className="text-xs font-semibold text-[var(--ink)]">Kỹ năng cần có (tùy chọn, dùng cho tự động phân công)</legend>
                {onBreakdownTask && (
                  <button type="button" className="button quiet text-xs" disabled={breakdownLoading || !fields.name.trim()}
                    onClick={() => void runBreakdown()}>
                    {breakdownLoading ? <LoaderCircle size={13} className="busy-icon" aria-hidden="true" /> : <Sparkles size={13} aria-hidden="true" />}
                    {breakdownLoading ? "Đang gợi ý…" : "AI gợi ý kỹ năng & chia nhỏ việc"}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {SKILL_PRESETS.map((skill) => {
                  const req = ("required_skills" in fields && Array.isArray(fields.required_skills) ? fields.required_skills : []) as string[];
                  const active = req.some((s) => s.toLocaleLowerCase("vi") === skill.toLocaleLowerCase("vi"));
                  return (
                    <button key={skill} type="button" className="filter-chip" aria-pressed={active}
                      onClick={() => {
                        const next = active
                          ? req.filter((s) => s.toLocaleLowerCase("vi") !== skill.toLocaleLowerCase("vi"))
                          : [...req, skill];
                        setFields({ ...fields, required_skills: next });
                      }}>{skill}</button>
                  );
                })}
              </div>
              {breakdownError && <p className="date-error" role="alert">{breakdownError}</p>}
              {breakdown && (
                <div className="phase3-ai-box space-y-2 mt-2" role="region" aria-label="Bản nháp gợi ý kỹ năng và chia nhỏ công việc">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[var(--ink)]">
                      <strong>Gợi ý kỹ năng:</strong> {breakdown.suggested_skills.join(", ") || "Không có"}
                    </p>
                    <button type="button" className="button text-xs"
                      onClick={() => setFields({ ...fields, required_skills: breakdown.suggested_skills })}>
                      Dùng kỹ năng này
                    </button>
                  </div>
                  <p className="helper">{breakdown.reason}</p>
                  {onReplaceWithSubtasks && breakdownDrafts.length > 0 && (
                    <div className="space-y-1.5 border-t border-[var(--line)] pt-2">
                      <p className="text-xs font-semibold text-[var(--ink)]">
                        Bản nháp chia nhỏ ({breakdownDrafts.length} việc — sửa trực tiếp trước khi áp dụng):
                      </p>
                      <ul className="space-y-1.5">
                        {breakdownDrafts.map((sub, idx) => (
                          <li key={idx} className="flex flex-wrap items-center gap-1.5">
                            <input className="control min-w-[160px] flex-1 text-xs" value={sub.name}
                              aria-label={`Tên việc nhỏ ${idx + 1}`}
                              onChange={(event) => setBreakdownDrafts((cur) => cur.map((item, i) => i === idx ? { ...item, name: event.target.value } : item))} />
                            <input type="number" min={1} max={30} className="control w-16 text-xs tabular-nums" value={sub.duration}
                              aria-label={`Số ngày việc nhỏ ${idx + 1}`}
                              onChange={(event) => {
                                const v = Math.max(1, Number(event.target.value) || 1);
                                setBreakdownDrafts((cur) => cur.map((item, i) => i === idx ? { ...item, duration: v } : item));
                              }} />
                            <span className="text-[11px] text-[var(--pencil)]">ngày</span>
                            {breakdownDrafts.length > 1 && (
                              <button type="button" className="button quiet icon-button" aria-label={`Bỏ việc nhỏ ${idx + 1}`}
                                onClick={() => setBreakdownDrafts((cur) => cur.filter((_, i) => i !== idx))}>
                                <X size={13} aria-hidden="true" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap justify-end gap-2 pt-1">
                        <button type="button" className="button text-xs" onClick={() => { setBreakdown(null); setBreakdownDrafts([]); }}>Đóng nháp</button>
                        <button type="button" className="button primary text-xs"
                          disabled={breakdownDrafts.some((s) => !s.name.trim())}
                          onClick={() => { onReplaceWithSubtasks(breakdownDrafts); dialog.current?.close(); }}>
                          Thay bằng {breakdownDrafts.length} việc nhỏ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </fieldset>
          )}
          {draftReview?.duration && (
            <label className="flex items-center gap-2 text-xs text-amber-200">
              <input type="checkbox" checked={durationReviewed} onChange={(event) => setDurationReviewed(event.target.checked)} />
              Xác nhận thời lượng này
            </label>
          )}
          {!draftReview && <fieldset className="section-rule space-y-3">
            <legend className="eyebrow pr-2">{planningOnly ? "Phân công" : "Phân công và tiến độ"}</legend>
            <div className="grid gap-3 min-[440px]:grid-cols-2">
              <label className="field">Người phụ trách chính
                <AssigneeSelect members={members} task={fields} onChange={(id) => {
                  const currentIds = taskAssigneeIds(fields);
                  if (!id) {
                    setFields({ ...fields, assignee_id: null, assignee_ids: [] });
                    return;
                  }
                  const others = currentIds.filter((mid) => mid !== fields.assignee_id && mid !== id);
                  const patch = normalizeAssigneePatch([id, ...others]);
                  setFields({ ...fields, ...patch });
                }} />
              </label>
              {!planningOnly && <label className="field">Trạng thái
                <StatusSelect task={fields} onChange={(status) => setFields({ ...fields, status })} />
              </label>}
            </div>
            {members.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[var(--ink)]">
                  Cùng thực hiện <span className="font-normal text-[var(--ink-soft)]">(chọn thêm nhiều người nếu đây là công việc khó)</span>
                </p>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Chọn nhiều thành viên cùng thực hiện">
                  {members.map((member) => {
                    const currentIds = taskAssigneeIds(fields);
                    const isPrimary = fields.assignee_id === member.id;
                    const selected = currentIds.includes(member.id);
                    return (
                      <button key={member.id} type="button" className="filter-chip" aria-pressed={selected}
                        onClick={() => {
                          const nextIds = selected
                            ? currentIds.filter((mid) => mid !== member.id)
                            : [...currentIds, member.id];
                          setFields({ ...fields, ...normalizeAssigneePatch(nextIds) });
                        }}>
                        {member.name}{isPrimary ? " (Chính)" : ""}
                      </button>
                    );
                  })}
                </div>
                {taskAssigneeIds(fields).length > 1 && (
                  <p className="helper">
                    Máy sẽ xếp thời gian sao cho cả {taskAssigneeIds(fields).length} bạn cùng rảnh và không ai bị trùng việc khác trong thời gian làm việc này.
                  </p>
                )}
              </div>
            )}
          </fieldset>}
          <fieldset className="section-rule">
            <legend className="eyebrow pr-2">Công việc tiên quyết</legend>
            {dependencyOptions.size === 0 ? <p className="mt-1 text-xs text-zinc-400">Chưa có công việc khác.</p> : (
              <div className="mt-1 max-h-32 space-y-1 overflow-y-auto rounded-md border border-zinc-800 p-2">
                {[...dependencyOptions].map((id) => (
                  <label key={id} className="flex items-start gap-2 rounded p-1 text-xs hover:bg-zinc-800">
                    <input type="checkbox" className="mt-0.5" checked={fields.dependencies.includes(id)}
                      onChange={(event) => setFields({ ...fields, dependencies: event.target.checked
                        ? [...fields.dependencies, id] : fields.dependencies.filter((item) => item !== id) })} />
                    <span className="min-w-0 break-words"><span className="font-mono text-zinc-400">{id}</span> {dependencies.get(id) ?? "Phụ thuộc không hợp lệ"}</span>
                  </label>
                ))}
              </div>
            )}
            {draftReview?.dependencies && (
              <label className="mt-2 flex items-start gap-2 text-xs text-amber-200">
                <input type="checkbox" className="mt-0.5" checked={dependenciesReviewed}
                  onChange={(event) => setDependenciesReviewed(event.target.checked)} />
                {fields.dependencies.length ? "Xác nhận các công việc tiên quyết đã chọn" : "Xác nhận không có công việc tiên quyết"}
              </label>
            )}
          </fieldset>
          {!draftReview && (
            <>
              <fieldset className="section-rule space-y-2.5">
                <legend className="eyebrow pr-2">Ghi chú &amp; Link tài liệu đính kèm</legend>
                <label className="field">Ghi chú công việc
                  <textarea rows={2} maxLength={4000} className="control w-full text-xs leading-relaxed"
                    placeholder="Ghi chú ngắn, yêu cầu chi tiết, tiêu chí nghiệm thu…"
                    value={fields.notes ?? ""}
                    onChange={(event) => setFields({ ...fields, notes: event.target.value })} />
                </label>
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--ink)]">Link tài liệu (Google Docs, Figma, GitHub, Slide…)</span>
                  {(fields.links?.length ?? 0) > 0 && (
                    <ul className="space-y-1">
                      {(fields.links ?? []).map((link, idx) => (
                        <li key={`${link.url}-${idx}`} className="task-detail-row">
                          <a href={link.url} target="_blank" rel="noopener noreferrer" className="task-detail-link">
                            <ExternalLink size={12} aria-hidden="true" />
                            <span>{linkShortLabel(link)}</span>
                          </a>
                          <button type="button" className="text-link text-rose-300" aria-label={`Gỡ link ${idx + 1}`}
                            onClick={() => setFields({ ...fields, links: (fields.links ?? []).filter((_, i) => i !== idx) })}>
                            Xóa
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="grid gap-1.5 min-[520px]:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)_auto]">
                    <input className="control text-xs" maxLength={120} placeholder="Tên (VD: Figma UI)"
                      aria-label="Tên tài liệu đính kèm" value={newLinkTitle}
                      onChange={(event) => { setLinkError(""); setNewLinkTitle(event.target.value); }} />
                    <input className="control text-xs" maxLength={1000} placeholder="Dán link https://…"
                      aria-label="Đường dẫn tài liệu đính kèm" value={newLinkUrl}
                      onChange={(event) => { setLinkError(""); setNewLinkUrl(event.target.value); }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        const normalized = normalizeLinkUrl(newLinkUrl);
                        if (!normalized) { setLinkError("Nhập đường dẫn hợp lệ (VD: https://figma.com/...)."); return; }
                        setFields({ ...fields, links: [...(fields.links ?? []), { title: newLinkTitle.trim(), url: normalized }] });
                        setNewLinkTitle("");
                        setNewLinkUrl("");
                      }} />
                    <button type="button" className="button text-xs" onClick={() => {
                      const normalized = normalizeLinkUrl(newLinkUrl);
                      if (!normalized) { setLinkError("Nhập đường dẫn hợp lệ (VD: https://figma.com/...)."); return; }
                      setFields({ ...fields, links: [...(fields.links ?? []), { title: newLinkTitle.trim(), url: normalized }] });
                      setNewLinkTitle("");
                      setNewLinkUrl("");
                    }}>
                      <Link2 size={13} aria-hidden="true" /> Gắn link
                    </button>
                  </div>
                  {linkError && <p className="date-error" role="alert">{linkError}</p>}
                </div>
              </fieldset>

              <fieldset className="section-rule space-y-2">
                <legend className="eyebrow pr-2">
                  Checklist nhỏ {(fields.checklist?.length ?? 0) > 0 ? `(${(fields.checklist ?? []).filter((c) => c.done).length}/${fields.checklist!.length} xong)` : ""}
                </legend>
                {(fields.checklist?.length ?? 0) > 0 && (
                  <ul className="space-y-1">
                    {(fields.checklist ?? []).map((item) => (
                      <li key={item.id} className="task-detail-row">
                        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs">
                          <input type="checkbox" checked={item.done}
                            onChange={(event) => setFields({
                              ...fields,
                              checklist: (fields.checklist ?? []).map((c) => c.id === item.id ? { ...c, done: event.target.checked } : c),
                            })} />
                          <span className={item.done ? "line-through text-[var(--pencil)]" : "text-[var(--ink)]"}>{item.text}</span>
                        </label>
                        <button type="button" className="text-link text-rose-300" aria-label={`Xóa mục ${item.text}`}
                          onClick={() => setFields({ ...fields, checklist: (fields.checklist ?? []).filter((c) => c.id !== item.id) })}>
                          Xóa
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex gap-1.5">
                  <input className="control min-w-0 flex-1 text-xs" maxLength={240}
                    placeholder="Thêm đầu việc nhỏ (VD: Vẽ wireframe mobile)…"
                    aria-label="Nội dung mục checklist mới" value={newCheckText}
                    onChange={(event) => setNewCheckText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      event.preventDefault();
                      const text = newCheckText.trim();
                      if (!text) return;
                      const nextItem: ChecklistItem = { id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, done: false };
                      setFields({ ...fields, checklist: [...(fields.checklist ?? []), nextItem] });
                      setNewCheckText("");
                    }} />
                  <button type="button" className="button text-xs" disabled={!newCheckText.trim()} onClick={() => {
                    const text = newCheckText.trim();
                    if (!text) return;
                    const nextItem: ChecklistItem = { id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, done: false };
                    setFields({ ...fields, checklist: [...(fields.checklist ?? []), nextItem] });
                    setNewCheckText("");
                  }}>
                    <Plus size={13} aria-hidden="true" /> Thêm mục
                  </button>
                </div>
              </fieldset>

              <fieldset className="section-rule space-y-2">
                <legend className="eyebrow pr-2">
                  Bình luận / Hỏi đáp nhóm {(fields.comments?.length ?? 0) > 0 ? `(${fields.comments!.length})` : ""}
                </legend>
                {(fields.comments?.length ?? 0) > 0 ? (
                  <ul className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {(fields.comments ?? []).map((comment) => (
                      <li key={comment.id} className="task-comment-item">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span><strong>{comment.author}</strong> <span className="text-[var(--pencil)]">{formatShortTimestamp(comment.created_at)}</span></span>
                          <button type="button" className="text-link text-rose-300" aria-label="Xóa bình luận"
                            onClick={() => setFields({ ...fields, comments: (fields.comments ?? []).filter((c) => c.id !== comment.id) })}>
                            Xóa
                          </button>
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap text-xs text-[var(--ink)]">{comment.text}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="helper">Chưa có bình luận nào. Trao đổi ngay dưới việc để cả nhóm tiện theo dõi.</p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  <select className="control w-32 text-xs" aria-label="Người gửi bình luận" value={commentAuthor}
                    onChange={(event) => setCommentAuthor(event.target.value)}>
                    {currentActor && !members.some((m) => m.name === currentActor) && (
                      <option value={currentActor}>{currentActor}</option>
                    )}
                    {members.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                    <option value="Tôi">Tôi</option>
                  </select>
                  <input className="control min-w-[160px] flex-1 text-xs" maxLength={1000}
                    placeholder="Viết bình luận hoặc câu hỏi cho nhóm…"
                    aria-label="Nội dung bình luận mới" value={newCommentText}
                    onChange={(event) => setNewCommentText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      event.preventDefault();
                      const text = newCommentText.trim();
                      if (!text) return;
                      const nextComment: TaskComment = {
                        id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        author: commentAuthor.trim() || "Tôi",
                        text,
                        created_at: new Date().toISOString(),
                      };
                      setFields({ ...fields, comments: [...(fields.comments ?? []), nextComment] });
                      setNewCommentText("");
                    }} />
                  <button type="button" className="button text-xs" disabled={!newCommentText.trim()} onClick={() => {
                    const text = newCommentText.trim();
                    if (!text) return;
                    const nextComment: TaskComment = {
                      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      author: commentAuthor.trim() || "Tôi",
                      text,
                      created_at: new Date().toISOString(),
                    };
                    setFields({ ...fields, comments: [...(fields.comments ?? []), nextComment] });
                    setNewCommentText("");
                  }}>
                    <MessageSquare size={13} aria-hidden="true" /> Gửi
                  </button>
                </div>
              </fieldset>
            </>
          )}
          {error && <p id="task-field-error" role="alert" className="notice error">{error.message}</p>}
          {confirmRemove && (
            <div className="notice" role="alert">
              <p>Xóa công việc {task.id}? {dependents.length > 0 && `Thao tác này cũng gỡ phụ thuộc vào ${task.id} khỏi ${dependents.map((item) => item.id).join(", ")}.`}</p>
              <button type="button" className="button mt-2 text-rose-300" onClick={() => { onRemove?.(); dialog.current?.close(); }}>Xác nhận xóa công việc</button>
            </div>
          )}
        </div>
        <footer className="dialog-footer flex flex-wrap items-center justify-end gap-2 px-4 py-3">
          {onRemove && <button type="button" className="button mr-auto text-rose-300" onClick={() => setConfirmRemove(!confirmRemove)}>{confirmRemove ? "Giữ công việc" : "Xóa công việc"}</button>}
          <button type="button" className="button" onClick={() => dialog.current?.close()}>Hủy</button>
          <button className="button primary">Lưu công việc</button>
        </footer>
      </form>
    </dialog>
  );
}
