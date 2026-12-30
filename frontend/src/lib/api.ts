// Keep Vite's same-origin proxy locally, but never send a production client to its own host.
export function resolveApiBase(hostname: string, configuredApiUrl?: string): string {
  const normalizedHost = hostname.toLowerCase();
  const isLocalhost =
    normalizedHost === "localhost" || normalizedHost === "127.0.0.1";
  const backendOrigin =
    configuredApiUrl?.trim() ||
    (isLocalhost ? "" : "https://endof2026.onrender.com");
  return `${backendOrigin.replace(/\/+$/, "")}/api`;
}

const hostname = typeof window === "undefined" ? "" : window.location.hostname;
export const API_BASE = resolveApiBase(hostname, import.meta.env.VITE_API_URL);

// Fields are declared, not constructor parameter properties: tsconfig sets
// erasableSyntaxOnly, which rejects `constructor(readonly status: number)`.
export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`request failed with ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

type JsonBody = unknown;
const AUTH_TOKEN_STORAGE_KEY = "kr_auth_token";

export type TokenGetter = () => Promise<string | null | undefined>;
let getAuthToken: TokenGetter | null = null;
export function setAuthTokenGetter(getter: TokenGetter | null): void {
  getAuthToken = getter;
}

export function getStoredAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
}

export function setStoredAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  else window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = (await getAuthToken?.()) || getStoredAuthToken();
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  if (typeof window !== "undefined") {
    const previewTenant = new URLSearchParams(window.location.search).get("tenant");
    headers["X-Tenant-Host"] = previewTenant ? `${previewTenant}.kapaglobal.in` : window.location.host;
  }
  return headers;
}

async function request<T>(method: string, path: string, body?: JsonBody): Promise<T> {
  const headers = await getAuthHeaders();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const requestPath = method === "GET" ? `${path}${path.includes("?") ? "&" : "?"}_t=${Date.now()}` : path;
  const res = await fetch(`${API_BASE}${requestPath}`, {
    method,
    headers,
    credentials: "include",
    cache: method === "GET" ? "no-store" : "default",
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // FastAPI reports request-validation failures as 422 with a {detail: [...]} body.
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new ApiError(res.status, errBody);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// The response type is yours to declare: nothing infers across the Python boundary, so a
// TS interface here mirrors the endpoint's Pydantic model by hand — keep the two in sync.
export const apiGet = <T>(path: string) => request<T>("GET", path);
export const apiPost = <T>(path: string, body?: JsonBody) => request<T>("POST", path, body ?? null);
export const apiPut = <T>(path: string, body?: JsonBody) => request<T>("PUT", path, body ?? null);
export const apiPatch = <T>(path: string, body?: JsonBody) =>
  request<T>("PATCH", path, body ?? null);
export const apiDelete = <T>(path: string) => request<T>("DELETE", path);

// Multipart upload (files) — same /api base and ApiError contract; the browser sets the boundary.
export async function apiUpload<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: await getAuthHeaders(),
    body: form,
    credentials: "include",
  });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return (await res.json()) as T;
}
