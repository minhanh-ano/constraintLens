import type { ComponentType } from "react";
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { BrandLogo } from "./BrandLogo";
import { PenWordmark } from "./PenWordmark";
import { NAV_ICONS } from "./navIcons";
import { ArrowDown, ArrowRight, Bell, Check, ChevronsLeft, ChevronsRight, CircleHelp, Cloud, CloudOff, Compass, Copy, FileDown, FileUp, Flame, FolderKanban, History, Image, Info, Link2, ListTodo, LoaderCircle, LogOut, Pencil, Play, Plus, Redo2, Search, Share2, Trash2, Undo2, Upload, UsersRound, Wand2, X } from "lucide-react";
import { InkBoard, InkCalendar, InkCompare, InkFlask, InkGantt, InkList, InkPeople, InkSchedule } from "./inkIcons";
import { ApplicationGuide, HelpButton, type HelpApi } from "./ApplicationGuide";
import { taskAssigneeIds } from "./assignees";
import { dateAtOffset, formatDate, isCalendarDate, parseDateInput, todayIso } from "./calendar";
import { DateField } from "./DateField";
import { friendlyErrors } from "./friendlyErrors";
import { TeamHealthPanel } from "./TeamHealthPanel";
import { niceName, teamHealth, type Suggestion } from "./teamHealth";
import { DeadlineWarning } from "./DeadlineWarning";
import { DraftEditor } from "./DraftEditor";
import { PlanComparison } from "./PlanComparison";
import { PlanningInput, usePlanningAssistant } from "./PlanningAssistant";
import { planningApplyBlock } from "./planning";
import { assessDeadline, canAcceptProposal, comparisonPair, hasSolution, initialPlans, planReducer } from "./plans";
import { ProgressEditor } from "./ProgressEditor";
import { collectTaskProgress, hasProgressReportEdits, matchesReportedStatuses, parseRemainingDuration, progressFromPlan } from "./progressReport";
import { hasUnscheduledStatusChanges, todoTasksDueForReview } from "./progressReview";
import { RecoveryAssistant } from "./RecoveryAssistant";
import { recoveryContext } from "./recoveryContext";
import { prepareScheduleResult } from "./schedulingFeedback";
import { DecisionTrace } from "./DecisionTrace";
import { AssistantChat } from "./AssistantChat";
import type { AssistantReply } from "./AssistantChat";
import { Kanban, Members, TaskDialog, TaskTable, taskCategory } from "./ProjectEditor";
import { Schedule } from "./Schedule";
import { WhatIfPanel } from "./WhatIfPanel";
import { WeeklyReportDialog } from "./WeeklyReportDialog";
import { ActivityLogDialog } from "./ActivityLogDialog";
import { ReminderDialog } from "./ReminderDialog";
import { OnboardingTour, hasSeenTour } from "./OnboardingTour";
import { computeUpcomingReminders, localTodayIso } from "./reminders";
import { DEMO_TEMPLATE, TemplateCard, buildDemoProject, templateCover } from "./templateLibrary";
import { MemberFace } from "./memberLook";
import { AiSparkIcon, ChecklistIcon, DoneCheckIcon, TemplateStackIcon } from "./MethodIcons";
import { AvatarPicker } from "./AvatarPicker";
import { CloudError, cloudApi, contentKey, linkedIdFromUrl, loadAuth, loadGoogleIdentity, loadLink, shareUrl, showLinkInAddressBar, storeAuth, storeLink, type CloudAuth, type CloudLink, type CloudStatus, type ProjectSummary } from "./cloud";
import { emptyHistory, pushHistory, redoHistory, undoHistory, type HistoryStack } from "./history";
import { clearProjectLibrary, createSnapshot, deleteLibraryProject, duplicateLibraryProject, exportFileName, loadProjectLibrary, makeProjectId, parseSnapshot, storeProjectLibrary, upsertLibraryProject, type ProjectLibrary, type SaveOutcome, type SavedProject } from "./persistence";
import type { ActivityEntry, AutoAssignResponse, KanbanStatus, MemberAvatar, PresetsMap, ProgressSnapshot, ProjectCalendar, ProjectMember, ReminderSettings, RescueOption, RescueResponse, RescheduleRequest, RescheduleResult, SchedulingIR, SolveRequest, SolveResponse, StandupProgressResponse, StandupTaskUpdate, SubtaskDraft, Task, TaskBreakdownRequest, TaskBreakdownResponse, TaskDurationSuggestion, ValidateResponse, WeeklyReportResponse, WhatIfNLResponse, WhatIfRequest, WhatIfResponse, WorkCalendarConfig, Workspace } from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

const EMPTY_PROJECT: SchedulingIR = {
  project_name: "Dự án mới",
  team_capacity: 1,
  kanban_config: { stages: ["Coding"], wip_limits: {} },
  members: [],
  tasks: [],
};
const EMPTY_DATES = { start: "", deadline: "" };

interface ProjectState {
  ir: SchedulingIR;
  cover: ProjectCover;
  customCover: string | null;
  usedTaskIds: ReadonlySet<string>;
  instance: number;
  scheduleRevision: number;
  dirty: boolean;
}

type ProjectCover = "desk" | "coast" | "sunset" | "forest" | "aurora" | "mountains" | "custom";

const PROJECT_COVERS: { id: ProjectCover; name: string; image: string }[] = [
  { id: "desk", name: "Bàn làm việc", image: "/covers/desk-photo.png" },
  { id: "coast", name: "Bờ biển", image: "/covers/coast.svg" },
  { id: "sunset", name: "Hoàng hôn", image: "/covers/sunset.svg" },
  { id: "forest", name: "Rừng xanh", image: "/covers/forest.svg" },
  { id: "aurora", name: "Cực quang", image: "/covers/aurora.svg" },
  { id: "mountains", name: "Núi và mây", image: "/covers/mountains.svg" },
];

function presetCover(preset: string): ProjectCover {
  return templateCover(preset);
}

interface Feedback {
  message: string;
  errors: string[];
}

function schedulingFeedback(message: string, errors: string[], retainedProposal: boolean): Feedback {
  return { message, errors: retainedProposal && errors.length ? [...errors, "Đề xuất từ lần tính trước vẫn được giữ."] : errors };
}

