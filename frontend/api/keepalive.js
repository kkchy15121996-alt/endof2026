export const config = { runtime: "edge" };

export default async function keepAlive() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  const started = Date.now();
  try {
    const response = await fetch("https://endof2026.onrender.com/api/health", {
      cache: "no-store",
      signal: controller.signal,
    });
    return new Response(JSON.stringify({
      status: response.ok ? "ok" : "backend_unavailable",
      backend_status: response.status,
      latency_ms: Date.now() - started,
      timestamp: new Date().toISOString(),
    }), {
      status: response.ok ? 200 : 502,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } catch (error) {
    return new Response(JSON.stringify({
      status: "backend_unavailable",
      error: error instanceof Error ? error.name : "UnknownError",
      latency_ms: Date.now() - started,
      timestamp: new Date().toISOString(),
    }), {
      status: 502,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } finally {
    clearTimeout(timeout);
  }
}
