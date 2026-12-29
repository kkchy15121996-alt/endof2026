import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { TestAnalyticsOut } from "@/lib/types";

export default function StudentTestStats() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["tests", "my-analytics"],
    queryFn: () => apiGet<TestAnalyticsOut>("/tests/my-analytics"),
  });
  if (isLoading) return <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Loading test performance…</section>;
  if (isError || !data) return <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Test performance is temporarily unavailable.</section>;

  const strongest = [...data.subjects].sort((a, b) => b.accuracy - a.accuracy)[0];
  const needsWork = [...data.subjects].sort((a, b) => a.accuracy - b.accuracy)[0];
  const metrics = [
    ["Tests attempted", String(data.attempts)],
    ["Average accuracy", `${data.average_accuracy}%`],
    ["Best score", `${data.best_score_percent}%`],
    ["Average time", `${Math.floor(data.average_time_seconds / 60)}m ${data.average_time_seconds % 60}s`],
  ];
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5" data-testid="dashboard-test-stats">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900"><BarChart3 className="size-4 text-sky-700" /> Test performance</h2>
        <Link to="/test-series" className="text-sm font-semibold text-sky-700 hover:text-sky-900">Open Test Series →</Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {metrics.map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-bold text-slate-900">{value}</p></div>)}
      </div>
      {data.attempts > 0 && (
        <p className="text-sm text-slate-600">
          Strongest: <b>{strongest?.subject ?? "—"}</b>{strongest && ` (${strongest.accuracy}%)`}
          {" · "}Focus next: <b>{needsWork?.subject ?? "—"}</b>{needsWork && ` (${needsWork.accuracy}%)`}
        </p>
      )}
      {data.attempts === 0 && <p className="text-sm text-slate-500">Your score trend and subject analysis will appear after your first test.</p>}
    </section>
  );
}
