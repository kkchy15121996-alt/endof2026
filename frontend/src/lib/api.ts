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

export class ApiTimeoutError extends Error {
  constructor() {
    super("The request timed out");
    this.name = "ApiTimeoutError";
  }
}

export type BackendWakeResult = {
  online: boolean;
  latencyMs: number;
  endpoint?: "health" | "site-settings";
};

export type AuthRequestState = "connecting" | "retrying" | null;

type JsonBody = unknown;
const AUTH_TOKEN_STORAGE_KEY = "kr_auth_token";
const PUBLIC_CACHE_PREFIX = "kg_public_cache_v1:";
const PUBLIC_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PUBLIC_CACHE_MAX_ENTRY_CHARS = 1_500_000;
const PUBLIC_CACHE_MAX_ENTRIES = 64;
const PUBLIC_CACHE_PATHS = new Set(["/site-settings", "/exams/catalog", "/notifications", "/offers", "/reels", "/print/catalog"]);
const SECONDARY_SYNC_PATHS = new Set(["/site-settings", "/notifications", "/offers", "/reels"]);
const SECONDARY_SYNC_TIMEOUT_MS = 5_000;
const WAKE_PROBE_TIMEOUT_MS = 8_000;
const AUTH_REQUEST_TIMEOUT_MS = 15_000;
const AUTH_RETRY_COUNT = 3;
let wakeInFlight: Promise<BackendWakeResult> | null = null;
const publicRequestsInFlight = new Map<string, Promise<unknown>>();
const secondarySyncGate: Promise<void> = (() => {
  if (typeof window === "undefined" || typeof document === "undefined") return Promise.resolve();

  const waitUntilLoadPlusDelay = (loadedAt: number) => new Promise<void>((resolve) => {
    const remainingDelay = Math.max(0, loadedAt + 600 - Date.now());
    window.setTimeout(resolve, remainingDelay);
  });

  if (document.readyState === "complete") return waitUntilLoadPlusDelay(Date.now());
  return new Promise<number>((resolve) => {
    window.addEventListener("load", () => resolve(Date.now()), { once: true });
  }).then(waitUntilLoadPlusDelay);
})();

export type TokenGetter = () => Promise<string | null | undefined>;
let getAuthToken: TokenGetter | null = null;

type PublicCacheEnvelope = { version: 1; storedAt: number; value: unknown };

function publicCacheDescriptor(path: string, headers: Record<string, string>): { key: string; canonicalPath: string } | null {
  if (typeof window === "undefined") return null;
  const url = new URL(path, window.location.origin);
  if (!PUBLIC_CACHE_PATHS.has(url.pathname)) return null;
  const params = Array.from(url.searchParams.entries()).sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv));
  const canonicalPath = `${url.pathname}${params.length ? `?${new URLSearchParams(params).toString()}` : ""}`;
  const tenant = headers["X-Tenant-Host"] || window.location.host;
  return {
    key: `${PUBLIC_CACHE_PREFIX}${encodeURIComponent(API_BASE)}:${encodeURIComponent(tenant)}:${encodeURIComponent(canonicalPath)}`,
    canonicalPath,
  };
}

function readPublicCache(key: string): PublicCacheEnvelope | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const envelope = parsed as Partial<PublicCacheEnvelope>;
    if (envelope.version !== 1 || typeof envelope.storedAt !== "number" || !("value" in envelope)) return null;
    if (Date.now() - envelope.storedAt > PUBLIC_CACHE_MAX_AGE_MS) {
      window.localStorage.removeItem(key);
      return null;
    }
    return envelope as PublicCacheEnvelope;
  } catch {
    return null;
  }
}

function writePublicCache(key: string, value: unknown): void {
  try {
    const serialized = JSON.stringify({ version: 1, storedAt: Date.now(), value } satisfies PublicCacheEnvelope);
    if (serialized.length > PUBLIC_CACHE_MAX_ENTRY_CHARS) return;
    const entries: { key: string; storedAt: number }[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const currentKey = window.localStorage.key(index);
      if (!currentKey?.startsWith(PUBLIC_CACHE_PREFIX)) continue;
      const raw = window.localStorage.getItem(currentKey);
      if (!raw) continue;
      try {
        const current = JSON.parse(raw) as Partial<PublicCacheEnvelope>;
        entries.push({ key: currentKey, storedAt: typeof current.storedAt === "number" ? current.storedAt : 0 });
      } catch {
        window.localStorage.removeItem(currentKey);
      }
    }
    entries.sort((a, b) => a.storedAt - b.storedAt);
    while (entries.length >= PUBLIC_CACHE_MAX_ENTRIES) {
      const oldest = entries.shift();
      if (oldest && oldest.key !== key) window.localStorage.removeItem(oldest.key);
    }
    try {
      window.localStorage.setItem(key, serialized);
    } catch {
      for (const entry of entries) {
        if (entry.key === key) continue;
        window.localStorage.removeItem(entry.key);
        try {
          window.localStorage.setItem(key, serialized);
          return;
        } catch {
          // Keep evicting old public snapshots until the browser accepts this one.
        }
      }
      console.warn("Could not save the public response to browser storage");
    }
  } catch {
    console.warn("Public response caching is unavailable in this browser");
  }
}

