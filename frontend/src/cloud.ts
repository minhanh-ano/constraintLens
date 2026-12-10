import type { SavedProject } from "./persistence";

// Lưu dự án lên mạng (chia sẻ bằng link) và đăng nhập Google tuỳ chọn.
// Máy chủ chưa bật database thì mọi thứ vẫn chạy, dự án chỉ lưu trên trình duyệt như cũ.

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
export const AUTH_KEY = "constraintlens.auth.v1";
export const LINK_KEY = "constraintlens.cloud.v1";
export const LINK_PARAM = "p";

export interface CloudStatus { enabled: boolean; storage: string | null; google_client_id: string | null }
export interface CloudUser { id: number; email: string; name: string; picture: string }
export interface CloudAuth { token: string; user: CloudUser }
export interface CloudLink { id: string; version: number; savedAt: string }
export interface SavedInfo { id: string; version: number; updated_at: string; owned: boolean }
export interface LoadedProject extends SavedInfo { project: unknown }
export interface ProjectSummary { id: string; name: string; updated_at: string; tasks: number; members: number }

export class CloudError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit & { token?: string | null } = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  let response: Response;
  try {
    response = await fetch(API_BASE + path, { ...init, headers });
  } catch {
    throw new CloudError("Không kết nối được máy chủ. Dự án vẫn được lưu trên trình duyệt này.", 0);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new CloudError(typeof data?.detail === "string" ? data.detail : `Máy chủ trả về lỗi ${response.status}.`, response.status);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const cloudApi = {
  status: () => call<CloudStatus>("/api/cloud/status"),
  login: (credential: string) => call<CloudAuth>("/api/auth/google", { method: "POST", body: JSON.stringify({ credential }) }),
  me: (token: string) => call<CloudUser>("/api/auth/me", { token }),
  mine: (token: string) => call<ProjectSummary[]>("/api/projects", { token }),
  load: (id: string, token?: string | null) => call<LoadedProject>(`/api/projects/${encodeURIComponent(id)}`, { token }),
  create: (project: SavedProject, token?: string | null) =>
    call<SavedInfo>("/api/projects", { method: "POST", token, body: JSON.stringify({ project }) }),
  save: (id: string, project: SavedProject, baseVersion: number, token?: string | null, force = false) =>
    call<SavedInfo>(`/api/projects/${encodeURIComponent(id)}`, {
      method: "PUT", token, body: JSON.stringify({ project, base_version: baseVersion, force }),
    }),
  remove: (id: string, token: string) => call<void>(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE", token }),
};

function readJson<T>(key: string, valid: (value: unknown) => value is T): T | null {
  try {
    const text = globalThis.localStorage?.getItem(key);
    const value: unknown = text ? JSON.parse(text) : null;
    return valid(value) ? value : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    if (value == null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Bộ nhớ trình duyệt bị chặn: chỉ mất phần ghi nhớ, không ảnh hưởng dự án.
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isAuth = (value: unknown): value is CloudAuth =>
  isRecord(value) && typeof value.token === "string" && isRecord(value.user) && typeof value.user.name === "string";
const isLink = (value: unknown): value is CloudLink =>
  isRecord(value) && typeof value.id === "string" && typeof value.version === "number";

export const loadAuth = () => readJson(AUTH_KEY, isAuth);
export const storeAuth = (auth: CloudAuth | null) => writeJson(AUTH_KEY, auth);
export const loadLink = () => readJson(LINK_KEY, isLink);
export const storeLink = (link: CloudLink | null) => writeJson(LINK_KEY, link);

/** Mã dự án trong link `?p=...`, nếu có. */
export function linkedIdFromUrl(href = globalThis.location?.href ?? ""): string | null {
  try {
    const id = new URL(href).searchParams.get(LINK_PARAM);
    return id && /^[a-z0-9]{4,16}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function shareUrl(id: string, origin = globalThis.location?.origin ?? "") {
  return `${origin}/?${LINK_PARAM}=${id}`;
}

/** Ghi link dự án lên thanh địa chỉ (không tải lại trang) để chép/đánh dấu trang là có ngay. */
export function showLinkInAddressBar(id: string | null) {
  try {
    const url = new URL(globalThis.location.href);
    if (id) url.searchParams.set(LINK_PARAM, id);
    else url.searchParams.delete(LINK_PARAM);
    globalThis.history.replaceState(globalThis.history.state, "", url);
  } catch {
    // Không đổi được địa chỉ: link vẫn có trong ô chia sẻ.
  }
}

/** So sánh nội dung dự án, bỏ qua giờ lưu và tab đang mở, để không lưu online khi không có gì đổi. */
export function contentKey(project: SavedProject) {
  return JSON.stringify({ ...project, savedAt: "", workspace: "" });
}

// ---------------------------------------------------------------------------
// Nút "Đăng nhập bằng Google" (Google Identity Services)
// ---------------------------------------------------------------------------
interface GoogleId {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void; ux_mode?: string }): void;
  renderButton(element: HTMLElement, options: Record<string, unknown>): void;
  disableAutoSelect(): void;
}
declare global {
  interface Window { google?: { accounts: { id: GoogleId } } }
}

let googleScript: Promise<GoogleId> | null = null;

export function loadGoogleIdentity(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  googleScript ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("Google chưa sẵn sàng."));
    script.onerror = () => {
      googleScript = null;
      reject(new Error("Không tải được nút đăng nhập Google. Kiểm tra mạng rồi thử lại."));
    };
    document.head.append(script);
  });
  return googleScript;
}
