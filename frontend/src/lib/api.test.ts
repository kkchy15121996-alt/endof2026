import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiTimeoutError, apiAuthPost, apiGet, resolveApiBase, setStoredAuthToken, wakeBackend } from "./api";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("API base URL", () => {
  it("uses the Vite proxy on localhost", () => {
    expect(resolveApiBase("localhost")).toBe("/api");
    expect(resolveApiBase("127.0.0.1")).toBe("/api");
  });

  it("falls back to the live Render API on deployed hostnames", () => {
    expect(resolveApiBase("kapaglobal.in")).toBe(
      "https://endof2026.onrender.com/api",
    );
    expect(resolveApiBase("www.kapaglobal.in")).toBe(
      "https://endof2026.onrender.com/api",
    );
  });

  it("normalizes an explicitly configured API origin", () => {
    expect(resolveApiBase("kapaglobal.in", "https://backend.example/")).toBe(
      "https://backend.example/api",
    );
  });

  it("adds the locally stored session token as a bearer header", async () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", {
      location: { search: "", host: "localhost", origin: "http://localhost" },
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response("null"));
    vi.stubGlobal("fetch", fetchMock);
    setStoredAuthToken("session-token");

    await apiGet("/auth/me");

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: { Authorization: "Bearer session-token", "X-Tenant-Host": "localhost" },
        credentials: "include",
      }),
    );
  });

  it("aborts secondary public syncs after five seconds", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {
      location: { search: "", host: "localhost", origin: "http://localhost" },
      localStorage: { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() },
    });
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }));
    vi.stubGlobal("fetch", fetchMock);

    const request = apiGet("/offers");
    const timeoutAssertion = expect(request).rejects.toBeInstanceOf(ApiTimeoutError);
    await vi.advanceTimersByTimeAsync(5_000);

    await timeoutAssertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("backend wake and auth retry", () => {
  it("wakes the backend through the health endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(wakeBackend()).resolves.toMatchObject({ online: true, endpoint: "health" });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/health"),
      expect.objectContaining({ credentials: "omit", cache: "no-store" }),
    );
  });

  it("falls back to site settings when the health route is unavailable", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(wakeBackend()).resolves.toMatchObject({ online: true, endpoint: "site-settings" });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("/api/site-settings"),
      expect.any(Object),
    );
  });

  it("retries transient auth network failures and reports connection state", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("window", {
      location: { search: "", host: "kapaglobal.in" },
      localStorage: { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() },
    });
    const onState = vi.fn();

    await expect(apiAuthPost("/auth/send-otp", { channel: "email" }, onState)).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(onState).toHaveBeenCalledWith("retrying");
    expect(onState).toHaveBeenLastCalledWith(null);
  });
});