function invalidatePublicCache(): void {
  try {
    const keys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(PUBLIC_CACHE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Cache invalidation must not block a successful admin save.
  }
}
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

function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response>;
function fetchWithTimeout<T>(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  consumeResponse: (response: Response) => Promise<T>,
): Promise<T>;
async function fetchWithTimeout<T>(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  consumeResponse?: (response: Response) => Promise<T>,
): Promise<Response | T> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    return consumeResponse ? await consumeResponse(response) : response;
  } catch (error) {
    if (timedOut) throw new ApiTimeoutError();
    throw error;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

async function probeBackend(path: string): Promise<boolean> {
  try {
    const response = await fetchWithTimeout(
      `${API_BASE}${path}`,
      { method: "GET", credentials: "omit", cache: "no-store", mode: "cors" },
      WAKE_PROBE_TIMEOUT_MS,
    );
    return response.ok;
  } catch {
    return false;
  }
}

export function wakeBackend(): Promise<BackendWakeResult> {
  if (wakeInFlight) return wakeInFlight;
  const startedAt = Date.now();
  const pending = (async (): Promise<BackendWakeResult> => {
    if (await probeBackend("/health")) {
      return { online: true, latencyMs: Date.now() - startedAt, endpoint: "health" };
    }
    if (await probeBackend("/site-settings")) {
      return { online: true, latencyMs: Date.now() - startedAt, endpoint: "site-settings" };
    }
    return { online: false, latencyMs: Date.now() - startedAt };
  })();
  const shared = pending.finally(() => {
    wakeInFlight = null;
  });
  wakeInFlight = shared;
  return shared;
}

async function request<T>(
  method: string,
  path: string,
  body?: JsonBody,
  timeoutMs?: number,
): Promise<T> {
  const headers = await getAuthHeaders();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const requestPath = method === "GET" ? `${path}${path.includes("?") ? "&" : "?"}_t=${Date.now()}` : path;
  const cacheDescriptor = method === "GET" ? publicCacheDescriptor(path, headers) : null;
  const isSecondarySync = method === "GET"
    && typeof window !== "undefined"
    && SECONDARY_SYNC_PATHS.has(new URL(path, window.location.origin).pathname);
  const requestTimeoutMs = timeoutMs ?? (isSecondarySync ? SECONDARY_SYNC_TIMEOUT_MS : undefined);
  const init: RequestInit = {
    method,
    headers,
    credentials: "include",
    cache: method === "GET" ? "no-store" : "default",
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  const send = async (targetPath: string): Promise<T> => {
    if (isSecondarySync) await secondarySyncGate;
    const parseResponse = async (res: Response): Promise<T> => {
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new ApiError(res.status, errBody);
      }
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    };
    if (requestTimeoutMs) {
      return fetchWithTimeout(`${API_BASE}${targetPath}`, init, requestTimeoutMs, parseResponse);
    }
    const res = await fetch(`${API_BASE}${targetPath}`, init);
    return parseResponse(res);
  };
  if (cacheDescriptor) {
    const cached = readPublicCache(cacheDescriptor.key);
    const refresh = () => {
      const pending = publicRequestsInFlight.get(cacheDescriptor.key);
      if (pending) return pending as Promise<T>;
      let requestPromise: Promise<T>;
      requestPromise = send(requestPath)
        .then((fresh) => {
          writePublicCache(cacheDescriptor.key, fresh);
          return fresh;
        })
        .finally(() => {
          if (publicRequestsInFlight.get(cacheDescriptor.key) === requestPromise) {
            publicRequestsInFlight.delete(cacheDescriptor.key);
          }
        });
      publicRequestsInFlight.set(cacheDescriptor.key, requestPromise);
      return requestPromise;
    };
    if (cached) {
      void refresh().catch((error: unknown) => {
        console.warn("Background refresh for a cached public response failed", error);
      });
      return cached.value as T;
    }
    return refresh();
  }
  const response = await send(requestPath);
  if (method === "PUT" && path === "/admin/site-settings") invalidatePublicCache();
  return response;
}

function isRetryableAuthError(error: unknown): boolean {
  if (error instanceof ApiTimeoutError || error instanceof TypeError) return true;
  if (error instanceof ApiError) {
    return [500, 502, 503, 504].includes(error.status);
  }
  return error instanceof Error && error.name === "AbortError";
}

function waitBeforeRetry(retry: number): Promise<void> {
  return new Promise(resolve => globalThis.setTimeout(resolve, 300 * 2 ** retry));
}

export async function apiAuthPost<T>(
  path: string,
  body: JsonBody,
  onState?: (state: AuthRequestState) => void,
): Promise<T> {
  try {
    for (let attempt = 0; attempt <= AUTH_RETRY_COUNT; attempt += 1) {
      onState?.(attempt === 0 ? "connecting" : "retrying");
      await wakeBackend();
      try {
        return await request<T>("POST", path, body, AUTH_REQUEST_TIMEOUT_MS);
      } catch (error) {
        if (attempt === AUTH_RETRY_COUNT || !isRetryableAuthError(error)) throw error;
        await waitBeforeRetry(attempt);
      }
    }
    throw new Error("Authentication request did not complete");
  } finally {
    onState?.(null);
  }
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
