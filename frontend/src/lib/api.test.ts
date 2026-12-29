import { afterEach, describe, expect, it, vi } from "vitest";
import { apiGet, resolveApiBase, setStoredAuthToken } from "./api";

afterEach(() => {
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
        headers: { Authorization: "Bearer session-token" },
        credentials: "include",
      }),
    );
  });
});
