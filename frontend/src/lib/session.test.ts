import { afterEach, describe, expect, it, vi } from "vitest";
import { beginSession } from "./session";
import { queryClient } from "./queryClient";

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe("session boundary", () => {
  it("persists the token and immediately populates the shared user query", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
    });
    const user = {
      id: "user-1",
      name: "Aspirant",
      email: "aspirant@example.com",
      streak_count: 0,
      streak_last: null,
      xp: 0,
      role: "student" as const,
      created_at: "2026-01-01T00:00:00Z",
    };

    beginSession({ token: "session-token", user });

    expect(values.get("kr_auth_token")).toBe("session-token");
    expect(queryClient.getQueryData(["me"])).toEqual(user);
  });
});
