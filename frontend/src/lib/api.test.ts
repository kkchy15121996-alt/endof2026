import { describe, expect, it } from "vitest";
import { resolveApiBase } from "./api";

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
});
