import { useQuery } from "@tanstack/react-query";
import { Crown, Medal, Users } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { Leaderboard as LeaderboardData } from "@/lib/types";
import { cn } from "@/lib/utils";

// Rank card + top-20 table shown after every test submission.
export default function Leaderboard({ testId, rank, participants, percentile }: { testId: string; rank: number; participants: number; percentile: number }) {
  const { data } = useQuery({ queryKey: ["tests", testId, "leaderboard"], queryFn: () => apiGet<LeaderboardData>(`/tests/${testId}/leaderboard`) });
  return (
    <section className="grid grid-cols-1 gap-6 lg:grid-cols-12" data-testid="test-leaderboard">
      <div className="flex flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-sky-600 to-sky-800 p-8 text-center text-white lg:col-span-4">
        <Crown className="size-8 text-amber-300" />
        <p className="mt-3 text-xs font-semibold uppercase tracking-[0.18em] text-sky-100">Your rank</p>
        <p className="font-mono text-6xl font-bold" data-testid="leaderboard-my-rank">#{rank}</p>
        <p className="mt-1 text-sm text-sky-100" data-testid="leaderboard-participants"><Users className="mr-1 inline size-4" />of {participants} aspirant{participants === 1 ? "" : "s"}</p>
        <p className="mt-4 rounded-full bg-white/15 px-4 py-1.5 text-sm font-semibold" data-testid="leaderboard-percentile">{percentile}th percentile</p>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-8">
        <h2 className="font-heading text-2xl text-slate-900">Leaderboard</h2>
        <p className="text-xs text-slate-400">Best attempt per aspirant</p>
        <div className="mt-4 divide-y divide-slate-100" data-testid="leaderboard-rows">
          {data?.rows.map((r) => (
            <div key={`${r.rank}-${r.name}`} className={cn("flex items-center gap-3 px-2 py-2.5 text-sm", r.is_me && "rounded-lg bg-sky-50 font-semibold")}>
              <span className="w-8 text-center font-mono font-bold text-slate-500">
                {r.rank <= 3 ? <Medal className={cn("mx-auto size-5", r.rank === 1 ? "text-amber-500" : r.rank === 2 ? "text-slate-400" : "text-orange-400")} /> : r.rank}
              </span>
              <span className="flex-1 text-slate-800">{r.name}{r.is_me ? " (you)" : ""}</span>
              <span className="font-mono text-sky-700">{r.score}/{r.max_score}</span>
            </div>
          ))}
          {!data && <p className="py-4 text-sm text-slate-400">Loading ranks…</p>}
        </div>
      </div>
    </section>
  );
}