function calendarErrors(calendar: ProjectCalendar, deadlineInput: string, allowPastStart = false) {
  const { project_start_date: start, target_deadline_date: deadline } = calendar;
  if (!start) return ["Nhập ngày bắt đầu dự án theo định dạng DD/MM/YYYY."];
  if (!allowPastStart && start < todayIso()) return ["Ngày bắt đầu đã qua rồi. Chọn hôm nay hoặc một ngày sau nhé."];
  if (start > dateAtOffset(todayIso(), 5 * 365)) return ["Ngày bắt đầu xa quá (hơn 5 năm nữa). Bạn xem lại năm nhé."];
  if (deadline && deadline > dateAtOffset(start, 5 * 365)) return ["Hạn chót cách ngày bắt đầu hơn 5 năm. Bạn xem lại năm nhé."];
  if (deadlineInput.trim() && !deadline) return ["Nhập hạn chót theo định dạng DD/MM/YYYY hoặc để trống."];
  if (deadline && deadline < start) return ["Hạn chót mục tiêu không được trước ngày bắt đầu dự án."];
  return [];
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API_BASE + path, options);
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    throw new Error("Không kết nối được API. Kiểm tra máy chủ rồi thử lại.");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const detail = data?.detail;
    if (typeof detail === "string") throw new Error(detail);
    if (Array.isArray(detail)) {
      throw new Error(detail.map((item) => [item.loc?.slice(1).join("."), item.msg].filter(Boolean).join(" · ")).join("\n"));
    }
    throw new Error(`API trả về lỗi HTTP ${response.status}. Hãy thử lại.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("API trả về dữ liệu không đọc được. Hãy thử lại.");
  }
}

function post<T>(path: string, body: unknown, signal?: AbortSignal) {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

const helpApi: HelpApi = {
  topics: (workspace, signal) => request(`/api/help/topics?workspace=${workspace}`, { signal }),
  ask: (workspace, question, signal) => post("/api/help/ask", { workspace, question }, signal),
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function schedulingErrors(ir: SchedulingIR) {
  const errors: string[] = [];
  const memberIds = new Set(ir.members?.map((member) => member.id));
  if (!ir.tasks.length) errors.push("Thêm ít nhất một công việc.");
  if (!memberIds.size) errors.push("Thêm ít nhất một thành viên.");
  const unassigned = ir.tasks.filter((task) => taskAssigneeIds(task).length === 0);
  if (unassigned.length) errors.push(`Chọn người phụ trách cho ${unassigned.map((task) => task.id).join(", ")}.`);
  for (const task of ir.tasks) {
    const ids = taskAssigneeIds(task);
    if (ids.some((id) => !memberIds.has(id))) {
      errors.push(`Chọn thành viên hiện có cho ${task.id}.`);
    }
    if (!Number.isSafeInteger(task.duration) || task.duration < 1) {
      errors.push(`Sửa thời lượng của ${task.id} thành số nguyên dương.`);
    }
  }
  return errors;
}

function newTask(ir: SchedulingIR, usedTaskIds: ReadonlySet<string>, status: KanbanStatus = "To Do"): Task {
  let number = ir.tasks.length + 1;
  while (usedTaskIds.has(`T${number}`)) number += 1;
  const category = ir.kanban_config.stages[0] ?? "Coding";
  return { id: `T${number}`, name: "", duration: 1, dependencies: [], kanban_stage: category, category, status, assignee_id: null };
}

const WORKSPACES = [
  { id: "setup", label: "Thiết lập" },
  { id: "planning", label: "Kế hoạch" },
  { id: "recovery", label: "Tiến độ" },
] as const;

const REQUEST_STATUS = {
  validating: "Đang kiểm tra dự án…",
  validatingSchedule: "Đang kiểm tra dự án…",
  solving: "Đang tính lịch…",
  preparingSchedule: "Đang hiển thị kết quả…",
  checkingProgress: "Đang kiểm tra tiến độ…",
  rescheduling: "Đang tính lịch mới…",
  preparingRecovery: "Đang hiển thị kết quả…",
};

type SchedulePhase = keyof typeof REQUEST_STATUS;

// "2026-12-25" -> "25/12": đủ gọn cho thanh bên.
const shortDate = (iso: string) => formatDate(iso).slice(0, 5);

function SectionTitle({ id, icon: Icon, children }: {
  id: string;
  icon: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean | "true" }>;
  children: React.ReactNode;
}) {
  return (
    <h3 id={id} tabIndex={-1} className="section-title">
      <Icon size={18} aria-hidden="true" className="section-icon" /> {children}
    </h3>
  );
}

function isProjectCover(value: string): value is ProjectCover {
  return value === "custom" || PROJECT_COVERS.some((option) => option.id === value);
}

function projectStateFrom(saved: SavedProject, instance: number): ProjectState {
  return {
    ir: saved.ir,
    cover: isProjectCover(saved.cover) ? saved.cover : "desk",
    customCover: saved.customCover,
    usedTaskIds: new Set([...saved.usedTaskIds, ...saved.ir.tasks.map(({ id }) => id)]),
    instance,
    scheduleRevision: saved.scheduleRevision,
    dirty: false,
  };
}

interface EditSnapshot {
  ir: SchedulingIR;
  dateInputs: typeof EMPTY_DATES;
  asOfInput: string;
  entries: [string, string][];
}

export default function App() {
  // Dự án lưu trên trình duyệt được khôi phục một lần khi mở trang (hỗ trợ nhiều dự án).
  const [initialLibrary] = useState(() => loadProjectLibrary());
  const restored = initialLibrary?.items.find((item) => item.id === initialLibrary.activeId)?.project ?? null;
  const [library, setLibrary] = useState<ProjectLibrary | null>(initialLibrary);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => initialLibrary?.activeId ?? makeProjectId());
  const [renamingProject, setRenamingProject] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryStack<EditSnapshot>>(emptyHistory);
  const [memberFilter, setMemberFilter] = useState("");
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [project, setProject] = useState<ProjectState>(() => restored ? projectStateFrom(restored, 0) : {
    ir: EMPTY_PROJECT, cover: "desk", customCover: null, usedTaskIds: new Set(), instance: 0, scheduleRevision: 0, dirty: false,
  });
  const { ir, cover, customCover, usedTaskIds, instance, scheduleRevision, dirty } = project;
  const coverImage = cover === "custom" && customCover ? customCover
    : PROJECT_COVERS.find((option) => option.id === cover)?.image ?? PROJECT_COVERS[0].image;
  const members = ir.members ?? [];
  const [presets, setPresets] = useState<PresetsMap>({});
  const [presetError, setPresetError] = useState("");
  const [presetRequest, setPresetRequest] = useState(0);
  const [selectedPreset, setSelectedPreset] = useState(restored?.selectedPreset ?? "");
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [newTaskStatus, setNewTaskStatus] = useState<KanbanStatus>("To Do");
  const [hasPlanningResult, setHasPlanningResult] = useState(false);
  const [dateInputs, setDateInputs] = useState(restored?.dateInputs ?? EMPTY_DATES);
  const [asOfInput, setAsOfInput] = useState(restored?.asOfInput ?? "");
  const calendar: ProjectCalendar = {
    project_start_date: parseDateInput(dateInputs.start) ?? "",
    target_deadline_date: parseDateInput(dateInputs.deadline),
  };
  const asOf = parseDateInput(asOfInput) ?? "";
  const [entries, setEntries] = useState<ReadonlyMap<string, string>>(() => new Map(restored?.entries ?? []));
  const [plans, dispatchPlan] = useReducer(planReducer, restored?.plans ?? initialPlans);
  const [phase, setPhase] = useState<SchedulePhase | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [progressFeedback, setProgressFeedback] = useState<Feedback | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>(restored?.workspace ?? "setup");
  const [setupMethod, setSetupMethod] = useState<"choose" | "ai" | "manual" | "template">(restored?.setupMethod ?? "choose");
  const [taskStepConfirmed, setTaskStepConfirmed] = useState(restored?.steps.tasks ?? false);
  const [teamStepConfirmed, setTeamStepConfirmed] = useState(restored?.steps.team ?? false);
  const [dateStepConfirmed, setDateStepConfirmed] = useState(restored?.steps.dates ?? false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [planningView, setPlanningView] = useState<"board" | "list" | "timeline" | "whatif">("board");
  const [taskSearch, setTaskSearch] = useState("");
  const [autoAssignBusy, setAutoAssignBusy] = useState(false);
  const [autoAssignSummary, setAutoAssignSummary] = useState<{ message: string; warnings: string[] } | null>(null);
  const [rescueLoading, setRescueLoading] = useState(false);
  const [rescueError, setRescueError] = useState("");
  const [rescueOptions, setRescueOptions] = useState<RescueOption[] | null>(null);
  const [holidayInput, setHolidayInput] = useState("");
  const [holidayError, setHolidayError] = useState("");
  const [coverUploadError, setCoverUploadError] = useState("");
  const [saveOutcome, setSaveOutcome] = useState<SaveOutcome | null>(null);
  const [fileMessage, setFileMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudStatus | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudAuth, setCloudAuth] = useState<CloudAuth | null>(() => loadAuth());
  const [cloudLink, setCloudLink] = useState<CloudLink | null>(() => loadLink());
  const [cloudMessage, setCloudMessage] = useState("");
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudConflict, setCloudConflict] = useState(false);
  const [myProjects, setMyProjects] = useState<ProjectSummary[]>([]);
  const googleButton = useRef<HTMLDivElement>(null);
  const sharePanel = useRef<HTMLDetailsElement>(null);
  const accountPanel = useRef<HTMLDetailsElement>(null);
  const appliedCloud = useRef(false);
  const initialInstance = useRef(instance);
  const lastCloudKey = useRef("");
  const cloudVersion = useRef(cloudLink?.version ?? 0);
  const importInput = useRef<HTMLInputElement>(null);
  const coverPicker = useRef<HTMLDetailsElement>(null);
  const focusTarget = useRef<string | null>(null);
  const editVersion = useRef(0);
  const applyBlocked = planningApplyBlock(ir.tasks.length, plans, !!asOfInput || entries.size > 0, !!phase || editing !== null);
  const latestApplyBlock = useRef(applyBlocked);
  useLayoutEffect(() => { latestApplyBlock.current = applyBlocked; }, [applyBlocked]);
  const assistant = usePlanningAssistant(post, () => ({
    version: editVersion.current,
    blocked: latestApplyBlock.current || (activeRequest.current
      ? "Hãy hoàn tất thao tác dự án đang chạy trước khi áp dụng bản nháp." : ""),
  }), (confirmed) => {
    const conflict = confirmed.tasks.find(({ id }) => usedTaskIds.has(id));
    if (conflict) throw new Error(`Mã ${conflict.id} đã từng được dùng trong dự án. Hãy đổi mã trong bản nháp rồi áp dụng lại.`);
    changeProject((current) => ({ ...confirmed, members: current.members }));
    setTaskStepConfirmed(true);
    setSelectedPreset("");
    setHasPlanningResult(false);
    setFeedback({ message: "Đã áp dụng bản nháp. Chọn người phụ trách cho từng công việc.", errors: [] });
    if (members.length && calendar.project_start_date) goTo("planning");
    else {
      setTeamStepConfirmed(false);
      setDateStepConfirmed(false);
      focusTarget.current = "setup-team-step-heading";
    }
  });
  const previousAssistantStep = useRef(assistant.step);

  function goTo(view: Workspace, target = `${view}-heading`) {
    if (view === workspace) {
      focusSection(target);
    } else {
      if (workspace === "setup") assistant.cancelRequest();
      focusTarget.current = target;
      setWorkspace(view);
    }
  }

  const [weeklyReportOpen, setWeeklyReportOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => typeof window !== "undefined" && !hasSeenTour());
  const [actorName, setActorName] = useState(() => {
    try {
      return globalThis.localStorage?.getItem("constraintlens.actor.v1") || "";
    } catch {
      return "";
    }
  });
  const currentActor = actorName || cloudAuth?.user.name || members[0]?.name || "Tôi";
  const reminderSettings: ReminderSettings = ir.reminder_settings ?? {
    lead_days: 2,
    browser_enabled: false,
    discord_webhook_url: "",
  };
  const upcomingReminders = computeUpcomingReminders(
    ir,
    plans.accepted,
    reminderSettings.lead_days,
    localTodayIso(),
    calendar.target_deadline_date || null,
  );
  const notifiedKeyRef = useRef("");

  function changeActorName(nextName: string) {
    setActorName(nextName);
    try {
      globalThis.localStorage?.setItem("constraintlens.actor.v1", nextName);
    } catch {
      // Bỏ qua nếu trình duyệt chặn localStorage
    }
  }

  function appendActivityEntry(log: ActivityEntry[] | undefined, action: string): ActivityEntry[] {
    const entry: ActivityEntry = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actor: currentActor,
      action,
      created_at: new Date().toISOString(),
    };
    return [entry, ...(log ?? [])].slice(0, 100);
  }

  function recordActivityOnly(action: string) {
    setProject((current) => ({
      ...current,
      ir: { ...current.ir, activity_log: appendActivityEntry(current.ir.activity_log, action) },
      dirty: true,
    }));
  }

  function updateReminderSettings(patch: Partial<ReminderSettings>) {
    setProject((current) => ({
      ...current,
      ir: {
        ...current.ir,
        reminder_settings: {
          ...(current.ir.reminder_settings ?? { lead_days: 2, browser_enabled: false, discord_webhook_url: "" }),
          ...patch,
        },
      },
      dirty: true,
    }));
  }

  useEffect(() => {
    if (!reminderSettings.browser_enabled || upcomingReminders.length === 0) return;
    if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
    const key = `${activeProjectId}:${localTodayIso()}:${upcomingReminders.map((r) => r.id).join(",")}`;
    if (notifiedKeyRef.current === key) return;
    notifiedKeyRef.current = key;
    const first = upcomingReminders[0];
    new Notification(`Nhắc việc · ${ir.project_name}`, {
      body: upcomingReminders.length > 1
        ? `${first.title}: ${first.detail} (+${upcomingReminders.length - 1} mốc khác)`
        : `${first.title}: ${first.detail}`,
    });
  }, [activeProjectId, ir.project_name, reminderSettings.browser_enabled, upcomingReminders]);

  function askAssistant(message: string) {
    const start = accepted?.calendar.project_start_date;
    return post<AssistantReply>("/api/assistant", { message, project: {
      ir,
      schedule: accepted && start ? accepted.scheduledTasks.map((task) => ({
        id: task.id, start_date: dateAtOffset(start, task.start_day), end_date: dateAtOffset(start, task.end_day - 1),
      })) : [],
      final_work_date: accepted?.calendar.final_work_date ?? null,
      target_deadline_date: calendar.target_deadline_date || null,
    } });
  }

  function goToBoard() {
    const boardAlreadyVisible = workspace === "planning" && planningView === "board";
    focusTarget.current = "kanban-heading";
    setPlanningView("board");
    if (workspace !== "planning") setWorkspace("planning");
    else if (boardAlreadyVisible) {
      focusTarget.current = null;
      focusSection("kanban-heading");
    }
  }

  function goToTaskList() {
    const listAlreadyVisible = workspace === "planning" && planningView === "list";
    focusTarget.current = "tasks-heading";
    setPlanningView("list");
    if (workspace !== "planning") setWorkspace("planning");
    else if (listAlreadyVisible) {
      focusTarget.current = null;
      focusSection("tasks-heading");
    }
  }

  function goToTimeline() {
    const timelineAlreadyVisible = workspace === "planning" && planningView === "timeline";
    focusTarget.current = "schedule-heading";
    setPlanningView("timeline");
    if (workspace !== "planning") setWorkspace("planning");
    else if (timelineAlreadyVisible) {
      focusTarget.current = null;
      focusSection("schedule-heading");
    }
  }

  function focusSection(id: string) {
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    if (WORKSPACES.some((view) => id === `${view.id}-heading`)) window.scrollTo(0, 0);
    else target?.scrollIntoView({ block: "start" });
  }

  const nextMemberId = useRef(1);

  const dateErrors = calendarErrors(calendar, dateInputs.deadline, plans.accepted !== null);
  const localErrors = [...dateErrors, ...schedulingErrors(ir)];
  const setupStage = ir.tasks.length === 0 ? setupMethod === "choose" ? "choose" : "tasks"
    : !taskStepConfirmed ? "tasks"
      : !teamStepConfirmed ? "members"
      : !dateStepConfirmed ? "dates" : "ready";
  const setupDatesComplete = !!calendar.project_start_date && dateErrors.length === 0;
  const { accepted, proposal, confirmedProgress } = plans;
  const unassignedCount = ir.tasks.filter((task) => task.assignee_id == null).length;
  const planningProgress = plans.confirmedProgress?.snapshot ?? progressFromPlan(accepted);
  const acceptedDeadline = dateErrors.length ? accepted?.calendar.target_deadline_date : calendar.target_deadline_date;
  const acceptedAssessment = accepted ? assessDeadline(accepted, acceptedDeadline) : null;
  const outdated = accepted !== null && (accepted.scheduleRevision !== scheduleRevision ||
    accepted.calendar.project_start_date !== calendar.project_start_date);
  const healthPlan = accepted && !outdated ? accepted
    : proposal?.source === "planning" && proposal.revision === plans.revision ? proposal.plan : null;
  const remainingDurations = new Map<string, number>();
  for (const task of ir.tasks) {
    if ((task.status ?? "To Do") !== "Doing") continue;
    const entry = planningProgress?.task_progress?.[task.id];
    if (entry && "remaining_duration" in entry && entry.remaining_duration >= 1) remainingDurations.set(task.id, entry.remaining_duration);
  }
  const healthTasks = remainingDurations.size > 0
    ? ir.tasks.map((task) => {
      const remaining = remainingDurations.get(task.id);
      return remaining !== undefined ? { ...task, duration: remaining } : task;
    })
    : ir.tasks;
  const health = teamHealth(healthTasks, members, calendar.project_start_date || null, calendar.target_deadline_date ?? null,
    healthPlan ? { finalDate: assessDeadline(healthPlan, "9999-12-31")?.finalDate ?? null, scheduled: healthPlan.scheduledTasks } : null,
    ir.work_calendar);
  const statusChanges = hasUnscheduledStatusChanges(accepted, ir.tasks);
  const completed = new Map((confirmedProgress?.completedTasks ?? accepted?.recovery?.completed_tasks ?? []).map((task) => [task.id, task]));
  const lockedTasks = new Set(completed.keys());
  const confirmedAsOf = planningProgress?.progress_as_of_date ?? "";
  const minimumAsOf = confirmedAsOf > calendar.project_start_date ? confirmedAsOf : calendar.project_start_date;
  const validReportingDate = !!asOf && asOf >= minimumAsOf && asOf < "9999-12-31";
  const todoReview = todoTasksDueForReview(accepted, ir.tasks, validReportingDate ? asOf : "");
  const reviewedTodoTaskIds = asOf === confirmedAsOf ? confirmedProgress?.reviewedTodoTaskIds ?? [] : [];
  const todoWasConfirmed = todoReview.length > 0 && todoReview.every(({ id }) => reviewedTodoTaskIds.includes(id));
  const todoConfirmed = todoReview.length > 0 && (plans.todoConfirmed ?? todoWasConfirmed);
  const draftProgress = collectTaskProgress(ir.tasks, entries, completed);
  const planningNeedsReport = accepted !== null && (
    !matchesReportedStatuses(ir.tasks, planningProgress) ||
    hasProgressReportEdits(asOfInput, draftProgress, planningProgress) ||
    todoConfirmed !== todoWasConfirmed
  );
  const projectSteps = [
    { label: ir.tasks.length ? "Xem lại danh sách công việc" : "Tạo danh sách công việc",
      detail: taskStepConfirmed ? `Đã xác nhận danh sách gồm ${ir.tasks.length} công việc.`
        : setupMethod === "ai" && assistant.step === "clarify" ? "Trả lời câu hỏi cần thiết; có thể bỏ qua câu nào bạn chưa biết."
          : setupMethod === "ai" && assistant.step === "review" ? "Rà soát danh sách AI đề xuất rồi xác nhận để tiếp tục."
            : ir.tasks.length ? `Đã có ${ir.tasks.length} công việc. Xem lại, thêm việc còn thiếu, rồi chọn tiếp theo.`
              : setupMethod === "ai" ? "Mô tả dự án để AI gợi ý danh sách việc. Bạn sẽ xem lại trước khi xác nhận."
                : setupMethod === "manual" ? "Thêm các công việc cần hoàn thành; bạn có thể nhập từng việc một."
                  : setupMethod === "template" ? "Chọn một dự án mẫu gần với nhu cầu của bạn nhất."
                    : "Chọn nhờ AI gợi ý, tự thêm công việc hoặc bắt đầu bằng một mẫu.",
      done: taskStepConfirmed && ir.tasks.length > 0 },
    { label: "Thêm thành viên", detail: members.length === 0
      ? "Thêm những người sẽ phụ trách công việc. Bạn có thể thêm nhiều người trước khi tiếp tục."
      : `Đã thêm ${members.length} thành viên. Thêm người còn lại nếu cần, rồi chọn tiếp theo.`,
      done: members.length > 0 && teamStepConfirmed },
    { label: "Chọn ngày bắt đầu", detail: !setupDatesComplete
      ? "Chọn ngày bắt đầu để ConstraintLens có thể xếp lịch cho dự án."
      : dateStepConfirmed ? `Đã xác nhận ngày bắt đầu ${formatDate(calendar.project_start_date)}.`
        : `Ngày bắt đầu đã chọn là ${formatDate(calendar.project_start_date)}. Chọn tiếp theo để phân công công việc.`,
      done: setupDatesComplete && dateStepConfirmed },
    { label: "Phân công công việc", detail: unassignedCount > 0
      ? `Còn ${unassignedCount} việc chưa có người phụ trách. Chọn người ngay trên từng thẻ ở bảng công việc.`
      : "Tất cả công việc đã có người phụ trách.", done: ir.tasks.length > 0 && unassignedCount === 0 },
    { label: planningNeedsReport ? "Cập nhật báo cáo tiến độ" : "Tính và áp dụng lịch", detail: proposal?.revision === plans.revision
      ? "Đã có lịch đề xuất. Xem lại rồi chấp nhận để tiếp tục." : planningNeedsReport
        ? "Tiến độ công việc đã đổi. Vào trang Tiến độ để báo cáo rồi tính lại lịch."
        : accepted && outdated
          ? "Thông tin dự án đã thay đổi. Hãy tính lại để cập nhật lịch." : "Tính lịch ban đầu rồi xem và chấp nhận lịch đề xuất.",
      done: accepted !== null && !outdated && !planningNeedsReport && proposal?.revision !== plans.revision },
    { label: "Cập nhật tiến độ", detail: "Ghi nhận tình hình thực tế để theo dõi và điều chỉnh lịch.", done: confirmedProgress !== null && !planningNeedsReport },
  ];
  const nextStepIndex = projectSteps.findIndex((step) => !step.done);
  const completedProjectSteps = projectSteps.filter((step) => step.done).length;
  const currentStepIndex = nextStepIndex < 0 ? projectSteps.length - 1 : nextStepIndex;
  const currentProjectStep = projectSteps[currentStepIndex];
  const projectProgressPercent = Math.round(completedProjectSteps / projectSteps.length * 100);
  // Dòng trạng thái nhỏ trên từng tấm thẻ ở thanh bên: nhìn là biết mỗi phần đang tới đâu.
  const setupStepsDone = projectSteps.slice(0, 4).filter((step) => step.done).length;
  const doneTaskCount = ir.tasks.filter((task) => task.status === "Done").length;
  const planFinish = accepted && !outdated ? assessDeadline(accepted, "9999-12-31")?.finalDate ?? null : null;
  const daysLate = accepted && !outdated ? acceptedAssessment?.daysLate ?? 0 : 0;
  const railStatus: Record<Workspace, { text: string; tone?: "good" | "warn"; meter?: number }> = {
    setup: setupStepsDone === 4 ? { text: "Đủ việc, đủ người", tone: "good" } : { text: `Xong ${setupStepsDone}/4 bước`, meter: setupStepsDone / 4 },
    planning: proposal?.revision === plans.revision ? { text: "Có lịch mới chờ duyệt", tone: "warn" }
      : accepted && outdated ? { text: "Cần tính lại lịch", tone: "warn" }
        : planFinish && daysLate > 0 ? { text: `Trễ ${daysLate} ngày`, tone: "warn" }
          : planFinish ? { text: `Xong ngày ${shortDate(planFinish)}`, tone: "good" }
            : { text: ir.tasks.length ? "Chưa xếp lịch" : "Chưa có việc" },
    recovery: ir.tasks.length ? { text: `${doneTaskCount}/${ir.tasks.length} việc xong`, meter: doneTaskCount / ir.tasks.length,
      tone: doneTaskCount === ir.tasks.length ? "good" : undefined } : { text: "Chưa có việc" },
  };
  useEffect(() => {
    if (focusTarget.current) {
      focusSection(focusTarget.current);
      focusTarget.current = null;
    }
  }, [workspace, planningView, setupStage]);
  useEffect(() => {
    if (previousAssistantStep.current !== assistant.step && workspace === "setup") {
      if (assistant.step === "review") focusSection("draft-heading");
      else if (assistant.step === "clarify") focusSection("clarification-heading");
      else if (setupStage === "tasks" && setupMethod === "ai") focusSection("planning-description");
    }
    previousAssistantStep.current = assistant.step;
  }, [assistant.step, workspace, setupStage, setupMethod]);
  function advanceToMembers() {
    if (!ir.tasks.length) {
      goTo("setup", setupMethod === "choose" ? "setup-method-heading" : "source-heading");
      return;
    }
    focusTarget.current = "setup-team-step-heading";
    setTaskStepConfirmed(true);
  }
  function advanceToDates() {
    if (!members.length) {
      goTo("setup", "setup-team-step-heading");
      return;
    }
    focusTarget.current = "calendar-heading";
    setTeamStepConfirmed(true);
    if (workspace !== "setup") setWorkspace("setup");
  }
  function advanceToPlanning() {
    if (!setupDatesComplete) {
      goTo("setup", "calendar-heading");
      return;
    }
    setDateStepConfirmed(true);
    goTo("planning", "kanban-heading");
  }
  function continueProject() {
    if (nextStepIndex === 0) {
      if (setupMethod === "manual" && ir.tasks.length > 0) advanceToMembers();
      else goTo("setup", setupMethod === "choose" ? "setup-method-heading"
        : setupMethod === "ai" ? assistant.step === "clarify" ? "clarification-heading"
          : assistant.step === "review" ? "draft-heading" : "planning-description" : "source-heading");
    }
    else if (nextStepIndex === 1) {
      if (members.length) advanceToDates();
      else goTo("setup", "setup-team-step-heading");
    }
    else if (nextStepIndex === 2) advanceToPlanning();
    else if (nextStepIndex === 3) goTo("planning", "kanban-heading");
    else if (nextStepIndex === 4 && proposal?.revision === plans.revision) goTo(proposal.source === "progress" ? "recovery" : "planning", "schedule-proposal");
    else if (nextStepIndex === 4 && planningNeedsReport) goTo("recovery", "progress-heading");
    else if (nextStepIndex === 4) {
      if (workspace !== "planning") goTo("planning", "solve-heading");
      void validateProject(true);
    }
    else goTo("recovery", "progress-heading");
  }
  const journeyActionLabel = nextStepIndex < 0 ? "Mở theo dõi tiến độ"
    : nextStepIndex === 0 ? setupMethod === "choose" ? "Chọn cách bắt đầu"
      : setupMethod === "ai" ? assistant.step === "clarify" ? "Trả lời câu hỏi AI"
        : assistant.step === "review" ? "Xem bản nháp" : "Mô tả dự án cho AI"
        : setupMethod === "manual" ? ir.tasks.length ? "Tiếp theo: thành viên" : "Thêm công việc" : "Chọn mẫu"
      : nextStepIndex === 1 ? members.length ? "Tiếp theo: chọn ngày" : "Thêm thành viên"
        : nextStepIndex === 2 ? setupDatesComplete ? "Tiếp theo: phân công" : "Chọn ngày bắt đầu"
          : nextStepIndex === 3 ? `Phân công ${unassignedCount} việc`
            : nextStepIndex === 4 && proposal?.revision === plans.revision ? "Xem lịch đề xuất"
              : nextStepIndex === 4 && planningNeedsReport ? "Đến báo cáo tiến độ"
                : nextStepIndex === 4 ? "Tính lịch" : "Cập nhật tiến độ";
  const hasCurrentProposal = proposal?.revision === plans.revision && !planningNeedsReport;
  const progressPhase = phase === "checkingProgress" || phase === "rescheduling" || phase === "preparingRecovery" ? phase : null;
  const planningPhase = progressPhase ? null : phase;
  const editedTask = editing === "new" ? newTask(ir, usedTaskIds, newTaskStatus) : editing === null ? null : ir.tasks[editing];

  const snapshot = (): SavedProject => createSnapshot({
    ir, cover, customCover, usedTaskIds: [...usedTaskIds], scheduleRevision, dateInputs, asOfInput,
    entries: [...entries], plans, workspace, setupMethod, selectedPreset,
    steps: { tasks: taskStepConfirmed, team: teamStepConfirmed, dates: dateStepConfirmed },
  });

  const hasCurrentContent = ir.tasks.length > 0 || members.length > 0 || !!dateInputs.start || plans.accepted !== null;

  useEffect(() => {
    if (memberFilter && memberFilter !== "unassigned" && !members.some((member) => member.id === memberFilter)) {
      setMemberFilter("");
    }
  }, [members, memberFilter]);

  useEffect(() => {
    let alive = true;
    void cloudApi.status().then(async (status) => {
      if (!alive) return;
      setCloudStatus(status);
      const id = linkedIdFromUrl();
      if (!id) { setCloudReady(true); return; }
      try {
        const remote = await cloudApi.load(id, loadAuth()?.token);
        if (!alive) return;
        const parsed = parseSnapshot(JSON.stringify(remote.project));
        if ("error" in parsed) throw new Error(`Dự án online không hợp lệ: ${parsed.error}`);
        const alreadyLinked = loadLink()?.id === id;
        if (hasCurrentContent && !alreadyLinked && !window.confirm(`Mở dự án "${parsed.project.ir.project_name}" từ link? Dự án đang có trên máy này sẽ được thay thế.`)) return;
        appliedCloud.current = true;
        setCloudLink({ id, version: remote.version, savedAt: remote.updated_at });
        cloudVersion.current = remote.version;
        storeLink({ id, version: remote.version, savedAt: remote.updated_at });
        applySavedProject(parsed.project, activeProjectId, "Đã mở dự án từ link chia sẻ.");
        setCloudMessage("Đã tải dự án online");
      } catch (error) {
        if (error instanceof CloudError && error.status === 401) { storeAuth(null); setCloudAuth(null); }
        setFileMessage({ tone: "error", text: error instanceof Error ? error.message : "Không mở được dự án online." });
      } finally { if (alive) setCloudReady(true); }
    }).catch(() => { if (alive) { setCloudStatus({ enabled: false, storage: null, google_client_id: null }); setCloudReady(true); } });
    return () => { alive = false; };
    // Chỉ kiểm tra link một lần khi trang mở.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!cloudAuth) return;
    let alive = true;
    void cloudApi.me(cloudAuth.token).then(() => { if (alive) void refreshMyProjects(); }).catch((error) => {
      if (!alive) return;
      if (error instanceof CloudError && error.status === 401) { storeAuth(null); setCloudAuth(null); setCloudMessage("Phiên đăng nhập hết hạn. Hãy đăng nhập lại."); }
      else setCloudMessage(error instanceof Error ? error.message : "Không kiểm tra được tài khoản.");
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudAuth]);

  useEffect(() => {
    if (initialInstance.current === instance) return;
    initialInstance.current = instance;
    if (appliedCloud.current) { appliedCloud.current = false; return; }
    setCloudLink(null); storeLink(null); showLinkInAddressBar(null);
    setCloudMessage(""); lastCloudKey.current = "";
  }, [instance]);

  useEffect(() => {
    if (!cloudReady || !cloudStatus?.enabled || !cloudLink) return;
    const timer = window.setTimeout(async () => {
      const current = snapshot();
      const key = contentKey(current);
      if (!current.ir.tasks.length && !current.ir.members?.length) return;
      if (key === lastCloudKey.current) return;
      setCloudMessage("Đang lưu online…");
      try {
        const saved = await cloudApi.save(cloudLink.id, current, cloudVersion.current, cloudAuth?.token);
        cloudVersion.current = saved.version;
        lastCloudKey.current = key;
        const updated = { ...cloudLink, version: saved.version, savedAt: saved.updated_at };
        setCloudLink(updated); storeLink(updated);
        setCloudMessage(`Đã lưu online lúc ${new Date(saved.updated_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`);
        setCloudConflict(false);
      } catch (error) {
        if (error instanceof CloudError && error.status === 401) { storeAuth(null); setCloudAuth(null); setCloudMessage("Phiên đăng nhập hết hạn. Hãy đăng nhập lại."); }
        else if (error instanceof CloudError && error.status === 409) { setCloudConflict(true); setCloudMessage("Có bản mới hơn trên mạng. Chọn cách xử lý bên dưới."); }
        else setCloudMessage(error instanceof Error ? error.message : "Chưa lưu được online.");
      }
    }, 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudReady, cloudStatus, cloudLink, cloudAuth, project, dateInputs, asOfInput, entries, plans, workspace, setupMethod, selectedPreset, taskStepConfirmed, teamStepConfirmed, dateStepConfirmed]);

  useEffect(() => {
    if (cloudAuth || !cloudStatus?.google_client_id || !googleButton.current) return;
    let active = true;
    void loadGoogleIdentity().then((google) => {
      if (!active || !googleButton.current || !cloudStatus.google_client_id) return;
      google.initialize({ client_id: cloudStatus.google_client_id, callback: async ({ credential }) => {
        try { const auth = await cloudApi.login(credential); storeAuth(auth); setCloudAuth(auth); }
        catch (error) { setCloudMessage(error instanceof Error ? error.message : "Đăng nhập Google chưa thành công."); }
      } });
      googleButton.current.replaceChildren();
      google.renderButton(googleButton.current, { theme: "outline", size: "medium", text: "signin", shape: "pill", locale: "vi" });
    }).catch((error) => setCloudMessage(error instanceof Error ? error.message : "Không tải được Google."));
    return () => { active = false; };
  }, [cloudAuth, cloudStatus]);

  useEffect(() => {
    // Tự lưu sau mỗi thay đổi; gom các thay đổi liên tiếp để không ghi bộ nhớ quá thường xuyên.
    const timer = window.setTimeout(() => {
      if (!hasCurrentContent) {
        if (!library || library.items.length === 0 || (library.items.length === 1 && library.items[0].id === activeProjectId)) {
          clearProjectLibrary();
          setLibrary(null);
          setSaveOutcome(null);
        }
        return;
      }
      const nextLibrary = upsertLibraryProject(library, activeProjectId, snapshot());
      setLibrary(nextLibrary);
      setSaveOutcome(storeProjectLibrary(nextLibrary));
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, dateInputs, asOfInput, entries, plans, workspace, setupMethod, selectedPreset, taskStepConfirmed, teamStepConfirmed, dateStepConfirmed, activeProjectId]);

  useEffect(() => {
    if (fileMessage?.tone !== "success") return;
    const timer = window.setTimeout(() => setFileMessage(null), 6000);
    return () => window.clearTimeout(timer);
  }, [fileMessage]);

  function currentEditSnapshot(): EditSnapshot {
    return { ir, dateInputs, asOfInput, entries: [...entries] };
  }

  function applyEditSnapshot(target: EditSnapshot) {
    editVersion.current += 1;
    invalidateProposal();
    setProject((current) => ({
      ...current,
      ir: target.ir,
      usedTaskIds: new Set([...current.usedTaskIds, ...target.ir.tasks.map(({ id }) => id)]),
      scheduleRevision: current.scheduleRevision + 1,
      dirty: true,
    }));
    setDateInputs(target.dateInputs);
    setAsOfInput(target.asOfInput);
    setEntries(new Map(target.entries));
  }

  function undo() {
    const result = undoHistory(history, currentEditSnapshot());
    if (!result) return;
    setHistory(result.stack);
    setFileMessage(null);
    applyEditSnapshot(result.value);
  }

  function redo() {
    const result = redoHistory(history, currentEditSnapshot());
    if (!result) return;
    setHistory(result.stack);
    setFileMessage(null);
    applyEditSnapshot(result.value);
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, select, [contenteditable='true']") || document.querySelector("dialog[open]"))) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        if (history.past.length === 0) return;
        event.preventDefault();
        undo();
      } else if (key === "y" || (key === "z" && event.shiftKey)) {
        if (history.future.length === 0) return;
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, ir, dateInputs, asOfInput, entries]);

  function commitCurrentToLibrary() {
    if (!hasCurrentContent) return library;
    const nextLibrary = upsertLibraryProject(library, activeProjectId, snapshot());
    setLibrary(nextLibrary);
    setSaveOutcome(storeProjectLibrary(nextLibrary));
    return nextLibrary;
  }

  function applySavedProject(saved: SavedProject, nextId: string, messageText?: string) {
    assistant.cancelRequest();
    editVersion.current += 1;
    cancelScheduling();
    setActiveProjectId(nextId);
    setProject((current) => projectStateFrom(saved, current.instance + 1));
    setSelectedPreset(saved.selectedPreset);
    setSetupMethod(saved.setupMethod);
    setTaskStepConfirmed(saved.steps.tasks);
    setTeamStepConfirmed(saved.steps.team);
    setDateStepConfirmed(saved.steps.dates);
    setHasPlanningResult(false);
    dispatchPlan({ type: "restore", state: { ...saved.plans, proposal: null } });
    setFeedback(null);
    setProgressFeedback(null);
    setAutoAssignSummary(null);
    setRescueOptions(null);
    setRescueError("");
    setEditing(null);
    setRenamingProject(null);
    setHistory(emptyHistory());
    setMemberFilter("");
    setCriticalOnly(false);
    setDateInputs(saved.dateInputs);
    setAsOfInput(saved.asOfInput);
    setEntries(new Map(saved.entries));
    if (messageText) {
      const taskIds = new Set(saved.ir.tasks.map((task) => task.id));
      const orphanDeps = saved.ir.tasks.flatMap((task) => task.dependencies.filter((depId) => !taskIds.has(depId)).map((depId) => `${task.id} → ${depId}`));
      setFileMessage(orphanDeps.length
        ? { tone: "error", text: `Đã mở dự án "${saved.ir.project_name}", nhưng phát hiện phụ thuộc không tồn tại (${orphanDeps.join(", ")}). Hãy kiểm tra lại trước khi lập lịch.` }
        : { tone: "success", text: messageText });
    }
    setWorkspace(saved.workspace);
  }

  function switchProject(id: string) {
    if (id === activeProjectId) return;
    const synced = commitCurrentToLibrary();
    const target = synced?.items.find((item) => item.id === id);
    if (!target) return;
    const nextLib: ProjectLibrary = { activeId: id, items: synced!.items };
    setLibrary(nextLib);
    setSaveOutcome(storeProjectLibrary(nextLib));
    setFileMessage(null);
    applySavedProject(target.project, id);
  }

  function createProjectInLibrary() {
    commitCurrentToLibrary();
    assistant.cancelRequest();
    const nextId = makeProjectId();
    setActiveProjectId(nextId);
    setSetupMethod("choose");
    loadProject(EMPTY_PROJECT, "");
    goTo("setup", "setup-method-heading");
  }

  function duplicateProjectInLibrary(sourceId: string) {
    const synced = commitCurrentToLibrary();
    if (!synced) return;
    const nextId = makeProjectId();
    const nextLib = duplicateLibraryProject(synced, sourceId, nextId);
    if (!nextLib) return;
    const created = nextLib.items.find((item) => item.id === nextId);
    if (!created) return;
    setLibrary(nextLib);
    setSaveOutcome(storeProjectLibrary(nextLib));
    applySavedProject(created.project, nextId);
    setFileMessage({ tone: "success", text: `Đã nhân bản thành "${created.project.ir.project_name}".` });
  }

  function deleteProjectFromLibrary(id: string) {
    const synced = commitCurrentToLibrary();
    if (!synced) return;
    const target = synced.items.find((item) => item.id === id);
    if (!target || !window.confirm(`Xóa dự án "${target.project.ir.project_name}" khỏi danh sách đã lưu trên trình duyệt?`)) return;
    const nextLib = deleteLibraryProject(synced, id);
    if (!nextLib) {
      clearProjectLibrary();
      setLibrary(null);
      setSaveOutcome(null);
      const nextId = makeProjectId();
      setActiveProjectId(nextId);
      setSetupMethod("choose");
      loadProject(EMPTY_PROJECT, "");
      goTo("setup", "setup-method-heading");
      return;
    }
    setLibrary(nextLib);
    setSaveOutcome(storeProjectLibrary(nextLib));
    if (id === activeProjectId) {
      const fallback = nextLib.items.find((item) => item.id === nextLib.activeId) ?? nextLib.items[0];
      applySavedProject(fallback.project, fallback.id);
    }
  }

  function exportProject() {
    const blob = new Blob([JSON.stringify(snapshot(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exportFileName(ir.project_name);
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFileMessage({ tone: "success", text: `Đã xuất ${link.download}.` });
  }

  useEffect(() => {
    // Bấm ra ngoài hoặc nhấn Esc thì tờ chia sẻ tự gấp lại.
    const close = (event: Event) => {
      for (const panel of [sharePanel.current, accountPanel.current]) {
        if (!panel?.open) continue;
        if (event instanceof KeyboardEvent ? event.key === "Escape" : !panel.contains(event.target as Node)) panel.removeAttribute("open");
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, []);

  async function createCloudLink() {
    setCloudBusy(true);
    try {
      const created = await cloudApi.create(snapshot(), cloudAuth?.token);
      const link = { id: created.id, version: created.version, savedAt: created.updated_at };
      setCloudLink(link); storeLink(link); cloudVersion.current = created.version;
      lastCloudKey.current = contentKey(snapshot()); showLinkInAddressBar(created.id);
      setCloudMessage("Đã lưu online, giờ chép link gửi nhóm nhé"); setCloudConflict(false);
    } catch (error) {
      if (error instanceof CloudError && error.status === 401) { storeAuth(null); setCloudAuth(null); }
      setCloudMessage(error instanceof Error ? error.message : "Chưa tạo được link chia sẻ.");
    } finally { setCloudBusy(false); }
  }

  async function reloadCloudVersion() {
    if (!cloudLink) return;
    setCloudBusy(true);
    try {
      const remote = await cloudApi.load(cloudLink.id, cloudAuth?.token);
      const parsed = parseSnapshot(JSON.stringify(remote.project));
      if ("error" in parsed) throw new Error(parsed.error);
      appliedCloud.current = true;
      cloudVersion.current = remote.version;
      const link = { id: cloudLink.id, version: remote.version, savedAt: remote.updated_at };
      setCloudLink(link); storeLink(link); lastCloudKey.current = contentKey(parsed.project);
      applySavedProject(parsed.project, activeProjectId, "Đã tải bản mới nhất từ online."); setCloudConflict(false); setCloudMessage("Đã tải bản mới nhất");
    } catch (error) {
      if (error instanceof CloudError && error.status === 401) { storeAuth(null); setCloudAuth(null); }
      setCloudMessage(error instanceof Error ? error.message : "Không tải được bản mới nhất.");
    }
    finally { setCloudBusy(false); }
  }

  async function forceCloudSave() {
    if (!cloudLink) return;
    setCloudBusy(true);
    try {
      const saved = await cloudApi.save(cloudLink.id, snapshot(), cloudVersion.current, cloudAuth?.token, true);
      cloudVersion.current = saved.version;
      const updated = { ...cloudLink, version: saved.version, savedAt: saved.updated_at };
      setCloudLink(updated); storeLink(updated); lastCloudKey.current = contentKey(snapshot());
      setCloudConflict(false); setCloudMessage("Đã giữ bản của bạn và lưu online");
    } catch (error) {
      if (error instanceof CloudError && error.status === 401) { storeAuth(null); setCloudAuth(null); }
      setCloudMessage(error instanceof Error ? error.message : "Chưa lưu được bản của bạn.");
    } finally { setCloudBusy(false); }
  }

  async function refreshMyProjects() {
    if (!cloudAuth) return;
    try { setMyProjects(await cloudApi.mine(cloudAuth.token)); }
    catch (error) {
      if (error instanceof CloudError && error.status === 401) { storeAuth(null); setCloudAuth(null); setCloudMessage("Phiên đăng nhập hết hạn. Hãy đăng nhập lại."); }
      else setCloudMessage(error instanceof Error ? error.message : "Không tải được danh sách dự án.");
    }
  }

  async function removeMyProject(id: string) {
    if (!cloudAuth || !window.confirm("Xoá hẳn dự án online này? Người có link sẽ không mở được nữa.")) return;
    try {
      await cloudApi.remove(id, cloudAuth.token);
      setMyProjects((items) => items.filter((item) => item.id !== id));
      if (cloudLink?.id === id) { storeLink(null); setCloudLink(null); showLinkInAddressBar(null); }
    } catch (error) {
      if (error instanceof CloudError && error.status === 401) { storeAuth(null); setCloudAuth(null); }
      setCloudMessage(error instanceof Error ? error.message : "Không xoá được dự án.");
    }
  }

  function logoutGoogle() {
    void loadGoogleIdentity().then((google) => google.disableAutoSelect()).catch(() => undefined);
    storeAuth(null); setCloudAuth(null); setMyProjects([]);
  }

  async function importProject(file?: File) {
    if (!file) return;
    setFileMessage(null);
    const parsed = parseSnapshot(await file.text());
    if ("error" in parsed) {
      setFileMessage({ tone: "error", text: `Không mở được file. ${parsed.error}` });
      return;
    }
    if (!confirmReplace()) return;
    const saved = parsed.project;
    applySavedProject(saved, activeProjectId, `Đã mở dự án "${saved.ir.project_name}".`);
    goTo(saved.workspace);
  }

  useEffect(() => {
    const controller = new AbortController();
    request<PresetsMap>("/api/presets", { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setPresets(data); })
      .catch((error) => { if (!controller.signal.aborted) setPresetError(errorMessage(error)); });
    return () => controller.abort();
  }, [presetRequest]);

  useEffect(() => () => {
    activeRequest.current?.abort();
  }, []);

  function cancelScheduling() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setPhase(null);
  }

  function invalidateProposal(todoConfirmed: boolean | null = null) {
    cancelScheduling();
    dispatchPlan({ type: "inputsChanged", todoConfirmed });
    setFeedback(null);
    setProgressFeedback(null);
    setRescueOptions(null);
    setRescueError("");
  }

  function changeProject(update: (current: SchedulingIR) => SchedulingIR, affectsSchedule = true, logAction?: string) {
    setHistory((current) => pushHistory(current, currentEditSnapshot()));
    editVersion.current += 1;
    invalidateProposal();
    setProject((current) => {
      const updatedIr = update(current.ir);
      const next = logAction
        ? { ...updatedIr, activity_log: appendActivityEntry(updatedIr.activity_log, logAction) }
        : updatedIr;
      // Giữ mã đã dùng kể cả khi công việc không còn trong danh sách hiện tại.
      const newIds = next.tasks.map(({ id }) => id).filter((id) => !current.usedTaskIds.has(id));
      return {
        ...current,
        ir: next,
        usedTaskIds: newIds.length ? new Set([...current.usedTaskIds, ...newIds]) : current.usedTaskIds,
        scheduleRevision: current.scheduleRevision + Number(affectsSchedule),
        dirty: true,
      };
    });
  }

  function changeCalendar(field: keyof typeof EMPTY_DATES, value: string) {
    if (dateInputs[field] === value) return;
    changeProject((current) => current, false);
    setDateInputs((current) => ({ ...current, [field]: value }));
  }

  function loadProject(next: SchedulingIR, preset: string, confirmTaskStep = false) {
    editVersion.current += 1;
    cancelScheduling();
    setProject((current) => ({
      ir: next,
      cover: presetCover(preset),
      customCover: null,
      usedTaskIds: new Set(next.tasks.map(({ id }) => id)),
      instance: current.instance + 1,
      scheduleRevision: current.scheduleRevision + 1,
      dirty: false,
    }));
    setSelectedPreset(preset);
    setTaskStepConfirmed(confirmTaskStep);
    setTeamStepConfirmed(false);
    setDateStepConfirmed(false);
    setHasPlanningResult(false);
    dispatchPlan({ type: "reset" });
    setFeedback(null);
    setProgressFeedback(null);
    setFileMessage(null);
    setAutoAssignSummary(null);
    setRescueOptions(null);
    setRescueError("");
    setEditing(null);
    setRenamingProject(null);
    setHistory(emptyHistory());
    setMemberFilter("");
    setCriticalOnly(false);
    setDateInputs(EMPTY_DATES);
    setAsOfInput("");
    setEntries(new Map());
  }

  function choosePreset(name: string) {
    if (!confirmReplace()) return;
    assistant.cancelRequest();
    setSetupMethod("template");
    loadProject(presets[name], name, true);
  }

  function tryDemoProject() {
    const name = presets[DEMO_TEMPLATE] ? DEMO_TEMPLATE : Object.keys(presets)[0];
    if (!name || !confirmReplace()) return;
    assistant.cancelRequest();
    const demo = buildDemoProject(presets[name]);
    const iso = (day: Date) => `${String(day.getDate()).padStart(2, "0")}/${String(day.getMonth() + 1).padStart(2, "0")}/${day.getFullYear()}`;
    const today = new Date();
    const deadline = new Date(today);
    // Bốn tuần: đủ kịp nếu chia việc khéo, nhưng sát để thấy rõ chuỗi việc quyết định ngày xong.
    deadline.setDate(today.getDate() + 27);
    setSetupMethod("template");
    loadProject(demo, name, true);
    setDateInputs({ start: iso(today), deadline: iso(deadline) });
    setTeamStepConfirmed(true);
    setDateStepConfirmed(true);
    goTo("planning", "kanban-heading");
  }

  function changeCover(nextCover: ProjectCover) {
    setProject((current) => ({ ...current, cover: nextCover }));
    setCoverUploadError("");
  }

  function uploadProjectCover(file?: File) {
    setCoverUploadError("");
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setCoverUploadError("Chọn ảnh JPG, PNG hoặc WebP nhé.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setCoverUploadError("Ảnh hơi lớn. Hãy chọn ảnh dưới 5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setProject((current) => ({ ...current, cover: "custom", customCover: reader.result as string }));
        coverPicker.current?.removeAttribute("open");
      } else setCoverUploadError("Không đọc được ảnh này. Hãy chọn ảnh khác.");
    };
    reader.onerror = () => setCoverUploadError("Không đọc được ảnh này. Hãy chọn ảnh khác.");
    reader.readAsDataURL(file);
  }

  function startBlankProject() {
    if (!confirmReplace()) return;
    assistant.cancelRequest();
    setSetupMethod("choose");
    loadProject(EMPTY_PROJECT, "");
  }

  function chooseSetupMethod(method: "ai" | "manual" | "template") {
    assistant.cancelRequest();
    assistant.describe();
    setTaskStepConfirmed(false);
    setTeamStepConfirmed(false);
    setDateStepConfirmed(false);
    setSetupMethod(method);
  }

  function confirmReplace() {
    return !dirty || window.confirm("Thay thế dự án hiện tại và bỏ các thay đổi đang chỉnh sửa?");
  }

  async function validateProject(solve: boolean) {
    if (activeRequest.current || localErrors.length || (solve && planningNeedsReport)) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    const { signal } = controller;
    const startedAt = performance.now();
    setPhase(solve ? "validatingSchedule" : "validating");
    setFeedback(null);
    if (solve) setProgressFeedback(null);
    const report = (message: string, errors: string[] = []) =>
      setFeedback(schedulingFeedback(message, friendlyErrors(errors, ir.tasks), solve && hasCurrentProposal));
    try {
      const validation = await post<ValidateResponse>("/api/validate?require_assignments=true", ir, signal);
      if (signal.aborted) return;
      if (!validation.valid) {
        report("Sửa dữ liệu dự án", validation.errors);
        return;
      }
      if (!solve) {
        report("Dự án hợp lệ và có thể lập lịch.");
        return;
      }

      setPhase("solving");
      if (planningProgress) {
        await solveFromProgress(planningProgress, "planning", startedAt, signal, report);
        return;
      }
      const body: SolveRequest = { ir, scheduling_mode: "member", calendar };
      const { result: solved, calendar: solvedCalendar, trace } = await post<SolveResponse>("/api/solve", body, signal);
      if (signal.aborted) return;
      if (solved.scheduling_mode !== "member") {
        report("Không thể hiển thị lịch", ["API cần trả về lịch theo thành viên. Kiểm tra phiên bản máy chủ."]);
      } else if (!hasSolution(solved.status)) {
        report(`Không thể lập lịch (${solved.status})`, solved.errors.length ? solved.errors : ["Kiểm tra dự án và thử lại."]);
      } else if (!solvedCalendar?.final_work_date || !isCalendarDate(solvedCalendar.final_work_date) || !solved.scheduled_tasks.length) {
        report("Không thể hiển thị lịch", ["API chưa trả về lịch theo ngày. Kiểm tra phiên bản máy chủ."]);
      } else {
        if (!(await prepareScheduleResult(startedAt, signal, () => setPhase("preparingSchedule")))) return;
        dispatchPlan({ type: "propose", revision: plans.revision, plan: {
          calendar: solvedCalendar, status: solved.status, scheduledTasks: solved.scheduled_tasks,
          solveTimeMs: solved.solve_time_ms, tasks: ir.tasks, members,
          workCalendar: { exclude_weekends: workCalendar.exclude_weekends, holidays: [...workCalendar.holidays] },
          scheduleRevision, recovery: null, trace,
        } });
        setHasPlanningResult(true);
        report("Đã tính xong lịch đề xuất.");
      }
    } catch (error) {
      if (!signal.aborted) report("Yêu cầu lập lịch chưa hoàn tất", [errorMessage(error)]);
    } finally {
      if (!signal.aborted && activeRequest.current === controller) {
        activeRequest.current = null;
        setPhase(null);
      }
    }
  }

  async function solveFromProgress(snapshot: ProgressSnapshot, source: "planning" | "progress", startedAt: number,
    signal: AbortSignal, report: (message: string, errors?: string[]) => void) {
    const revised = await post<RescheduleResult>("/api/reschedule", { ir, calendar, progress: snapshot }, signal);
    if (signal.aborted) return;
    if (!hasSolution(revised.status)) {
      const message = revised.status === "INVALID_INPUT" ? (source === "planning" ? "Kế hoạch không phù hợp với tiến độ đã xác nhận" : "Còn vài chỗ cần sửa")
        : revised.status === "INFEASIBLE" ? "Không có lịch khả thi với các ràng buộc hiện tại (INFEASIBLE)"
        : `Chưa tìm được lịch đề xuất (${revised.status})`;
      report(message, [...revised.errors, "Lịch đang áp dụng vẫn được giữ."]);
      return;
    }
    if (!revised.final_work_date || !isCalendarDate(revised.final_work_date)) {
      report("Không thể hiển thị lịch", ["API chưa trả về ngày hoàn thành hợp lệ. Hãy thử lại."]);
      return;
    }
    if (revised.progress_as_of_date !== snapshot.progress_as_of_date ||
      (!revised.scheduled_tasks.length && !revised.completed_tasks.length)) {
      report("Không thể hiển thị lịch", ["Kết quả lập lịch không khớp với báo cáo đã gửi. Hãy thử lại."]);
      return;
    }
    const preparing = source === "planning" ? "preparingSchedule" : "preparingRecovery";
    if (!(await prepareScheduleResult(startedAt, signal, () => setPhase(preparing)))) return;
    const { status, scheduled_tasks, solve_time_ms, errors: _errors, ...rest } = revised;
    const { progress_as_of_date, replanning_start_day, replanning_start_date, remaining_horizon_days, completed_tasks, ...finish } = rest;
    const confirmation = source === "progress" ? {
      snapshot, completedTasks: completed_tasks, reviewedTodoTaskIds: todoReview.map(({ id }) => id),
    } : undefined;
    dispatchPlan({ type: "propose", revision: plans.revision, confirmation, plan: {
      calendar: finish, status, scheduledTasks: scheduled_tasks, solveTimeMs: solve_time_ms,
      tasks: ir.tasks, members,
      workCalendar: { exclude_weekends: workCalendar.exclude_weekends, holidays: [...workCalendar.holidays] },
      scheduleRevision,
      recovery: { progress_as_of_date, replanning_start_day, replanning_start_date, remaining_horizon_days, completed_tasks },
    } });
    if (source === "planning") setHasPlanningResult(true);
    report("Đã tính xong lịch đề xuất.");
  }

  async function requestRecovery(solve: boolean) {
    if (activeRequest.current || !accepted || localErrors.length || !validReportingDate) return;
    if (solve && todoReview.length > 0 && !todoConfirmed) return;
    const { taskProgress, errors } = draftProgress;
    const report = (message: string, errors: string[] = []) =>
      setProgressFeedback(schedulingFeedback(message, friendlyErrors(errors, ir.tasks), solve && hasCurrentProposal));
    if (errors.length) {
      report("Còn vài chỗ cần sửa", errors);
      return;
    }

    const controller = new AbortController();
    activeRequest.current = controller;
    const { signal } = controller;
    const startedAt = performance.now();
    setPhase(solve ? "rescheduling" : "checkingProgress");
    setProgressFeedback(null);
    if (solve) setFeedback(null);
    const payload: RescheduleRequest = { ir, calendar, progress: { progress_as_of_date: asOf, task_progress: taskProgress } };
    try {
      if (!solve) {
        const validation = await post<ValidateResponse>("/api/reschedule/validate", payload, signal);
        if (!signal.aborted) report(validation.valid ? "Tiến độ hợp lệ." : "Còn vài chỗ cần sửa", validation.errors);
        return;
      }
      await solveFromProgress(payload.progress, "progress", startedAt, signal, report);
    } catch (error) {
      if (!signal.aborted) report("Yêu cầu lập lại lịch chưa hoàn tất", [errorMessage(error)]);
    } finally {
      if (!signal.aborted && activeRequest.current === controller) {
        activeRequest.current = null;
        setPhase(null);
      }
    }
  }

  function changeMemberAvatar(id: string, avatar: MemberAvatar) {
    // Đổi màu/hình chỉ là trang trí: không làm lịch đã tính bị coi là cũ.
    changeProject((current) => ({ ...current, members: current.members?.map((member) => member.id === id ? { ...member, avatar } : member) }), false);
  }

  function addMember(name: string) {
    let id: string;
    do {
      id = `member-${nextMemberId.current++}`;
    } while (members.some((member) => member.id === id));
    // Tên người Việt luôn viết hoa chữ đầu mỗi từ: "bình an" -> "Bình An" (giữ nguyên các chữ khác).
    const tidy = niceName(name);
    changeProject(
      (current) => ({ ...current, members: [...(current.members ?? []), { id, name: tidy, skills: [], unavailable_ranges: [] }] }),
      true,
      `Thêm thành viên "${tidy}" vào nhóm`,
    );
  }

  function updateMember(id: string, patch: Partial<ProjectMember>) {
    changeProject((current) => ({
      ...current,
      members: current.members?.map((member) => member.id === id ? { ...member, ...patch } : member),
    }));
  }

  const workCalendar: WorkCalendarConfig = ir.work_calendar ?? { exclude_weekends: false, holidays: [] };

  function updateWorkCalendar(patch: Partial<WorkCalendarConfig>) {
    changeProject((current) => ({
      ...current,
      work_calendar: { ...(current.work_calendar ?? { exclude_weekends: false, holidays: [] }), ...patch },
    }));
  }

  function addHoliday() {
    const iso = parseDateInput(holidayInput);
    if (!iso) {
      setHolidayError("Nhập ngày lễ hợp lệ theo DD/MM/YYYY.");
      return;
    }
    if (workCalendar.holidays.includes(iso)) {
      setHolidayError(`Ngày ${formatDate(iso)} đã có trong danh sách ngày lễ.`);
      return;
    }
    setHolidayError("");
    updateWorkCalendar({ holidays: [...workCalendar.holidays, iso].sort() });
    setHolidayInput("");
  }

  function removeHoliday(iso: string) {
    updateWorkCalendar({ holidays: workCalendar.holidays.filter((day) => day !== iso) });
  }

  async function runAutoAssign(reassignExisting: boolean) {
    if (autoAssignBusy || !members.length || !ir.tasks.length) return;
    setAutoAssignBusy(true);
    setAutoAssignSummary(null);
    setFeedback(null);
    try {
      const response = await post<AutoAssignResponse>("/api/auto-assign", {
        ir,
        calendar: calendar.project_start_date ? calendar : null,
        reassign_existing: reassignExisting,
        locked_task_ids: [...lockedTasks],
      });
      if (response.status !== "OPTIMAL" && response.status !== "FEASIBLE") {
        setFeedback({ message: "Chưa tự động phân công được", errors: response.errors.length ? response.errors : ["Kiểm tra lại dữ liệu dự án."] });
        return;
      }
      changeProject((current) => ({
        ...current,
        tasks: current.tasks.map((task) => {
          const nextAssignee = response.assignments[task.id];
          if (!nextAssignee || lockedTasks.has(task.id) || taskAssigneeIds(task).length > 1) return task;
          return { ...task, assignee_id: nextAssignee, assignee_ids: [] };
        }),
      }));
      const changedCount = response.changes.length;
      const summary = changedCount > 0
        ? `Máy đã chia lại ${changedCount} công việc · Dự kiến xong trong ${response.makespan} ngày · Người nhiều nhất hơn người ít nhất ${response.workload_spread} ngày việc.`
        : `Phân công hiện tại đã tối ưu (${response.makespan} ngày · độ chênh tải ${response.workload_spread} ngày).`;
      setAutoAssignSummary({ message: summary, warnings: response.warnings });
    } catch (error) {
      setFeedback({ message: "Chưa tự động phân công được", errors: [errorMessage(error)] });
    } finally {
      setAutoAssignBusy(false);
    }
  }

  async function findDeadlineRescue() {
    if (rescueLoading || !calendar.project_start_date || !calendar.target_deadline_date) return;
    setRescueLoading(true);
    setRescueError("");
    setRescueOptions(null);
    try {
      const response = await post<RescueResponse>("/api/rescue", {
        ir,
        calendar,
        locked_task_ids: [...lockedTasks],
      });
      if (!response.options.length) {
        setRescueError("Chưa tìm thấy phương án cứu hạn khả thi khác.");
      } else {
        setRescueOptions(response.options);
      }
    } catch (error) {
      setRescueError(errorMessage(error));
    } finally {
      setRescueLoading(false);
    }
  }

  function applyRescueOption(option: RescueOption) {
    const { patch } = option;
    if (patch.new_deadline) {
      changeCalendar("deadline", formatDate(patch.new_deadline));
    }
    if (patch.add_member || patch.assignments || patch.duration_updates) {
      changeProject((current) => {
        const nextMembers = patch.add_member && !(current.members ?? []).some((m) => m.id === patch.add_member!.id)
          ? [...(current.members ?? []), patch.add_member]
          : (current.members ?? []);
        const nextTasks = current.tasks.map((task) => {
          if (lockedTasks.has(task.id)) return task;
          let updated = task;
          if (patch.assignments?.[task.id] && taskAssigneeIds(task).length <= 1) {
            updated = { ...updated, assignee_id: patch.assignments[task.id], assignee_ids: [] };
          }
          if (patch.duration_updates?.[task.id]) updated = { ...updated, duration: patch.duration_updates[task.id] };
          return updated;
        });
        return {
          ...current,
          members: nextMembers,
          team_capacity: Math.max(current.team_capacity, nextMembers.length || 1),
          tasks: nextTasks,
        };
      });
    }
    setRescueOptions(null);
    setFileMessage({ tone: "success", text: `Đã áp dụng phương án "${option.title}". Bấm Lập lịch lại để xem kết quả mới.` });
  }

  function applyWhatIfScenario(simulatedIr: SchedulingIR, summary: string) {
    changeProject(() => simulatedIr);
    setPlanningView("board");
    setFileMessage({ tone: "success", text: `Đã áp dụng kịch bản mô phỏng (${summary}) Bấm Lập lịch lại để cập nhật lịch.` });
  }

  function replaceTaskWithSubtasks(index: number, drafts: SubtaskDraft[]) {
    const original = ir.tasks[index];
    if (!original || completed.has(original.id) || drafts.length === 0) return;
    changeProject((current) => {
      const target = current.tasks[index];
      if (!target) return current;
      const taken = new Set([...usedTaskIds, ...current.tasks.map((t) => t.id)]);
      let nextNum = current.tasks.length + 1;
      const created: Task[] = [];
      for (let i = 0; i < drafts.length; i += 1) {
        const sub = drafts[i];
        while (taken.has(`T${nextNum}`)) nextNum += 1;
        const id = `T${nextNum}`;
        taken.add(id);
        const deps = i === 0 || !sub.depends_on_previous
          ? [...target.dependencies]
          : [created[i - 1].id];
        created.push({
          id,
          name: sub.name.trim(),
          duration: Math.max(1, sub.duration),
          dependencies: deps,
          kanban_stage: target.kanban_stage,
          category: taskCategory(target),
          status: "To Do",
          assignee_id: target.assignee_id ?? null,
          assignee_ids: target.assignee_ids ? [...target.assignee_ids] : [],
          required_skills: sub.required_skills.length > 0 ? [...sub.required_skills] : [...(target.required_skills ?? [])],
        });
      }
      const lastId = created[created.length - 1].id;
      const replaced = [
        ...current.tasks.slice(0, index),
        ...created,
        ...current.tasks.slice(index + 1),
      ].map((t) => (
        t.dependencies.includes(target.id)
          ? { ...t, dependencies: [...new Set(t.dependencies.map((d) => d === target.id ? lastId : d))] }
          : t
      ));
      return { ...current, tasks: replaced };
    });
    setFileMessage({ tone: "success", text: `Đã chia "${original.name}" thành ${drafts.length} việc nhỏ và nối lại các phụ thuộc.` });
  }

  function applyStandupUpdates(updates: StandupTaskUpdate[]) {
    if (!updates.length) return;
    const byId = new Map(updates.map((u) => [u.task_id, u]));
    changeProject((current) => ({
      ...current,
      tasks: current.tasks.map((task) => {
        const upd = byId.get(task.id);
        if (!upd || completed.has(task.id)) return task;
        return { ...task, status: upd.suggested_status };
      }),
    }), false);
    setEntries((current) => {
      const next = new Map(current);
      for (const upd of updates) {
        if (completed.has(upd.task_id)) continue;
        if (upd.suggested_status === "Done" && upd.actual_finish_date) {
          next.set(upd.task_id, formatDate(upd.actual_finish_date));
        } else if (upd.suggested_status === "Doing" && upd.remaining_duration) {
          next.set(upd.task_id, String(upd.remaining_duration));
        }
      }
      return next;
    });
    setFileMessage({ tone: "success", text: `Đã điền nháp ${updates.length} cập nhật tiến độ từ ghi chú. Kiểm tra lại rồi bấm Xếp lại lịch nhé.` });
  }

  function generateWeeklyReport(tone: "messenger" | "report") {
    const activePlan = proposal?.plan ?? accepted;
    const safeCalendar: ProjectCalendar = {
      project_start_date: calendar.project_start_date || activePlan?.calendar.project_start_date || todayIso(),
      target_deadline_date: calendar.target_deadline_date || activePlan?.calendar.target_deadline_date || null,
    };
    return post<WeeklyReportResponse>("/api/ai/weekly-report", {
      ir,
      calendar: safeCalendar,
      scheduled_tasks: activePlan?.scheduledTasks ?? [],
      completed_tasks: activePlan?.recovery?.completed_tasks ?? [],
      tone,
    });
  }

  function updateTask(index: number, patch: Partial<Task>, affectsSchedule = true) {
    const task = ir.tasks[index];
    if (completed.has(task.id)) return;
    if (patch.status && patch.status !== (task.status ?? "To Do")) {
      setEntries((current) => { const next = new Map(current); next.delete(task.id); return next; });
    }
    const memberMap = new Map(members.map((m) => [m.id, m.name]));
    const logParts: string[] = [];
    if (patch.status && patch.status !== (task.status ?? "To Do")) {
      const label = patch.status === "Done" ? "Xong" : patch.status === "Doing" ? "Đang làm" : "Cần làm";
      logParts.push(`Chuyển "${task.id} ${task.name}" sang ${label}`);
    }
    if ("assignee_id" in patch && (patch.assignee_id ?? null) !== (task.assignee_id ?? null)) {
      const nextName = patch.assignee_id ? (memberMap.get(patch.assignee_id) ?? patch.assignee_id) : "Chưa phân công";
      logParts.push(`Giao "${task.id} ${task.name}" cho ${nextName}`);
    }
    changeProject((current) => {
      const target = current.tasks[index];
      if (!target) return current;
      if (patch.status && patch.status !== "To Do") {
        const hasUnfinishedDep = target.dependencies.some((depId) => {
          const dep = current.tasks.find((item) => item.id === depId);
          return dep && (dep.status ?? "To Do") !== "Done";
        });
        if (hasUnfinishedDep) return current;
      }
      if ((target.status ?? "To Do") === "Done" && patch.status && patch.status !== "Done") {
        const hasActiveDependent = current.tasks.some((item) =>
          item.id !== target.id && item.dependencies.includes(target.id) && (item.status ?? "To Do") !== "To Do",
        );
        if (hasActiveDependent) return current;
      }
      return {
        ...current,
        tasks: current.tasks.map((item, taskIndex) => taskIndex === index ? { ...item, ...patch } : item),
      };
    }, affectsSchedule, logParts.join(" · ") || undefined);
  }

  function protectTaskIdentity(task: Task) {
    return (task.status ?? "To Do") !== "To Do" ||
      Object.prototype.hasOwnProperty.call(planningProgress?.task_progress ?? {}, task.id);
  }

  function saveTask(updated: Task) {
    if (editing === null) return;
    const original = editing === "new" ? null : ir.tasks[editing];
    if (updated.id !== original?.id && usedTaskIds.has(updated.id)) {
      return `Mã ${updated.id} đã từng được dùng trong dự án. Hãy chọn mã khác.`;
    }
    if (editing === "new") {
      changeProject(
        (current) => ({ ...current, tasks: [...current.tasks, updated] }),
        true,
        `Thêm công việc "${updated.id} · ${updated.name}" (${updated.duration} ngày)`,
      );
      return;
    }
    if (!original || completed.has(original.id) || (updated.id !== original.id && protectTaskIdentity(original))) return;
    const affectsSchedule = updated.id !== original.id || updated.name !== original.name ||
      updated.duration !== original.duration || taskCategory(updated) !== taskCategory(original) ||
      (updated.assignee_id ?? null) !== (original.assignee_id ?? null) ||
      JSON.stringify(taskAssigneeIds(updated)) !== JSON.stringify(taskAssigneeIds(original)) ||
      JSON.stringify(updated.required_skills ?? []) !== JSON.stringify(original.required_skills ?? []) ||
      JSON.stringify(updated.dependencies) !== JSON.stringify(original.dependencies);
    const detailsChanged = (updated.notes ?? "") !== (original.notes ?? "") ||
      JSON.stringify(updated.links ?? []) !== JSON.stringify(original.links ?? []) ||
      JSON.stringify(updated.checklist ?? []) !== JSON.stringify(original.checklist ?? []) ||
      JSON.stringify(updated.comments ?? []) !== JSON.stringify(original.comments ?? []);
    if (!affectsSchedule && !detailsChanged && (updated.status ?? "To Do") === (original.status ?? "To Do")) return;

    const sameStatus = (updated.status ?? "To Do") === (original.status ?? "To Do");
    if (!sameStatus || original.id !== updated.id) setEntries((current) => {
      const next = new Map(current);
      const previous = next.get(original.id);
      next.delete(original.id);
      if (previous !== undefined && sameStatus) next.set(updated.id, previous);
      return next;
    });
    const detailNotes: string[] = [];
    if ((updated.comments?.length ?? 0) > (original.comments?.length ?? 0)) detailNotes.push("thêm bình luận");
    if (JSON.stringify(updated.checklist ?? []) !== JSON.stringify(original.checklist ?? [])) detailNotes.push("cập nhật checklist");
    if (JSON.stringify(updated.links ?? []) !== JSON.stringify(original.links ?? [])) detailNotes.push("cập nhật link tài liệu");
    if ((updated.notes ?? "") !== (original.notes ?? "")) detailNotes.push("sửa ghi chú");
    const actionLabel = affectsSchedule
      ? `Chỉnh sửa công việc "${updated.id} · ${updated.name}"`
      : detailNotes.length
        ? `Cập nhật "${updated.id} · ${updated.name}" (${detailNotes.join(", ")})`
        : `Đổi trạng thái "${updated.id} · ${updated.name}"`;
    changeProject((current) => {
      const renamed = original.id !== updated.id && !current.tasks.some((task, index) => index !== editing && task.id === original.id);
      const tasks = current.tasks.map((task, index) => {
        const next = index === editing ? updated : task;
        if (!renamed || !next.dependencies.includes(original.id)) return next;
        return { ...next, dependencies: next.dependencies.map((id) => id === original.id ? updated.id : id) };
      });
      return { ...current, tasks };
    }, affectsSchedule, actionLabel);
  }

  function removeTask(index: number) {
    const task = ir.tasks[index];
    if (completed.has(task.id) || protectTaskIdentity(task)) return;
    setEditing(null);
    setEntries((current) => { const next = new Map(current); next.delete(task.id); return next; });
    changeProject((current) => {
      const id = current.tasks[index].id;
      const remaining = current.tasks.filter((_, taskIndex) => taskIndex !== index);
      const tasks = remaining.some((task) => task.id === id) ? remaining : remaining.map((task) => ({
        ...task,
        dependencies: task.dependencies.filter((dependency) => dependency !== id),
      }));
      return { ...current, tasks };
    }, true, `Xóa công việc "${task.id} · ${task.name}"`);
    if (ir.tasks.length === 1) {
      setTaskStepConfirmed(false);
      setTeamStepConfirmed(false);
      setDateStepConfirmed(false);
    }
  }

  function openTaskEditor(selection: number | "new", status: KanbanStatus = "To Do") {
    if (selection !== "new" && completed.has(ir.tasks[selection].id)) return;
    if (selection === "new") {
      assistant.cancelRequest();
      setNewTaskStatus(status);
    }
    editVersion.current += 1;
    setEditing(selection);
  }

  function revisePlan() {
    goTo("planning", "team-health-heading");
    focusSection("team-health");
  }

  function openTaskById(taskId: string) {
    const index = ir.tasks.findIndex((task) => task.id === taskId);
    if (index !== -1 && !lockedTasks.has(taskId)) openTaskEditor(index);
  }

  function applySuggestion(suggestion: Suggestion) {
    if (suggestion.kind === "extend" && suggestion.deadline) {
      changeCalendar("deadline", formatDate(suggestion.deadline));
      return;
    }
    changeProject((current) => ({ ...current, tasks: current.tasks.map((task) => {
      if (lockedTasks.has(task.id) || !suggestion.memberId) return task;
      if (task.id !== suggestion.taskId) return task;
      if (suggestion.kind === "assign" && taskAssigneeIds(task).length === 0 && task.status !== "Done") return { ...task, assignee_id: suggestion.memberId, assignee_ids: [] };
      if (suggestion.kind === "reassign") return { ...task, assignee_id: suggestion.memberId, assignee_ids: [] };
      return task;
    }) }));
  }

  function changeProgress(update: () => void, todoConfirmed: boolean | null = null) {
    editVersion.current += 1;
    invalidateProposal(todoConfirmed);
    setProject((current) => ({ ...current, dirty: true }));
    update();
  }

  function changeProgressDate(value: string) {
    if (value.trim() === asOfInput.trim()) setAsOfInput(value);
    else changeProgress(() => setAsOfInput(value));
  }

  function changeProgressEntry(id: string, value: string) {
    const previous = entries.get(id) ?? "";
    if (previous === value) return;
    const parseEntry = ir.tasks.find((task) => task.id === id)?.status === "Doing" ? parseRemainingDuration : parseDateInput;
    const update = () => setEntries((current) => new Map(current).set(id, value));
    if ((parseEntry(previous) ?? previous.trim()) === (parseEntry(value) ?? value.trim())) update();
    else changeProgress(update, plans.todoConfirmed);
  }

  function renderProposal() {
    if (!proposal) return null;
    const fromProgress = proposal.source === "progress";
    const assessment = assessDeadline(proposal.plan);
    const late = !!assessment?.daysLate;
    const deadlineAllowsAcceptance = canAcceptProposal(plans);
    const canAccept = !planningNeedsReport && deadlineAllowsAcceptance;
    const recalculating = phase && phase !== "validating" && phase !== "checkingProgress";
    const context = recoveryContext(plans, instance);
    const explain = context ? (
      workspace === (fromProgress ? "recovery" : "planning") &&
      <RecoveryAssistant key={context.key} context={context} baseUrl={API_BASE} />
    ) : <p className="helper">Mình chưa đủ thông tin để giải thích lịch này. Bạn bấm tính lại lịch giúp mình nhé.</p>;
    return (
      <section id="schedule-proposal" tabIndex={-1} className="panel proposal grid-cols-[minmax(0,1fr)] result-enter" aria-labelledby="proposal-heading">
        <div className="proposal-head">
          <div>
            <div className="proposal-title-wrap">
              <span className="proposal-draft-pill">{canAccept ? "Bản xem trước · Chưa áp dụng" : "Chưa thể áp dụng"}</span>
              <h4 id="proposal-heading" className="proposal-title">{accepted ? "Lịch mới máy vừa xếp" : "Lịch máy vừa xếp"}</h4>
            </div>
            <p className="proposal-sub">{canAccept
              ? (accepted
                ? "Đây mới là bản xem trước. Lịch chính thức hiện tại vẫn được giữ nguyên cho tới khi bạn bấm Chấp nhận lịch ở bên phải."
                : "Đây mới là bản xem trước. Xem nhanh bên dưới rồi bấm Chấp nhận lịch ở bên phải để chốt làm lịch chính thức và mở mục Tiến độ.")
              : "Lịch cũ vẫn được giữ nguyên."}</p>
          </div>
          <div className="proposal-actions">
            <button className="button" onClick={() => {
              cancelScheduling();
              dispatchPlan({ type: "cancel" });
              setFeedback(null);
              setProgressFeedback(null);
              if (fromProgress) focusSection("progress-heading");
              else goToTimeline();
            }}>Bỏ lịch này</button>
            <button className="button primary" disabled={!!phase || !canAccept} onClick={() => {
              if (activeRequest.current || !canAccept) return;
              dispatchPlan({ type: "accept" });
              editVersion.current += 1;
              recordActivityOnly(`Chấp nhận lịch dự án (xong ngày ${proposal.plan.calendar.final_work_date ? formatDate(proposal.plan.calendar.final_work_date) : "chưa rõ"})`);
              const message = { message: "Đã chấp nhận lịch.", errors: [] };
              setFeedback(fromProgress ? null : message);
              setProgressFeedback(fromProgress ? message : null);
              if (fromProgress) focusSection("recovery-comparison-heading");
              else goToTimeline();
            }}>Chấp nhận lịch</button>
          </div>
        </div>
        {proposal.plan.trace && proposal.plan.trace.length > 0 && <DecisionTrace steps={proposal.plan.trace} />}
        {recalculating && <p className="notice notice-info" role="status">Đang tính lại… Trong lúc chờ, bạn đang xem đề xuất từ lần tính trước.</p>}
        {late && assessment && (
          <DeadlineWarning assessment={assessment} onRevise={revisePlan}
            rescueOptions={rescueOptions} rescueLoading={rescueLoading} rescueError={rescueError}
            onFindRescue={() => void findDeadlineRescue()} onApplyRescue={applyRescueOption} />
        )}
        {!late && !deadlineAllowsAcceptance && <p className="notice warning" role="status">Mình chưa chắc lịch này có kịp hạn nộp không. Bạn tính lại lịch giúp mình nhé.</p>}
        {accepted ? <PlanComparison plans={plans} proposalExplanation={explain} /> : <>
          {explain}
          <Schedule plan={proposal.plan} members={members} deadline={proposal.plan.calendar.target_deadline_date}
            workCalendar={ir.work_calendar}
            projectName={ir.project_name} memberFilter={memberFilter} criticalOnly={criticalOnly}
            onOpenWeeklyReport={() => setWeeklyReportOpen(true)}
            onExportNotice={(text) => setFileMessage({ tone: "success", text })} />
        </>}
      </section>
    );
  }

  const unassigned = ir.tasks.filter((task) => taskAssigneeIds(task).length === 0).length;
  const doingCount = ir.tasks.filter((task) => (task.status ?? "To Do") === "Doing").length;
  const doneCount = ir.tasks.filter((task) => (task.status ?? "To Do") === "Done").length;
  const completionPercent = ir.tasks.length ? Math.round(doneCount / ir.tasks.length * 100) : 0;
  const scheduleState = proposal?.source === "planning" ? "Có lịch chờ duyệt"
    : accepted ? outdated ? "Lịch cần cập nhật" : "Đang áp dụng"
      : "Chưa lập lịch";
  const currentFeedback = workspace === "planning" ? feedback : workspace === "recovery" ? progressFeedback : null;
  const announcement = workspace === "setup" && assistant.pendingMessage ? assistant.pendingMessage
    : phase ? REQUEST_STATUS[phase] : currentFeedback && !currentFeedback.errors.length ? currentFeedback.message : "";
  const progressNotice = statusChanges && (
    <div className="notice notice-info">
      <Info size={16} aria-hidden="true" />
      <p role="status">Tiến độ vừa thay đổi, lịch đang hiện chưa tính theo cập nhật mới.</p>
      <button type="button" className="text-link" onClick={() => goTo("recovery", "progress-heading")}>
        Đến báo cáo tiến độ <ArrowRight size={14} aria-hidden="true" />
      </button>
    </div>
  );
  const projectView = (
    <div className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}`} onChangeCapture={(event) => {
      if (!(event.target instanceof Element && event.target.closest("[data-recovery-assistant]"))) editVersion.current += 1;
    }}>
      <a className="skip-link" href="#project-heading">Đến nội dung dự án</a>
      <AssistantChat key={instance} ask={askAssistant} onAction={(target) => {
        if (target === "schedule") goTo("planning", "solve-heading");
        else if (target === "board") goToBoard();
        else if (target === "progress") goTo("recovery");
        else if (target === "setup") goTo("setup");
        else document.querySelector<HTMLButtonElement>(".help-button, [aria-label='Hướng dẫn']")?.click();
      }} />
      <p role="status" className="sr-only">{announcement}</p>
      <aside className="app-rail" aria-label="Thanh bên">
        <div className="brand">
          <span className="brand-mark"><BrandLogo size={36} /></span>
          <span className="brand-name">ConstraintLens</span>
        </div>
        <nav id="workspace-nav" aria-label="Không gian dự án" className="workspace-nav">
          {WORKSPACES.map(({ id, label }, index) => {
            const Icon = NAV_ICONS[id];
            const status = railStatus[id];
            const hasPreview = id === "setup" && assistant.draft || id === "planning" && proposal && !proposal.plan.recovery ||
              id === "recovery" && proposal?.plan.recovery;
            return (
              <button key={id} type="button" aria-current={workspace === id ? "page" : undefined}
                aria-label={`${label}: ${status.text}`} title={sidebarCollapsed ? `${label}: ${status.text}` : undefined}
                aria-controls={`workspace-${id}`} className="workspace-link" data-rail-index={index} onClick={() => goTo(id)}>
                <span className="workspace-link-icon"><Icon /></span>
                <span className="workspace-link-body">
                  <span className="workspace-link-label">{label}</span>
                  <span className="workspace-link-status" data-tone={status.tone}>{status.text}</span>
                  {status.meter !== undefined && <span className="workspace-link-meter" aria-hidden="true">
                    <span style={{ width: `${Math.round(status.meter * 100)}%` }} />
                  </span>}
                </span>
                {hasPreview && <span className="nav-indicator"><span className="sr-only">Có bản xem trước</span></span>}
              </button>
            );
          })}
        </nav>
        <section className="project-switcher" aria-label="Danh sách dự án đã lưu">
          <div className="project-switcher-head">
            <span className="project-switcher-title"><FolderKanban size={13} aria-hidden="true" /> Dự án của bạn</span>
            <button type="button" className="project-switcher-add" aria-label="Tạo dự án mới trong danh sách" title="Tạo dự án mới (giữ lại dự án hiện tại)"
              onClick={createProjectInLibrary}><Plus size={14} aria-hidden="true" /></button>
          </div>
          {library && library.items.length > 0 ? (
            <ul className="project-switcher-list">
              {library.items.map((item) => {
                const isActive = item.id === activeProjectId;
                const displayName = isActive ? ir.project_name : item.project.ir.project_name;
                const taskCount = isActive ? ir.tasks.length : item.project.ir.tasks.length;
                return (
                  <li key={item.id} className={`project-switcher-item ${isActive ? "is-active" : ""}`}>
                    <button type="button" className="project-switcher-open" aria-current={isActive ? "true" : undefined}
                      onClick={() => switchProject(item.id)} title={`${displayName} (${taskCount} việc)`}>
                      <span className="project-switcher-name">{displayName}</span>
                      <span className="project-switcher-count tabular-nums">{taskCount}</span>
                    </button>
                    <button type="button" className="project-switcher-icon" aria-label={`Nhân bản ${displayName}`} title="Nhân bản dự án"
                      onClick={() => duplicateProjectInLibrary(item.id)}><Copy size={12} aria-hidden="true" /></button>
                    <button type="button" className="project-switcher-icon is-delete" aria-label={`Xóa dự án ${displayName}`} title="Xóa dự án"
                      onClick={() => deleteProjectFromLibrary(item.id)}><Trash2 size={12} aria-hidden="true" /></button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="project-switcher-empty">Dự án hiện tại sẽ tự lưu ở đây khi bạn thêm việc.</p>
          )}
        </section>
        {members.length > 0 && (
          <div className="rail-team" aria-label={`Nhóm ${members.length} người: ${members.map((member) => member.name).join(", ")}`}>
            <span className="rail-team-faces" aria-hidden="true">
              {members.slice(0, 5).map((member) => (
                <MemberFace key={member.id} member={member} members={members} className="rail-face" title={member.name} />
              ))}
              {members.length > 5 && <span className="rail-face is-more">+{members.length - 5}</span>}
            </span>
            <span className="rail-team-copy" aria-hidden="true">
              <b>Nhóm {members.length} người</b>
              {calendar.target_deadline_date && isCalendarDate(calendar.target_deadline_date) &&
                <small>Hạn nộp {shortDate(calendar.target_deadline_date)}</small>}
            </span>
          </div>
        )}
        <button type="button" className="sidebar-toggle" aria-label={sidebarCollapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
          aria-expanded={!sidebarCollapsed} aria-controls="workspace-nav" title={sidebarCollapsed ? "Mở rộng thanh bên" : undefined}
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}>
          {sidebarCollapsed ? <ChevronsRight size={16} aria-hidden="true" /> : <><ChevronsLeft size={16} aria-hidden="true" /><span>Thu gọn</span></>}
        </button>
      </aside>

      <main className="min-w-0">
        <header className="project-bar">
          <div className="project-bar-inner">
            <div className="project-title-group">
              {renamingProject !== null ? (
                <form className="project-rename-form" onSubmit={(event) => {
                  event.preventDefault();
                  const trimmed = renamingProject.trim();
                  if (trimmed && trimmed !== ir.project_name) {
                    changeProject((current) => ({ ...current, project_name: trimmed }), false);
                  }
                  setRenamingProject(null);
                }}>
                  <input autoFocus maxLength={80} aria-label="Đổi tên dự án" className="control project-rename-input"
                    value={renamingProject} onChange={(event) => setRenamingProject(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Escape") setRenamingProject(null); }} />
                  <button type="submit" className="button quiet icon-button" aria-label="Lưu tên dự án" disabled={!renamingProject.trim()}><Check size={14} aria-hidden="true" /></button>
                  <button type="button" className="button quiet icon-button" aria-label="Hủy đổi tên" onClick={() => setRenamingProject(null)}><X size={14} aria-hidden="true" /></button>
                </form>
              ) : (
                <>
                  <h1 id="project-heading" tabIndex={-1} className="project-title">{ir.project_name}</h1>
                  <button type="button" className="project-rename-trigger" aria-label="Đổi tên dự án" title="Đổi tên dự án"
                    onClick={() => setRenamingProject(ir.project_name)}><Pencil size={13} aria-hidden="true" /></button>
                </>
              )}
            </div>
            <section className="project-journey" aria-label="Bước tiếp theo">
              <p className="project-journey-copy" title={currentProjectStep.detail}>
                <strong>{nextStepIndex < 0 ? "Đã hoàn tất các bước chính" : `Tiếp theo: ${currentProjectStep.label.charAt(0).toLowerCase()}${currentProjectStep.label.slice(1)}`}</strong>
                <span>{currentProjectStep.detail}</span>
              </p>
              <button type="button" className="project-journey-action" onClick={continueProject}>
                {journeyActionLabel} <ArrowRight size={14} aria-hidden="true" />
              </button>
            </section>
            <div className="project-bar-actions">
              <div className="project-counts">
                <span><ListTodo size={14} aria-hidden="true" /> {ir.tasks.length} công việc</span>
                <span><UsersRound size={14} aria-hidden="true" /> {members.length} thành viên</span>
                {saveOutcome === "failed" ? <span className="save-status is-error" role="status"><CloudOff size={14} aria-hidden="true" /> Chưa lưu được</span>
                  : saveOutcome && <span className="save-status" title={saveOutcome === "savedWithoutCover" ? "Đã lưu dự án trên trình duyệt này. Ảnh nền tự tải lên quá lớn nên không được lưu." : "Đã lưu dự án trên trình duyệt này. Tải lại trang không làm mất dữ liệu."}>
                    <Check size={14} aria-hidden="true" /> Đã lưu</span>}
              </div>
              <div className="bar-group" role="group" aria-label="Hoàn tác">
              <button type="button" className="button quiet bar-button" onClick={undo} disabled={history.past.length === 0}
                aria-label="Hoàn tác" title="Hoàn tác (Ctrl+Z)">
                <Undo2 size={15} aria-hidden="true" />
              </button>
              <button type="button" className="button quiet bar-button" onClick={redo} disabled={history.future.length === 0}
                aria-label="Làm lại" title="Làm lại (Ctrl+Y)">
                <Redo2 size={15} aria-hidden="true" />
              </button>
              </div>
              <div className="bar-group" role="group" aria-label="Cộng tác và nhắc việc">
              <button type="button" className="button quiet bar-button reminder-bar-button" onClick={() => setReminderOpen(true)}
                aria-label={`Nhắc việc tự động${upcomingReminders.length ? ` (${upcomingReminders.length} mốc sắp tới)` : ""}`}
                title="Nhắc việc tự động qua trình duyệt, Zalo, Email, Discord">
                <Bell size={15} aria-hidden="true" />
                {upcomingReminders.length > 0 && <span className="reminder-badge">{upcomingReminders.length}</span>}
              </button>
              <button type="button" className="button quiet bar-button" onClick={() => setActivityOpen(true)}
                aria-label="Lịch sử thay đổi của nhóm" title="Lịch sử thay đổi (ai vừa đổi gì)">
                <History size={15} aria-hidden="true" />
              </button>
              <button type="button" className="button quiet bar-button" onClick={() => setTourOpen(true)}
                aria-label="Tour hướng dẫn 5 bước" title="Xem lại tour hướng dẫn 5 bước">
                <Compass size={15} aria-hidden="true" />
              </button>
              </div>
              <div className="bar-group" role="group" aria-label="File dự án">
              <button type="button" className="button quiet bar-button" onClick={exportProject} disabled={!ir.tasks.length}
                title="Tải dự án xuống thành file JSON để mở lại hoặc gửi cho nhóm">
                <FileDown size={15} aria-hidden="true" /> Xuất file
              </button>
              <button type="button" className="button quiet bar-button" onClick={() => importInput.current?.click()}
                title="Mở một dự án đã xuất trước đó">
                <FileUp size={15} aria-hidden="true" /> Mở file
              </button>
              <input ref={importInput} type="file" accept="application/json,.json" hidden aria-label="Chọn file dự án"
                onChange={(event) => { void importProject(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
              <HelpButton />
              </div>
              <details ref={sharePanel} className="cloud-share" onToggle={(event) => { if (event.currentTarget.open) void refreshMyProjects(); }}>
                <summary className={`button bar-share ${cloudLink ? "is-synced" : ""}`}
                  title={cloudLink ? "Dự án đang được lưu online" : "Lưu dự án lên mạng và gửi link cho cả nhóm"}>
                  {cloudLink ? <Cloud size={15} aria-hidden="true" /> : <Share2 size={15} aria-hidden="true" />} Chia sẻ
                </summary>
                <section className="cloud-note" aria-labelledby="cloud-note-title">
                  <header className="cloud-note-head">
                    <h2 id="cloud-note-title">{cloudLink ? "Cả nhóm đang dùng chung dự án này" : "Gửi dự án cho cả nhóm"}</h2>
                    <button type="button" className="button quiet icon-button" aria-label="Đóng" onClick={() => sharePanel.current?.removeAttribute("open")}>
                      <X size={15} aria-hidden="true" />
                    </button>
                  </header>
                  {!cloudStatus?.enabled ? <p className="cloud-lead">Máy chủ chưa bật lưu online. Dự án vẫn được lưu trên trình duyệt này, muốn gửi cho bạn thì dùng <b>Xuất file</b> nhé.</p>
                    : !cloudLink ? <>
                      <p className="cloud-lead">Lưu dự án lên mạng rồi gửi link. Ai mở link cũng thấy cùng một bảng, sửa ở đâu cũng tự lưu.</p>
                      <button type="button" className="button primary cloud-main-button" disabled={cloudBusy || !ir.tasks.length} onClick={() => void createCloudLink()}>
                        {cloudBusy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
                        {cloudBusy ? "Đang tạo link…" : "Tạo link chia sẻ"}
                      </button>
                      <small className="cloud-hint">{ir.tasks.length ? "Ai có link đều xem và sửa được, nên chỉ gửi cho người trong nhóm." : "Thêm ít nhất một công việc rồi mới tạo link được nhé."}</small>
                    </> : <>
                      <div className="cloud-link-row">
                        <input readOnly aria-label="Link dự án" value={shareUrl(cloudLink.id)} onFocus={(event) => event.currentTarget.select()} />
                        <button type="button" className="button primary" onClick={() => void navigator.clipboard?.writeText(shareUrl(cloudLink.id)).then(() => setCloudMessage("Đã chép link, dán vào nhóm chat là xong"), () => setCloudMessage("Không chép được, hãy chọn link rồi bấm Ctrl+C."))}>
                          <Copy size={14} aria-hidden="true" /> Chép
                        </button>
                      </div>
                      <p className={`cloud-save-state ${cloudConflict ? "is-warn" : ""}`} role="status">
                        {cloudConflict ? <CloudOff size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} {cloudMessage}
                      </p>
                      {cloudConflict && <div className="cloud-conflict">
                        <button type="button" className="button" disabled={cloudBusy} onClick={() => void reloadCloudVersion()}>Lấy bản mới nhất</button>
                        <button type="button" className="button quiet" disabled={cloudBusy} onClick={() => void forceCloudSave()}>Giữ bản của tôi</button>
                      </div>}
                      <button type="button" className="text-link cloud-unlink" onClick={() => { storeLink(null); setCloudLink(null); showLinkInAddressBar(null); lastCloudKey.current = ""; setCloudMessage(""); }}>
                        Ngừng đồng bộ trên máy này
                      </button>
                    </>}
                  {cloudStatus?.enabled && !cloudLink && cloudMessage && <p className="cloud-save-state is-warn" role="status">{cloudMessage}</p>}
                  {cloudStatus?.google_client_id && !cloudAuth && <p className="cloud-hint cloud-login-hint">Đăng nhập Google ở góc trên để mở lại dự án trên máy khác.</p>}
                </section>
              </details>
              {cloudStatus?.google_client_id && (cloudAuth ? (
                <details ref={accountPanel} className="cloud-share account-menu" onToggle={(event) => { if (event.currentTarget.open) void refreshMyProjects(); }}>
                  <summary className="account-chip" title={cloudAuth.user.email}>
                    {cloudAuth.user.picture ? <img src={cloudAuth.user.picture} alt="" referrerPolicy="no-referrer" />
                      : <span className="avatar" data-note-tone="0" aria-hidden="true">{cloudAuth.user.name.charAt(0)}</span>}
                    <span>{cloudAuth.user.name.split(" ").slice(-1)[0]}</span>
                  </summary>
                  <section className="cloud-note account-note" aria-label="Tài khoản">
                    <div className="cloud-user">
                      {cloudAuth.user.picture ? <img src={cloudAuth.user.picture} alt="" referrerPolicy="no-referrer" /> : <span className="avatar" data-note-tone="0" aria-hidden="true">{cloudAuth.user.name.charAt(0)}</span>}
                      <span className="cloud-user-name"><b>{cloudAuth.user.name}</b><small>{cloudAuth.user.email}</small></span>
                      <button type="button" className="button quiet" onClick={logoutGoogle}><LogOut size={14} aria-hidden="true" /> Đăng xuất</button>
                    </div>
                    <div className="cloud-mine">
                      <h3>Dự án của tôi</h3>
                      {myProjects.length ? <ul>{myProjects.map((item) => <li key={item.id} className={item.id === cloudLink?.id ? "is-current" : ""}>
                        <button type="button" className="cloud-mine-open" disabled={item.id === cloudLink?.id} onClick={() => { window.location.href = shareUrl(item.id); }}>
                          <b>{item.name || "Dự án chưa đặt tên"}</b>
                          <small>{item.id === cloudLink?.id ? "Đang mở · " : ""}{item.tasks} việc · {item.members} người · {new Date(item.updated_at).toLocaleDateString("vi-VN")}</small>
                        </button>
                        <button type="button" className="button quiet icon-button" aria-label={`Xoá dự án ${item.name}`} title="Xoá dự án online" onClick={() => void removeMyProject(item.id)}><Trash2 size={14} aria-hidden="true" /></button>
                      </li>)}</ul> : <p className="cloud-hint">Chưa có dự án nào. Bấm “Chia sẻ” rồi “Tạo link” là dự án sẽ nằm ở đây.</p>}
                    </div>
                  </section>
                </details>
              ) : <div key="login" ref={googleButton} className="google-button bar-google" aria-label="Đăng nhập bằng Google" />)}
            </div>
            <div className="project-journey-track" role="progressbar" aria-label="Tiến độ thiết lập dự án" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={projectProgressPercent} aria-valuetext={`Đã xong ${completedProjectSteps} trên ${projectSteps.length} bước. ${currentProjectStep.label}.`}>
              <span style={{ width: `${projectProgressPercent}%` }} />
            </div>
          </div>
        </header>

        <div className="workspace">
          {fileMessage && <p className={`file-message notice ${fileMessage.tone}`} role={fileMessage.tone === "error" ? "alert" : "status"}>
            <span>{fileMessage.text}</span>
            <button type="button" className="text-link" onClick={() => setFileMessage(null)}>Đóng</button>
          </p>}
          <section id="workspace-setup" aria-labelledby="setup-heading" hidden={workspace !== "setup"} className="workspace-view setup-view">
            <div className={`page-heading setup-page-heading ${setupStage === "choose" ? "sr-only" : ""}`}>
              <div>
                <h2 id="setup-heading" tabIndex={-1}>Bắt đầu một dự án</h2>
                <p>Ba bước ngắn thôi: có những việc gì, ai làm, và khi nào bắt đầu. Sửa lại lúc nào cũng được.</p>
              </div>
              {ir.tasks.length > 0 && <button className="button" onClick={startBlankProject}><Plus size={15} aria-hidden="true" /> Tạo dự án mới</button>}
            </div>
            {setupStage === "choose" && <section className="welcome" aria-labelledby="setup-method-heading">
              <div className="welcome-hero">
                <div className="welcome-copy">
                  <PenWordmark />
                  <h3 id="setup-method-heading" className="welcome-title">Nhóm bạn có kịp hạn nộp không?</h3>
                  <p className="welcome-lead">Ghi các việc cần làm, chọn ai làm. Máy xếp lịch cho cả nhóm và báo trước nếu sắp trễ, kèm cách sửa.</p>
                  {Object.keys(presets).length > 0 && (
                    <button type="button" className="demo-project-button" onClick={tryDemoProject}>
                      <span><strong>Xem thử với dự án mẫu</strong><small>Đồ án môn học của nhóm 4 bạn, việc đã chia, bấm là thấy bảng</small></span>
                      <ArrowRight size={18} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="welcome-board" aria-hidden="true">
                  <div className="mini-note" data-note-tone="0"><b>Thiết kế giao diện</b><span>3 ngày · An</span></div>
                  <div className="mini-note has-pin" data-note-tone="1"><b>Làm phần đăng nhập</b><span>4 ngày · Bình</span></div>
                  <div className="mini-note" data-note-tone="2"><b>Viết báo cáo</b><span>2 ngày · Chi</span></div>
                  <div className="mini-health">
                    <small>Có kịp hạn không?</small>
                    <strong className="mini-late">Trễ 2 ngày</strong>
                    <strong className="mini-ok">Kịp rồi ✓</strong>
                    <span className="mini-fix">Chuyển 1 việc từ An sang Chi <i>Làm luôn</i></span>
                  </div>
                </div>
              </div>
              <p className="welcome-or">Hoặc bắt đầu dự án của nhóm bạn:</p>
              <div className="setup-method-grid">
                <button type="button" className="setup-method-card" onClick={() => chooseSetupMethod("ai")}>
                  <span className="setup-method-icon"><AiSparkIcon /></span>
                  <strong>Nhờ AI gợi ý</strong>
                  <span>Kể vài câu về dự án, AI liệt kê việc cho bạn duyệt.</span>
                </button>
                <button type="button" className="setup-method-card" onClick={() => chooseSetupMethod("manual")}>
                  <span className="setup-method-icon"><ChecklistIcon /></span>
                  <strong>Tự ghi từng việc</strong>
                  <span>Ghi theo cách nhóm bạn hay chia việc.</span>
                </button>
                <button type="button" className="setup-method-card" onClick={() => chooseSetupMethod("template")}>
                  <span className="setup-method-icon"><TemplateStackIcon /></span>
                  <strong>Dùng mẫu có sẵn</strong>
                  <span>Lấy dự án làm sẵn rồi sửa cho giống nhóm mình.</span>
                </button>
              </div>
            </section>}

            {setupStage === "tasks" && <section className="setup-flow-card" aria-labelledby="source-heading">
              <div className="setup-flow-topline">
                <div>
                  <span className="setup-flow-step">Bước 1 trên 3: công việc</span>
                  <h3 id="source-heading">{setupMethod === "ai" ? "Mô tả dự án để AI gợi ý" : setupMethod === "manual" ? "Thêm công việc đầu tiên" : "Nhóm bạn đang làm gì?"}</h3>
                  <p className="helper">{setupMethod === "ai" ? "AI chỉ gợi ý. Bạn sẽ xem lại và xác nhận trước khi thêm vào dự án." : setupMethod === "manual" ? "Bắt đầu với việc quan trọng nhất. Bạn có thể thêm các việc khác sau." : "Mỗi mẫu đã chia sẵn các giai đoạn và thứ tự làm. Chọn cái gần nhất, rồi sửa cho giống nhóm mình."}</p>
                </div>
                <button type="button" className="button quiet" onClick={() => { assistant.cancelRequest(); setSetupMethod("choose"); }}>Đổi cách bắt đầu</button>
              </div>
              {setupMethod === "ai" && assistant.step !== "review" && <PlanningInput assistant={assistant} />}
              {setupMethod === "manual" && <div className="setup-manual-start">
                <button type="button" className="button primary" onClick={() => openTaskEditor("new")}>
                  <Plus size={16} aria-hidden="true" /> {ir.tasks.length ? "Thêm công việc khác" : "Thêm công việc đầu tiên"}
                </button>
                {ir.tasks.length > 0 && <div className="setup-manual-summary">
                  <strong>Đã thêm {ir.tasks.length} công việc</strong>
                  <ul className="setup-manual-list">
                    {ir.tasks.map((task, index) => (
                      <li key={task.id}>
                        <span className="min-w-0 flex-1 break-words">
                          <span className="mr-1.5 font-mono text-xs text-zinc-400">{task.id}</span>
                          {task.name || task.id} <small className="text-zinc-400">({task.duration} ngày)</small>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <button type="button" className="text-link" onClick={() => openTaskEditor(index)}>Sửa</button>
                          <button type="button" className="text-link text-rose-300" onClick={() => removeTask(index)}>Xóa</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="button primary" onClick={advanceToMembers}>
                    Xong phần công việc · tiếp theo: thành viên <ArrowRight size={15} aria-hidden="true" />
                  </button>
                </div>}
              </div>}
              {setupMethod === "template" && (Object.keys(presets).length ? (
                <div className="template-library">
                  {Object.entries(presets).map(([name, preset], index) => (
                    <TemplateCard key={name} name={name} ir={preset} index={index}
                      selected={selectedPreset === name} onChoose={() => choosePreset(name)} />
                  ))}
                </div>
              ) : presetError ? (
                <div role="alert" className="notice error"><p>{presetError}</p><button className="button" onClick={() => { setPresetError(""); setPresetRequest((number) => number + 1); }}>Tải lại mẫu</button></div>
              ) : <p className="template-loading helper">Đang lấy các mẫu ra…</p>)}
            </section>}

            {setupStage === "members" && <section className="setup-flow-card" aria-labelledby="setup-team-step-heading">
              <div className="setup-flow-heading">
                <span className="setup-flow-step">Bước 2 trên 3: nhóm dự án</span>
                <h3 id="setup-team-step-heading">Ai sẽ tham gia dự án?</h3>
                <p className="helper">{members.length === 0
                  ? "Thêm ít nhất một người. Nếu làm một mình, chỉ cần nhập tên của bạn."
                  : `Đã thêm ${members.length} thành viên. Bạn có thể thêm người khác; nhấn tiếp theo khi danh sách đã đủ.`}</p>
              </div>
              <Members key={instance} members={members} tasks={ir.tasks} onAdd={addMember}
                onUpdateMember={updateMember} onAvatar={changeMemberAvatar}
                onRename={(id, name) => {
                  if (members.find((member) => member.id === id)?.name === name) return;
                  changeProject((current) => ({ ...current, members: current.members?.map((member) => member.id === id ? { ...member, name } : member) }), false);
                }}
                onRemove={(id) => {
                  if (ir.tasks.some((task) => taskAssigneeIds(task).includes(id))) return;
                  changeProject((current) => ({ ...current, members: current.members?.filter((member) => member.id !== id) }));
                }} />
              {members.length > 0 && <button type="button" className="button primary setup-next-button" onClick={advanceToDates}>
                Tiếp theo: chọn ngày bắt đầu <ArrowRight size={15} aria-hidden="true" />
              </button>}
            </section>}

            {setupStage === "dates" && <section className="setup-flow-card" aria-labelledby="calendar-heading">
              <div className="setup-flow-heading">
                <span className="setup-flow-step">Bước 3 trên 3: thời gian</span>
                <h3 id="calendar-heading">Khi nào dự án bắt đầu?</h3>
                <p className="helper">Cần biết ngày bắt đầu. Hạn nộp chưa có thì để trống cũng được.</p>
              </div>
              <div className="setup-calendar-fields">
                <DateField label="Ngày bắt đầu dự án" value={dateInputs.start} required
                  min={accepted ? undefined : todayIso()} max={dateAtOffset(todayIso(), 5 * 365)}
                  minMessage="Ngày này đã qua rồi. Chọn hôm nay hoặc một ngày sau nhé."
                  onChange={(value) => changeCalendar("start", value)} />
                <DateField label="Hạn chót (tùy chọn)" value={dateInputs.deadline} min={calendar.project_start_date || todayIso()}
                  max={dateAtOffset(calendar.project_start_date || todayIso(), 5 * 365)}
                  minMessage="Hạn chót phải từ ngày bắt đầu trở đi."
                  onChange={(value) => changeCalendar("deadline", value)} />
              </div>
              <div className="work-calendar-config">
                <label className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
                  <input type="checkbox" checked={workCalendar.exclude_weekends}
                    onChange={(event) => updateWorkCalendar({ exclude_weekends: event.target.checked })} />
                  Nghỉ Thứ 7 và Chủ nhật (chỉ tính ngày làm việc T2–T6)
                </label>
                <div className="mt-2 space-y-1.5">
                  <div className="flex flex-wrap gap-2">
                    <input className="control min-w-0 flex-1" placeholder="Thêm ngày nghỉ lễ chung (DD/MM/YYYY)"
                      aria-label="Thêm ngày nghỉ lễ chung" value={holidayInput}
                      onChange={(event) => { setHolidayError(""); setHolidayInput(event.target.value); }}
                      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addHoliday(); } }} />
                    <button type="button" className="button" disabled={!holidayInput.trim()} onClick={addHoliday}>
                      <Plus size={14} aria-hidden="true" /> Thêm ngày lễ
                    </button>
                  </div>
                  {holidayError && <p className="date-error" role="alert">{holidayError}</p>}
                  {workCalendar.holidays.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5" aria-label="Danh sách ngày nghỉ lễ">
                      {workCalendar.holidays.map((iso) => (
                        <li key={iso} className="badge badge-warning">
                          {formatDate(iso)}
                          <button type="button" aria-label={`Xóa ngày lễ ${formatDate(iso)}`} onClick={() => removeHoliday(iso)}>×</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <p className="helper">
                {workCalendar.exclude_weekends
                  ? `Lịch tự động bỏ qua Thứ 7, Chủ nhật${workCalendar.holidays.length ? `, ${workCalendar.holidays.length} ngày lễ` : ""} và ngày bận riêng của từng thành viên.`
                  : "Lịch đang đếm cả Thứ 7 và Chủ nhật. Bật tùy chọn trên nếu nhóm nghỉ cuối tuần."}
              </p>
              <button type="button" className="button primary setup-next-button" disabled={!setupDatesComplete}
                onClick={advanceToPlanning}>
                Tiếp theo: phân công công việc <ArrowRight size={15} aria-hidden="true" />
              </button>
            </section>}

            {setupStage === "ready" && (
              <div className="setup-ready-stack">
                <section className="setup-flow-card setup-ready" aria-labelledby="setup-ready-heading">
                  <span className="setup-ready-icon"><DoneCheckIcon /></span>
                  <div><h3 id="setup-ready-heading">Xong phần chuẩn bị rồi!</h3><p className="helper">Bạn có thể qua bảng việc, hoặc chỉnh lại ngày, lịch nghỉ và thành viên ngay bên dưới bất cứ lúc nào.</p></div>
                  <button type="button" className="button primary" onClick={() => goTo("planning", "kanban-heading")}>Tiếp tục đến bảng việc <ArrowRight size={15} aria-hidden="true" /></button>
                </section>

                <section className="panel section-pad space-y-3" aria-labelledby="calendar-heading">
                  <div>
                    <h3 id="calendar-heading" tabIndex={-1} className="section-title"><InkCalendar size={18} className="section-icon" /> Thời gian &amp; lịch làm việc</h3>
                    <p className="helper mt-1">
                      {workCalendar.exclude_weekends
                        ? "Đang bật nghỉ Thứ 7, Chủ nhật (máy tự né ngày nghỉ và ngày bận riêng của từng bạn)."
                        : "Đang đếm cả Thứ 7 và Chủ nhật. Bạn có thể bật nghỉ cuối tuần hoặc thêm ngày lễ bên dưới."}
                    </p>
                  </div>
                  <div className="setup-calendar-fields">
                    <DateField label="Ngày bắt đầu dự án" value={dateInputs.start} required
                      min={accepted ? undefined : todayIso()} max={dateAtOffset(todayIso(), 5 * 365)}
                      minMessage="Ngày này đã qua rồi. Chọn hôm nay hoặc một ngày sau nhé."
                      onChange={(value) => changeCalendar("start", value)} />
                    <DateField label="Hạn chót (tùy chọn)" value={dateInputs.deadline} min={calendar.project_start_date || todayIso()}
                      max={dateAtOffset(calendar.project_start_date || todayIso(), 5 * 365)}
                      minMessage="Hạn chót phải từ ngày bắt đầu trở đi."
                      onChange={(value) => changeCalendar("deadline", value)} />
                  </div>
                  <div className="work-calendar-config">
                    <label className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
                      <input type="checkbox" checked={workCalendar.exclude_weekends}
                        onChange={(event) => updateWorkCalendar({ exclude_weekends: event.target.checked })} />
                      Nghỉ Thứ 7 và Chủ nhật (chỉ tính ngày làm việc T2–T6)
                    </label>
                    <div className="mt-2 space-y-1.5">
                      <div className="flex flex-wrap gap-2">
                        <input className="control min-w-0 flex-1" placeholder="Thêm ngày nghỉ lễ chung (DD/MM/YYYY)"
                          aria-label="Thêm ngày nghỉ lễ chung" value={holidayInput}
                          onChange={(event) => { setHolidayError(""); setHolidayInput(event.target.value); }}
                          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addHoliday(); } }} />
                        <button type="button" className="button" disabled={!holidayInput.trim()} onClick={addHoliday}>
                          <Plus size={14} aria-hidden="true" /> Thêm ngày lễ
                        </button>
                      </div>
                      {holidayError && <p className="date-error" role="alert">{holidayError}</p>}
                      {workCalendar.holidays.length > 0 && (
                        <ul className="flex flex-wrap gap-1.5" aria-label="Danh sách ngày nghỉ lễ">
                          {workCalendar.holidays.map((iso) => (
                            <li key={iso} className="badge badge-warning">
                              {formatDate(iso)}
                              <button type="button" aria-label={`Xóa ngày lễ ${formatDate(iso)}`} onClick={() => removeHoliday(iso)}>×</button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </section>

                <section className="panel section-pad space-y-3" aria-labelledby="setup-team-step-heading">
                  <div>
                    <h3 id="setup-team-step-heading" tabIndex={-1} className="section-title"><InkPeople size={18} className="section-icon" /> Thành viên, kỹ năng &amp; ngày bận</h3>
                    <p className="helper mt-1">Bấm nút <strong>Kỹ năng &amp; ngày bận</strong> trên mỗi thành viên để gắn vai trò (Frontend, Backend, Design, QA…) và khai báo ngày bận riêng.</p>
                  </div>
                  <Members key={instance} members={members} tasks={ir.tasks} onAdd={addMember}
                    onUpdateMember={updateMember} onAvatar={changeMemberAvatar}
                    onRename={(id, name) => {
                      if (members.find((member) => member.id === id)?.name === name) return;
                      changeProject((current) => ({ ...current, members: current.members?.map((member) => member.id === id ? { ...member, name } : member) }), false);
                    }}
                    onRemove={(id) => {
                      if (ir.tasks.some((task) => taskAssigneeIds(task).includes(id))) return;
                      changeProject((current) => ({ ...current, members: current.members?.filter((member) => member.id !== id) }));
                    }} />
                </section>
              </div>
            )}

            {setupStage === "tasks" && assistant.step === "review" && assistant.draft && (
              <DraftEditor result={assistant.draft} confirming={assistant.phase === "confirming"} error={assistant.error}
                blocked={applyBlocked} onChange={assistant.changeDraft} onConfirm={() => void assistant.confirm()}
                onClose={assistant.describe} onBack={assistant.revisitQuestions} onStop={assistant.cancelRequest} />
            )}
          </section>

          <section id="workspace-planning" aria-labelledby="planning-heading" hidden={workspace !== "planning"} className="workspace-view">
            <div className="page-heading">
              <div>
                <h2 id="planning-heading" tabIndex={-1}>Kế hoạch dự án</h2>
              </div>
              <div className="planning-page-actions">
                <details ref={coverPicker} className="cover-picker">
                  <summary className="button"><Image size={16} aria-hidden="true" /> Hình nền</summary>
                  <div className="cover-picker-panel" role="group" aria-label="Chọn hình nền dự án">
                    <strong>Hình nền dự án</strong>
                    <p>Chọn một tấm ảnh nhỏ dán lên góc bảng cho vui.</p>
                    <div className="cover-choice-grid">
                      {PROJECT_COVERS.map((option) => (
                        <button key={option.id} type="button" className="cover-choice" aria-pressed={cover === option.id}
                          onClick={() => { changeCover(option.id); coverPicker.current?.removeAttribute("open"); }}>
                          <span className="cover-choice-image">
                            <img src={option.image} alt="" />
                            {cover === option.id && <Check size={16} aria-hidden="true" />}
                          </span>
                          <span>{option.name}</span>
                        </button>
                      ))}
                      {customCover && <button type="button" className="cover-choice" aria-pressed={cover === "custom"}
                        onClick={() => { setProject((current) => ({ ...current, cover: "custom" })); coverPicker.current?.removeAttribute("open"); }}>
                        <span className="cover-choice-image"><img src={customCover} alt="" /><Check size={16} aria-hidden="true" /></span>
                        <span>Ảnh của bạn</span>
                      </button>}
                    </div>
                    <label className="cover-upload-button"><Upload size={15} aria-hidden="true" /> Tải ảnh từ thiết bị
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadProjectCover(event.currentTarget.files?.[0])} />
                    </label>
                    <p className="cover-upload-hint">JPG, PNG hoặc WebP · tối đa 5 MB</p>
                    {coverUploadError && <p className="cover-upload-error" role="alert">{coverUploadError}</p>}
                  </div>
                </details>
                <button className="button" onClick={() => openTaskEditor("new")}><Plus size={16} aria-hidden="true" /> Thêm công việc</button>
              </div>
            </div>
            <TeamHealthPanel health={health} hasTasks={ir.tasks.length > 0} doneCount={doneCount} totalCount={ir.tasks.length}
              onApply={applySuggestion} onCompute={() => void validateProject(true)} onOpenTask={openTaskById}
              computeLabel={accepted && outdated ? "Tính lại lịch" : "Tính lịch ngay"} />
            <div className="project-view-toolbar">
              <div className="view-switcher" role="group" aria-label="Chế độ xem kế hoạch">
                <button type="button" aria-pressed={planningView === "board"} className="view-tab"
                  onClick={() => setPlanningView("board")}><InkBoard size={20} /> Bảng</button>
                <button type="button" aria-pressed={planningView === "list"} className="view-tab"
                  onClick={() => setPlanningView("list")}><InkList size={20} /> Danh sách</button>
                <button type="button" aria-pressed={planningView === "timeline"} className="view-tab"
                  onClick={() => setPlanningView("timeline")}><InkGantt size={20} /> Lịch</button>
                <button type="button" aria-pressed={planningView === "whatif"} className="view-tab"
                  onClick={() => setPlanningView("whatif")}><InkFlask size={20} /> Thử kịch bản</button>
              </div>
              {planningView === "board" && (
                <label className="board-search">
                  <Search size={16} aria-hidden="true" />
                  <span className="sr-only">Tìm công việc</span>
                  <input value={taskSearch} onChange={(event) => setTaskSearch(event.target.value)} placeholder="Tìm tên, mã, nhóm hoặc người phụ trách" />
                </label>
              )}
            </div>
            {ir.tasks.length > 0 && (
              <div className="plan-filter-bar" role="group" aria-label="Lọc công việc theo thành viên và đường găng">
                <div className="filter-chips">
                  <button type="button" className="filter-chip" aria-pressed={memberFilter === ""}
                    onClick={() => setMemberFilter("")}>Tất cả ({ir.tasks.length})</button>
                  {members.map((member, index) => (
                    <button key={member.id} type="button" className="filter-chip" aria-pressed={memberFilter === member.id}
                      onClick={() => setMemberFilter((current) => current === member.id ? "" : member.id)}>
                      <span className="filter-dot" data-note-tone={String(index % 6)} aria-hidden="true" />
                      {member.name}
                    </button>
                  ))}
                  {unassigned > 0 && (
                    <button type="button" className="filter-chip" aria-pressed={memberFilter === "unassigned"}
                      onClick={() => setMemberFilter((current) => current === "unassigned" ? "" : "unassigned")}>
                      Chưa phân công ({unassigned})
                    </button>
                  )}
                </div>
                <div className="filter-actions">
                  <button type="button" className="filter-chip is-critical-toggle" aria-pressed={criticalOnly}
                    title="Chỉ giữ nổi bật các việc nằm trên chuỗi quyết định ngày hoàn thành dự án"
                    onClick={() => setCriticalOnly((current) => !current)}>
                    <Flame size={13} aria-hidden="true" /> Chỉ hiện việc không thể trễ ({health.chain.length})
                  </button>
                  {(memberFilter || criticalOnly) && (
                    <button type="button" className="text-link" onClick={() => { setMemberFilter(""); setCriticalOnly(false); }}>
                      Xóa lọc
                    </button>
                  )}
                </div>
              </div>
            )}
            {progressNotice}
            {planningView === "board" && (
              <section aria-labelledby="kanban-heading" className="space-y-3">
                <div className="section-bar">
                  <div>
                    <SectionTitle id="kanban-heading" icon={InkBoard}>Bảng công việc</SectionTitle>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {unassigned > 0 && <span className="badge badge-warning">{unassigned} chưa phân công</span>}
                    {members.length > 0 && ir.tasks.length > 0 && (
                      <button type="button" className="button" disabled={autoAssignBusy || !!phase}
                        onClick={() => void runAutoAssign(unassigned === 0)}>
                        {autoAssignBusy ? <LoaderCircle size={14} className="busy-icon" aria-hidden="true" /> : <Wand2 size={14} aria-hidden="true" />}
                        {autoAssignBusy ? "Đang tối ưu phân công…"
                          : unassigned > 0 ? `Tự chia người cho ${unassigned} việc`
                            : "Chia lại việc cho đều"}
                      </button>
                    )}
                    {unassigned > 0 && members.length === 1 && ir.tasks.some((task) => task.assignee_id == null && !lockedTasks.has(task.id)) && <button type="button" className="button"
                      onClick={() => changeProject((current) => ({ ...current, tasks: current.tasks.map((task) =>
                        task.assignee_id == null && !lockedTasks.has(task.id) ? { ...task, assignee_id: members[0].id } : task) }))}>
                      Gán các việc chưa hoàn thành cho {members[0].name}
                    </button>}
                  </div>
                </div>
                {autoAssignSummary && (
                  <div className="notice success space-y-1" role="status">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium">{autoAssignSummary.message}</p>
                      <button type="button" className="text-link shrink-0" onClick={() => setAutoAssignSummary(null)}>Đóng</button>
                    </div>
                    {autoAssignSummary.warnings.length > 0 && (
                      <ul className="list-disc pl-4 text-xs">
                        {autoAssignSummary.warnings.map((warning, idx) => <li key={idx}>{warning}</li>)}
                      </ul>
                    )}
                  </div>
                )}
                <div className="kanban-cover">
                  <Kanban key={instance} pinned={new Set(health.chain.map((task) => task.id))} remainingDurations={remainingDurations}
                    memberFilter={memberFilter} criticalOnly={criticalOnly}
                    tasks={ir.tasks} members={members} lockedTasks={lockedTasks} onEdit={openTaskEditor}
                    searchQuery={taskSearch} onAssign={(index, assignee_id) => updateTask(index, { assignee_id })}
                    onRemove={removeTask} canRemove={(index) => !completed.has(ir.tasks[index].id) && !protectTaskIdentity(ir.tasks[index])}
                    onAdd={(status) => openTaskEditor("new", status)}
                    onMove={(index, status) => updateTask(index, { status }, false)} />
                </div>
              </section>
            )}
            {planningView === "list" && (
              <section aria-labelledby="tasks-heading" className="space-y-2">
                <div className="section-bar">
                  <div>
                    <SectionTitle id="tasks-heading" icon={InkList}>Danh sách công việc</SectionTitle>
                    <p className="helper mt-1">Xem hết các việc trong một bảng, sửa tên, số ngày, việc phải làm trước và người làm.</p>
                  </div>
                  {unassigned > 0 && <span className="badge badge-warning">{unassigned} chưa phân công</span>}
                </div>
                <TaskTable tasks={ir.tasks} members={members} lockedTasks={lockedTasks} onEdit={openTaskEditor} onAdd={() => openTaskEditor("new")}
                  memberFilter={memberFilter} criticalOnly={criticalOnly} pinned={new Set(health.chain.map((task) => task.id))}
                  onAssign={(index, assignee_id) => updateTask(index, { assignee_id })}
                  onRemove={removeTask} canRemove={(index) => !completed.has(ir.tasks[index].id) && !protectTaskIdentity(ir.tasks[index])} />
              </section>
            )}
            {planningView === "timeline" && (
              <section aria-labelledby="schedule-heading" className="space-y-3">
                <div className="section-bar">
                  <div>
                    <SectionTitle id="schedule-heading" icon={InkGantt}>Lịch dự án</SectionTitle>
                    <p className="helper mt-1">Mỗi thanh là một việc: bắt đầu ngày nào, kéo dài bao lâu, phải chờ việc nào.</p>
                  </div>
                  {accepted && <span className={`badge ${outdated || acceptedAssessment?.daysLate ? "badge-warning" : "badge-success"}`}>{outdated ? "Cần cập nhật" : "Đã chấp nhận"}</span>}
                </div>
                {plans.stale && <p className="notice warning" role="status">Bạn vừa sửa dự án nên lịch gợi ý cũ không còn đúng. Bấm lập lịch lại nhé.</p>}
                {accepted ? (
                  <section className="panel section-pad space-y-3" aria-labelledby="accepted-heading">
                    {!!acceptedAssessment?.daysLate && (
                      <DeadlineWarning assessment={acceptedAssessment} accepted onRevise={revisePlan}
                        rescueOptions={rescueOptions} rescueLoading={rescueLoading} rescueError={rescueError}
                        onFindRescue={() => void findDeadlineRescue()} onApplyRescue={applyRescueOption} />
                    )}
                    {outdated && <p className="notice warning">Dự án vừa thay đổi. Bấm Lập lịch lại để xem lịch mới.</p>}
                    <Schedule plan={accepted} members={members} deadline={acceptedDeadline ?? null}
                      workCalendar={ir.work_calendar}
                      projectName={ir.project_name} memberFilter={memberFilter} criticalOnly={criticalOnly}
                      onOpenWeeklyReport={() => setWeeklyReportOpen(true)}
                      onExportNotice={(text) => setFileMessage({ tone: "success", text })} />
                  </section>
                ) : !proposal && (
                  <div className="empty-state" role="status">
                    <CircleHelp size={18} aria-hidden="true" />
                    <div><p className="font-medium text-zinc-100">Chưa có lịch</p><p>Chọn ngày bắt đầu, chia việc cho các bạn, rồi bấm tính lịch là có ngay.</p></div>
                  </div>
                )}
              </section>
            )}
            {planningView === "whatif" && (
              <WhatIfPanel
                ir={ir}
                calendar={calendar}
                lockedTaskIds={lockedTasks}
                onSimulate={(req: WhatIfRequest) => post<WhatIfResponse>("/api/what-if", req)}
                onAskNL={(question: string) => post<WhatIfNLResponse>("/api/ai/what-if-nl", { ir, calendar, question })}
                onApply={applyWhatIfScenario}
              />
            )}
            <section className="panel section-pad space-y-3 planning-run-panel" aria-labelledby="solve-heading">
              <div className="section-bar">
                <div>
                  <SectionTitle id="solve-heading" icon={InkSchedule}>Lập lịch</SectionTitle>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    <p className="helper">Bắt đầu: {calendar.project_start_date ? formatDate(calendar.project_start_date) : "Chưa chọn"} · Hạn: {calendar.target_deadline_date ? formatDate(calendar.target_deadline_date) : "Chưa đặt"}</p>
                    <button type="button" className="text-link" onClick={() => goTo("setup", "calendar-heading")}>Chỉnh ngày</button>
                    <button type="button" className="text-link" onClick={() => goTo("setup", "setup-team-step-heading")}>Chỉnh thành viên</button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="button" disabled={!!phase || localErrors.length > 0}
                    aria-describedby={localErrors.length ? "solve-requirements" : undefined} onClick={() => void validateProject(false)}>Kiểm tra</button>
                  <button className="button primary schedule-action" disabled={!!phase || localErrors.length > 0 || planningNeedsReport}
                    aria-describedby={planningNeedsReport ? "planning-progress-required" : localErrors.length ? "solve-requirements" : undefined}
                    onClick={() => void validateProject(true)}>
                    {planningPhase && planningPhase !== "validating" ? <LoaderCircle size={15} className="busy-icon" aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                    {planningPhase && planningPhase !== "validating" ? REQUEST_STATUS[planningPhase]
                      : accepted || hasPlanningResult ? "Lập lịch lại" : "Tính lịch ban đầu"}
                  </button>
                </div>
              </div>
              {planningPhase === "validating" && <p className="helper">{REQUEST_STATUS.validating}</p>}
              {confirmedAsOf && <p className="helper">Báo cáo dùng để lập lại lịch: đã xác nhận đến hết <time dateTime={confirmedAsOf}>{formatDate(confirmedAsOf)}</time>.</p>}
              {planningNeedsReport && <div id="planning-progress-required" className="notice warning">
                <p role="status">Bạn vừa sửa tiến độ nhưng lịch chưa tính lại theo đó.</p>
                <button className="text-link underline" onClick={() => goTo("recovery", "progress-heading")}>
                  Đến báo cáo tiến độ
                </button>
              </div>}
              {localErrors.length > 0 && (
                <div id="solve-requirements" className="notice warning">
                  <p className="font-semibold">Còn vài thứ trước khi máy xếp lịch được</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4" aria-label="Điều kiện lập lịch">
                    {localErrors.map((error, index) => <li key={index}>{error}</li>)}
                  </ul>
                  {unassignedCount > 0 && <button type="button" className="text-link mt-2 inline-flex items-center gap-1 underline"
                    onClick={() => goTo("planning", "kanban-heading")}>Mở bảng để phân công <ArrowRight size={14} aria-hidden="true" /></button>}
                </div>
              )}
              {feedback && (
                <div className={`notice ${feedback.errors.length ? "error" : "success"}`}
                  role={feedback.errors.length ? "alert" : undefined}>
                  <p className="font-medium">{feedback.message}</p>
                  {feedback.errors.length > 0 && (
                    <ul className="mt-1 list-disc space-y-1 whitespace-pre-line pl-4">
                      {feedback.errors.map((error, index) => <li key={index}>{error}</li>)}
                    </ul>
                  )}
                  {(accepted || proposal) && !feedback.errors.length && (
                    <button type="button" className="text-link mt-1 inline-flex items-center gap-1"
                      onClick={() => proposal?.source === "planning" ? focusSection("schedule-proposal") : goToTimeline()}>
                      Xem lịch <ArrowDown size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </section>
            {proposal?.source === "planning" && renderProposal()}
          </section>

          <section id="workspace-recovery" aria-labelledby="recovery-heading" hidden={workspace !== "recovery"} className="workspace-view">
            <ProgressEditor key={instance} calendar={calendar} tasks={ir.tasks} members={members} asOf={asOf} asOfInput={asOfInput} entries={entries} completed={completed}
              acceptedPlan={accepted} proposalPlan={proposal?.source === "progress" ? proposal.plan : null} minimumAsOf={minimumAsOf} canRequest={!phase && !localErrors.length && validReportingDate}
              projectNeedsCorrections={localErrors.length > 0} onOpenPlanning={() => goTo("planning", "solve-heading")}
              phase={progressPhase} pendingMessage={progressPhase ? REQUEST_STATUS[progressPhase] : ""}
              feedback={progressFeedback} hasProposal={proposal?.source === "progress"}
              hasPendingEdits={planningNeedsReport} confirmedAsOf={confirmedAsOf}
              todoReview={todoReview} todoConfirmed={todoConfirmed} onOpenKanban={goToBoard}
              onConfirmTodo={invalidateProposal}
              onDateChange={changeProgressDate}
              onEntryChange={changeProgressEntry}
              onStatusChange={(id, status) => {
                const index = ir.tasks.findIndex((task) => task.id === id);
                if (index >= 0) updateTask(index, { status }, false);
              }}
              onParseStandup={(note_text, as_of_date) => post<StandupProgressResponse>("/api/ai/standup-progress", {
                ir, calendar, as_of_date, note_text, locked_task_ids: [...lockedTasks],
              })}
              onApplyStandup={applyStandupUpdates}
              onOpenWeeklyReport={() => setWeeklyReportOpen(true)}
              onOpenSetup={() => goTo("setup", "source-heading")}
              onRequest={(solve) => void requestRecovery(solve)} />
            {accepted && (proposal?.source === "progress" || comparisonPair(plans)) && <section aria-labelledby="recovery-comparison-heading" className="space-y-3">
              <div className="section-bar">
                <SectionTitle id="recovery-comparison-heading" icon={InkCompare}>Lịch cũ và lịch mới</SectionTitle>
                {accepted && <button className="text-link" onClick={() => goTo("planning", "schedule-heading")}>Xem lịch đang áp dụng</button>}
              </div>
              {plans.stale && accepted && <p className="notice warning" role="status">Bạn vừa sửa dự án nên lịch gợi ý cũ không còn đúng. Bấm tính lại lịch nhé.</p>}
              {proposal?.source === "progress" ? renderProposal() : <PlanComparison plans={{ ...plans, proposal: null }} />}
            </section>}
          </section>
        </div>
      </main>
      {editedTask && (
        <TaskDialog task={editedTask} tasks={ir.tasks} members={members} currentActor={currentActor} projectName={ir.project_name}
          onSuggestDuration={(input) => post<TaskDurationSuggestion>("/api/planning/duration", input)}
          onBreakdownTask={(input: TaskBreakdownRequest) => post<TaskBreakdownResponse>("/api/ai/breakdown", input)}
          onReplaceWithSubtasks={typeof editing === "number" && !protectTaskIdentity(editedTask)
            ? (drafts) => replaceTaskWithSubtasks(editing, drafts)
            : undefined}
          onSave={saveTask} planningOnly={workspace !== "recovery"}
          lockId={typeof editing === "number" && protectTaskIdentity(editedTask)}
          onRemove={typeof editing === "number" && !protectTaskIdentity(editedTask) ? () => removeTask(editing) : undefined}
          onClose={() => setEditing(null)} />
      )}
      {weeklyReportOpen && (
        <WeeklyReportDialog
          projectName={ir.project_name}
          onGenerate={generateWeeklyReport}
          onClose={() => setWeeklyReportOpen(false)}
        />
      )}
      {reminderOpen && (
        <ReminderDialog
          projectName={ir.project_name}
          hasAcceptedPlan={Boolean(accepted)}
          items={upcomingReminders}
          settings={reminderSettings}
          onUpdateSettings={updateReminderSettings}
          onSendWebhook={(webhook_url, message) =>
            post<{ sent: boolean; detail: string }>("/api/reminders/webhook", {
              webhook_url,
              message,
              project_name: ir.project_name,
            })}
          onClose={() => setReminderOpen(false)}
        />
      )}
      {activityOpen && (
        <ActivityLogDialog
          entries={ir.activity_log ?? []}
          members={members}
          currentActor={currentActor}
          onChangeActor={changeActorName}
          onClear={() => setProject((current) => ({ ...current, ir: { ...current.ir, activity_log: [] }, dirty: true }))}
          onClose={() => setActivityOpen(false)}
        />
      )}
      {tourOpen && (
        <OnboardingTour
          onJump={(target) => {
            if (target === "setup") goTo("setup", "setup-team-step-heading");
            else if (target === "board") goToBoard();
            else if (target === "timeline") goToTimeline();
            else {
              setPlanningView("whatif");
              goTo("planning", "whatif-heading");
            }
          }}
          onClose={() => setTourOpen(false)}
        />
      )}
    </div>
  );
  // Help fields are siblings of the project edit-capture boundary, even when launched from a task dialog.
  return <ApplicationGuide workspace={workspace} api={helpApi} onNavigate={(destination) => {
    if (destination === "setup") goTo("setup", "source-heading");
    else if (destination === "calendar") goTo("setup", "calendar-heading");
    else if (destination === "board") goToBoard();
    else goTo("recovery", "progress-heading");
  }}>{projectView}</ApplicationGuide>;
}
