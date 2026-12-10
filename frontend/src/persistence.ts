import { initialPlans, type PlanState } from "./plans.ts";
import type { SchedulingIR, Workspace } from "./types";

// Lưu toàn bộ dự án đang mở vào trình duyệt để tải lại trang không làm mất dữ liệu,
// và cho phép xuất/nhập cùng định dạng đó thành file JSON để chạy lại kịch bản demo.

export const STORAGE_KEY = "constraintlens.project.v1";
export const PROJECTS_STORAGE_KEY = "constraintlens.projects.v1";
export const FILE_FORMAT = "constraintlens-project";
export const FILE_VERSION = 1;

export interface ProjectLibraryItem {
  id: string;
  project: SavedProject;
}

export interface ProjectLibrary {
  activeId: string;
  items: ProjectLibraryItem[];
}

export type SetupMethod = "choose" | "ai" | "manual" | "template";

export interface SavedProject {
  format: typeof FILE_FORMAT;
  version: typeof FILE_VERSION;
  savedAt: string;
  ir: SchedulingIR;
  cover: string;
  customCover: string | null;
  usedTaskIds: string[];
  scheduleRevision: number;
  dateInputs: { start: string; deadline: string };
  asOfInput: string;
  entries: [string, string][];
  plans: PlanState;
  workspace: Workspace;
  setupMethod: SetupMethod;
  selectedPreset: string;
  steps: { tasks: boolean; team: boolean; dates: boolean };
}

export type SnapshotInput = Omit<SavedProject, "format" | "version" | "savedAt">;

export function createSnapshot(input: SnapshotInput, now = new Date()): SavedProject {
  return { format: FILE_FORMAT, version: FILE_VERSION, savedAt: now.toISOString(), ...input };
}

const WORKSPACES: readonly Workspace[] = ["setup", "planning", "recovery"];
const SETUP_METHODS: readonly SetupMethod[] = ["choose", "ai", "manual", "template"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === "string";
const isStringPairList = (value: unknown): value is [string, string][] =>
  Array.isArray(value) && value.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every(isString));

function isProjectIr(value: unknown): value is SchedulingIR {
  if (!isRecord(value) || !isString(value.project_name) || !Array.isArray(value.tasks)) return false;
  if (value.members != null && !Array.isArray(value.members)) return false;
  return value.tasks.every((task) => isRecord(task) && isString(task.id) && Array.isArray(task.dependencies));
}

function isPlanState(value: unknown): value is PlanState {
  if (!isRecord(value)) return false;
  return Object.keys(initialPlans).every((key) => key in value) && typeof value.revision === "number";
}

/**
 * Đọc dữ liệu đã lưu. Trả về `null` kèm lý do khi dữ liệu không đúng định dạng,
 * để giao diện báo lỗi rõ ràng thay vì mở một dự án hỏng.
 */
export function parseSnapshot(text: string): { project: SavedProject } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "File không phải JSON hợp lệ." };
  }
  if (!isRecord(data) || data.format !== FILE_FORMAT) return { error: "File này không phải dự án ConstraintLens." };
  if (data.version !== FILE_VERSION) return { error: `Phiên bản file ${String(data.version)} chưa được hỗ trợ.` };
  if (!isProjectIr(data.ir)) return { error: "Danh sách công việc trong file bị thiếu hoặc sai cấu trúc." };
  if (!isPlanState(data.plans)) return { error: "Dữ liệu lịch trong file bị thiếu hoặc sai cấu trúc." };
  const dates = data.dateInputs;
  const steps = data.steps;
  if (!isRecord(dates) || !isString(dates.start) || !isString(dates.deadline)) return { error: "Ngày dự án trong file sai cấu trúc." };
  if (!isRecord(steps)) return { error: "Trạng thái các bước thiết lập trong file sai cấu trúc." };
  if (!Array.isArray(data.usedTaskIds) || !data.usedTaskIds.every(isString) || !isStringPairList(data.entries)) {
    return { error: "Dữ liệu tiến độ trong file sai cấu trúc." };
  }
  return {
    project: {
      format: FILE_FORMAT,
      version: FILE_VERSION,
      savedAt: isString(data.savedAt) ? data.savedAt : "",
      ir: data.ir,
      cover: isString(data.cover) ? data.cover : "desk",
      customCover: isString(data.customCover) ? data.customCover : null,
      usedTaskIds: data.usedTaskIds,
      scheduleRevision: typeof data.scheduleRevision === "number" ? data.scheduleRevision : 0,
      dateInputs: { start: dates.start, deadline: dates.deadline },
      asOfInput: isString(data.asOfInput) ? data.asOfInput : "",
      entries: data.entries,
      plans: data.plans,
      workspace: WORKSPACES.includes(data.workspace as Workspace) ? data.workspace as Workspace : "setup",
      setupMethod: SETUP_METHODS.includes(data.setupMethod as SetupMethod) ? data.setupMethod as SetupMethod : "choose",
      selectedPreset: isString(data.selectedPreset) ? data.selectedPreset : "",
      steps: { tasks: steps.tasks === true, team: steps.team === true, dates: steps.dates === true },
    },
  };
}

/** Lịch đề xuất chưa chấp nhận không được khôi phục: người dùng tính lại khi cần. */
export function withoutPendingProposal(project: SavedProject): SavedProject {
  return project.plans.proposal ? { ...project, plans: { ...project.plans, proposal: null } } : project;
}

