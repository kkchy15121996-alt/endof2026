import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { apiGet } from "@/lib/api";

type Row = { name: string; handle: string; tier: string; verified_conversions: number; commission_boost_pct: number };
export default function AffiliateLeaderboard() {
  const query = useQuery({ queryKey: ["affiliate-leaderboard"], queryFn: () => apiGet<{ leaderboard: Row[] }>("/affiliates/leaderboard"), refetchInterval: 60_000 });
  return <section className="rounded-3xl border bg-white p-5"><div className="flex items-center gap-2"><Trophy className="size-5 text-amber-600"/><div><p className="text-xs font-black uppercase tracking-widest text-amber-700">Verified creator leaderboard</p><h2 className="font-heading text-xl font-black">Growth tiers &amp; rewards</h2></div></div><div className="mt-3 divide-y">{(query.data?.leaderboard ?? []).slice(0, 10).map((row, index) => <div key={`${row.name}-${index}`} className="flex items-center gap-3 py-2 text-xs"><b className="w-6 text-slate-400">#{index + 1}</b><span className="min-w-0 flex-1 truncate font-bold">{row.name}{row.handle ? ` · @${row.handle}` : ""}</span><span className="rounded-full bg-indigo-50 px-2 py-1 font-black text-indigo-700">{row.tier} +{row.commission_boost_pct}%</span><span className="text-slate-500">{row.verified_conversions} orders</span></div>)}{!query.data?.leaderboard.length && <p className="py-4 text-center text-xs text-slate-500">Verified partner conversions will build the leaderboard.</p>}</div></section>;
}
