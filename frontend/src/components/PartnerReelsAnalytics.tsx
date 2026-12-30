import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiGet } from "@/lib/api";

type Analytics = {
  rpm_inr: number; partner_share_pct: number;
  kpis: { views: number; watch_hours: number; avd_seconds: number; retention_pct: number; saves: number; likes: number; shares: number; engagement_rate_pct: number; estimated_revenue_inr: number };
  pulse_48h: { label: string; views: number }[];
  trajectory: { date: string; views: number; watch_hours: number; revenue: number }[];
  retention_curve: { progress_pct: number; viewers: number }[];
  top_states: { name: string; views: number }[]; top_cities: { name: string; views: number }[];
  device_split: { name: string; views: number }[];
  reels: { reel_id: string; title: string; views: number; avg_watch_pct: number; saves: number; quiz_conversions: number; channel_clicks: number; revenue_inr: number }[];
};

export default function PartnerReelsAnalytics() {
  const [period, setPeriod] = useState("28d");
  const query = useQuery({ queryKey: ["partner-reel-analytics", period], queryFn: () => apiGet<Analytics>(`/partner/analytics?period=${period}`), refetchInterval: 10_000 });
  const data = query.data;
  const card = (label: string, value: string, note: string) => <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-2xl font-black text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-500">{note}</p></article>;
  return <section className="space-y-5 rounded-3xl border bg-slate-50 p-4 md:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-heading text-2xl font-black">Creator analytics</h2><p className="text-sm text-slate-500">YouTube Studio-style performance across your reels</p></div><div className="flex rounded-full border bg-white p-1">{[["7d", "7 days"], ["28d", "28 days"], ["lifetime", "Lifetime"]].map(([value, label]) => <button key={value} onClick={() => setPeriod(value)} className={`rounded-full px-3 py-2 text-xs font-bold ${period === value ? "bg-slate-900 text-white" : "text-slate-600"}`}>{label}</button>)}</div></div>
    {query.isLoading ? <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500">Loading your analytics…</div> : !data ? <div className="rounded-2xl bg-white p-6 text-sm text-slate-500">Analytics will appear as viewers watch and interact with your reels.</div> : <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{card("Views", data.kpis.views.toLocaleString(), "Selected period")}{card("Watch time", `${data.kpis.watch_hours} hr`, `AVD ${Math.floor(data.kpis.avd_seconds / 60)}m ${Math.round(data.kpis.avd_seconds % 60)}s · ${data.kpis.retention_pct}% retention`)}{card("Engagement", `${data.kpis.engagement_rate_pct}%`, `${data.kpis.saves} saves · ${data.kpis.likes} likes · ${data.kpis.shares} shares`)}{card("Estimated revenue", `₹${data.kpis.estimated_revenue_inr.toLocaleString()}`, `${data.partner_share_pct}% partner share · ₹${data.rpm_inr} RPM`)}</div>
      <div className="grid gap-4 xl:grid-cols-2"><article className="rounded-2xl border bg-white p-4"><h3 className="font-bold">48-hour real-time views</h3><div className="mt-3 h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.pulse_48h}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" interval={7}/><Tooltip/><Bar dataKey="views" fill="#6366f1" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div></article>
      <article className="rounded-2xl border bg-white p-4"><h3 className="font-bold">Views, watch time & revenue · 90 days</h3><div className="mt-3 h-52"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.trajectory}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="date" interval={13}/><YAxis/><Tooltip/><Line dataKey="views" stroke="#4f46e5" dot={false}/><Line dataKey="watch_hours" stroke="#059669" dot={false}/><Line dataKey="revenue" stroke="#f59e0b" dot={false}/></LineChart></ResponsiveContainer></div><p className="text-[11px] text-slate-400">Views, watch hours, and estimated ₹ revenue</p></article>
      <article className="rounded-2xl border bg-white p-4"><h3 className="font-bold">Audience retention</h3><div className="mt-3 h-48"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.retention_curve}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="progress_pct" unit="%"/><YAxis/><Tooltip/><Line type="monotone" dataKey="viewers" stroke="#e11d48" strokeWidth={2} dot={false}/></LineChart></ResponsiveContainer></div></article>
      <article className="rounded-2xl border bg-white p-4"><h3 className="font-bold">Audience geography & devices</h3><div className="mt-3 grid gap-4 sm:grid-cols-3">{[["Top states", data.top_states], ["Top cities", data.top_cities], ["Devices", data.device_split]].map(([label, rows]) => <div key={label as string}><p className="mb-2 text-xs font-bold uppercase text-slate-500">{label as string}</p>{(rows as {name:string;views:number}[]).slice(0,6).map((row) => <div key={row.name} className="mb-2 flex justify-between gap-2 text-xs"><span className="truncate">{row.name}</span><b>{row.views}</b></div>)}</div>)}</div></article></div>
      <article className="overflow-hidden rounded-2xl border bg-white"><h3 className="p-4 font-bold">Per-reel performance</h3><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{["Reel", "Views", "Avg watch %", "Saves", "Quiz conversions", "Channel clicks", "Revenue"].map((title) => <th key={title} className="px-3 py-3">{title}</th>)}</tr></thead><tbody>{data.reels.map((reel) => <tr key={reel.reel_id} className="border-t"><td className="max-w-56 truncate px-3 py-3 font-semibold">{reel.title}</td><td className="px-3">{reel.views}</td><td className="px-3">{reel.avg_watch_pct}%</td><td className="px-3">{reel.saves}</td><td className="px-3">{reel.quiz_conversions}</td><td className="px-3">{reel.channel_clicks}</td><td className="px-3">₹{reel.revenue_inr}</td></tr>)}</tbody></table></div></article>
    </>}
  </section>;
}