export function loadStoredProject(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage) {
  try {
    const text = storage?.getItem(STORAGE_KEY);
    if (!text) return null;
    const parsed = parseSnapshot(text);
    return "project" in parsed ? withoutPendingProposal(parsed.project) : null;
  } catch {
    return null;
  }
}

export type SaveOutcome = "saved" | "savedWithoutCover" | "failed";

export function storeProject(project: SavedProject, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): SaveOutcome {
  if (!storage) return "failed";
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(project));
    return "saved";
  } catch {
    // Ảnh nền tự tải lên có thể vượt giới hạn bộ nhớ trình duyệt: lưu dự án mà không kèm ảnh.
    if (!project.customCover) return "failed";
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ ...project, customCover: null, cover: project.cover === "custom" ? "desk" : project.cover }));
      return "savedWithoutCover";
    } catch {
      return "failed";
    }
  }
}

export function clearStoredProject(storage: Pick<Storage, "removeItem"> | undefined = globalThis.localStorage) {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // Bộ nhớ trình duyệt bị chặn: không có gì để xóa.
  }
}

export function exportFileName(projectName: string, now = new Date()) {
  const slug = projectName.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "du-an";
  return `${slug}-${now.toISOString().slice(0, 10)}.constraintlens.json`;
}

export function makeProjectId(now = Date.now(), random = Math.random()): string {
  return `proj-${now.toString(36)}-${Math.floor(random * 0xffff).toString(36)}`;
}

/** Đọc danh sách nhiều dự án; tự chuyển đổi dự án đơn cũ sang thư viện nếu chưa có. */
export function loadProjectLibrary(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): ProjectLibrary | null {
  try {
    const raw = storage?.getItem(PROJECTS_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && isString(parsed.activeId) && Array.isArray(parsed.items)) {
        const items: ProjectLibraryItem[] = [];
        for (const entry of parsed.items) {
          if (!isRecord(entry) || !isString(entry.id) || !entry.id.trim()) continue;
          const validated = parseSnapshot(JSON.stringify(entry.project));
          if ("project" in validated) {
            items.push({ id: entry.id, project: withoutPendingProposal(validated.project) });
          }
        }
        if (items.length > 0) {
          const activeId = items.some((item) => item.id === parsed.activeId) ? parsed.activeId : items[0].id;
          return { activeId, items };
        }
      }
    }
  } catch {
    // Dữ liệu thư viện lỗi: thử khôi phục từ dự án đơn cũ.
  }
  const legacy = loadStoredProject(storage);
  if (!legacy) return null;
  return { activeId: "proj-default", items: [{ id: "proj-default", project: legacy }] };
}

export function upsertLibraryProject(library: ProjectLibrary | null, id: string, project: SavedProject): ProjectLibrary {
  const clean = withoutPendingProposal(project);
  const existing = library?.items ?? [];
  const found = existing.some((item) => item.id === id);
  const items = found
    ? existing.map((item) => item.id === id ? { id, project: clean } : item)
    : [{ id, project: clean }, ...existing];
  return { activeId: id, items };
}

export function duplicateLibraryProject(library: ProjectLibrary, sourceId: string, newId = makeProjectId(), now = new Date()): ProjectLibrary | null {
  const source = library.items.find((item) => item.id === sourceId);
  if (!source) return null;
  const baseName = source.project.ir.project_name.trim() || "Dự án mới";
  const copyName = baseName.endsWith("(bản sao)") ? baseName : `${baseName} (bản sao)`;
  const copied: SavedProject = {
    ...withoutPendingProposal(source.project),
    savedAt: now.toISOString(),
    ir: { ...source.project.ir, project_name: copyName },
  };
  return { activeId: newId, items: [{ id: newId, project: copied }, ...library.items] };
}

export function deleteLibraryProject(library: ProjectLibrary, id: string): ProjectLibrary | null {
  const remaining = library.items.filter((item) => item.id !== id);
  if (remaining.length === 0) return null;
  const activeId = library.activeId === id ? remaining[0].id : library.activeId;
  return { activeId, items: remaining };
}

export function storeProjectLibrary(
  library: ProjectLibrary,
  storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage,
): SaveOutcome {
  if (!storage) return "failed";
  const active = library.items.find((item) => item.id === library.activeId) ?? library.items[0];
  try {
    storage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(library));
    if (active) storage.setItem(STORAGE_KEY, JSON.stringify(active.project));
    return "saved";
  } catch {
    const stripped: ProjectLibrary = {
      activeId: library.activeId,
      items: library.items.map((item) => ({
        ...item,
        project: {
          ...item.project,
          customCover: null,
          cover: item.project.cover === "custom" ? "desk" : item.project.cover,
        },
      })),
    };
    const activeStripped = stripped.items.find((item) => item.id === stripped.activeId) ?? stripped.items[0];
    try {
      storage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(stripped));
      if (activeStripped) storage.setItem(STORAGE_KEY, JSON.stringify(activeStripped.project));
      return "savedWithoutCover";
    } catch {
      return "failed";
    }
  }
}

export function clearProjectLibrary(storage: Pick<Storage, "removeItem"> | undefined = globalThis.localStorage) {
  try {
    storage?.removeItem(PROJECTS_STORAGE_KEY);
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // Bộ nhớ trình duyệt bị chặn.
  }
}
