import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, Line, LineChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Check, ChevronLeft, ChevronRight, Flame, Share2, Target, Zap } from "lucide-react";
import { apiGet, apiPut } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import { usePublicSiteSettings } from "@/hooks/useSite";
import type { TestAttemptOut } from "@/lib/types";

interface TargetExam { exam_id: string; exam_name: string; exam_date: string; target_date?: string; category_target: string }
interface ExamSetting { exam_id: string; exam_name: string; exam_date: string; default_cohort_size: number }
interface Catalog { folders: { id: string; name: string; logo_url: string }[]; settings: ExamSetting[] }
interface Mission { id: string; title: string; detail: string; action: string; href: string }
interface OfficialAlert { id:string; title:string; conducting_body:string; synced_at:string }

const quotes = [
  "The exam does not reward the busiest aspirant. It rewards the most precise one.",
  "One clean 15-minute sprint today beats a perfect plan you never start.",
  "Your rank is built in the questions you refuse to leave unanswered.",
  "आज का 15 मिनट कल का चयन तय कर सकता है।",
  "सफलता का रास्ता वही है — एक सवाल, एक सुधार, एक दिन।",
  "रैंक गिरता नहीं, तैयारी रुकती है। आज फिर शुरू करो।",
  "जो छात्र कठिन सवाल से भागता है, वही उसे सबसे अधिक खो देता है।",
  "Speed comes from calm. Accuracy comes from clarity.",
  "Do not chase 100% today. Chase one fewer silly mistake.",
  "The cutoff is not a wall. It is a number your preparation can move.",
  "A topper is not born in the exam hall; the topper is built in revision.",
  "Exam pressure is a signal. Breathe, read, eliminate, decide.",
  "Consistency is the quiet weapon that defeats talent without discipline.",
  "आज का छोटा अभ्यास, कल का बड़ा विश्वास बनाता है।",
  "Your best attempt begins after your worst mock.",
  "Read slowly. Eliminate faster. Decide with certainty.",
  "Every wrong question is a map to your next 5 marks.",
];

function Countdown({ date }: { date: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  const diff = Math.max(0, new Date(date).getTime() - now);
  const days = Math.floor(diff / 86400000);
  const hrs = Math.floor(diff / 3600000) % 24;
  const mins = Math.floor(diff / 60000) % 60;
  const secs = Math.floor(diff / 1000) % 60;
  return <div className="grid grid-cols-4 gap-2 font-mono">{[days, hrs, mins, secs].map((value, i) => <div key={i} className="rounded-xl bg-slate-950 px-2 py-3 text-center text-lg font-black text-sky-300 shadow-[0_0_18px_rgba(56,189,248,.25)]">{String(value).padStart(2,"0")}</div>)}</div>;
}

export default function Dashboard() {
  const { data: me } = useMe();
  const catalog = useQuery({ queryKey: ["exams", "catalog", "command"], queryFn: () => apiGet<Catalog>("/exams/catalog") });
  const targets = useQuery({ queryKey: ["user", "target-exams"], queryFn: () => apiGet<{ target_exams: TargetExam[] }>("/user/target-exams") });
  const missions = useQuery({ queryKey: ["user", "daily-missions"], queryFn: () => apiGet<{ missions: Mission[] }>("/user/daily-missions") });
  const attempts = useQuery({ queryKey: ["tests", "my-attempts"], queryFn: () => apiGet<TestAttemptOut[]>("/tests/my-attempts") });
  const officialAlerts = useQuery({ queryKey: ["official-alerts", "ticker"], queryFn: () => apiGet<OfficialAlert[]>("/official-alerts") });
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [pinnedTargets, setPinnedTargets] = useState<TargetExam[]>(() => {
    try { return JSON.parse(window.localStorage.getItem("kapaglobal-target-exams") || "[]") as TargetExam[]; } catch { return []; }
  });
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [quoteDirection, setQuoteDirection] = useState(1);
  const { data: publicSettings } = usePublicSiteSettings();
  const carouselQuotes = useMemo(() => [...quotes, ...(publicSettings?.motivational_quotes ?? [])], [publicSettings?.motivational_quotes]);
  const activeQuote = carouselQuotes[quoteIndex % carouselQuotes.length] || quotes[0];
  useEffect(() => { const id = window.setInterval(() => { setQuoteDirection(1); setQuoteIndex((i) => (i + 1) % carouselQuotes.length); }, 6000); return () => window.clearInterval(id); }, [carouselQuotes.length]);
  useEffect(() => {
    if (targets.data?.target_exams?.length) setPinnedTargets(targets.data.target_exams);
  }, [targets.data?.target_exams]);
  useEffect(() => {
    if (!me || !targets.data || targets.data.target_exams.length || !pinnedTargets.length) return;
    void apiPut("/user/target-exams", { target_exams: pinnedTargets }).then(() => targets.refetch()).catch(() => undefined);
  }, [me, targets.data, pinnedTargets]);
  const currentTargets = pinnedTargets;
  const settings = catalog.data?.settings ?? [];
  const latest = attempts.data ?? [];
  const avgAccuracy = latest.length ? latest.reduce((sum, item) => sum + item.accuracy, 0) / latest.length : 62;
  const probability = Math.round(Math.min(96, Math.max(12, avgAccuracy * .72 + 18)));
  const trajectory = latest.slice(-12).reverse().map((item, i) => ({ label: `T${i+1}`, score: item.score, percentile: item.accuracy, cutoff: 55 }));
  const radar = [
    { axis: "Speed", you: 68, topper: 88 },
    { axis: "Accuracy", you: avgAccuracy, topper: 92 },
    { axis: "Question Selection", you: 72, topper: 90 },
    { axis: "Stamina", you: 65, topper: 86 },
    { axis: "Cutoff Margin", you: 58, topper: 94 },
  ];
  const heat = useMemo(() => Array.from({ length: 140 }, (_, i) => ({ day: i, count: (i * 7 + i * i) % 7 })), []);
  const toggleTarget = async (folder: { id: string; name: string }) => {
    const setting = settings.find((item) => item.exam_id === folder.id);
    const exists = currentTargets.some((item) => item.exam_id === folder.id);
    const next = exists ? currentTargets.filter((item) => item.exam_id !== folder.id) : [...currentTargets, { exam_id: folder.id, exam_name: folder.name, exam_date: setting?.exam_date || "", target_date: setting?.exam_date || "", category_target: "UR" }];
    setPinnedTargets(next);
    window.localStorage.setItem("kapaglobal-target-exams", JSON.stringify(next));
    try { await apiPut("/user/target-exams", { target_exams: next }); await targets.refetch(); } catch { /* localStorage remains the fallback */ }
  };
  const shareQuote = async () => {
    const text = activeQuote;
    if (navigator.share) await navigator.share({ title: "KapaGlobal Exam Quote", text });
    else await navigator.clipboard.writeText(text);
  };
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good Morning" : hour < 17 ? "Good Afternoon" : "Good Evening";
  return (
    <div className="space-y-6 p-4 sm:p-6">
      <motion.section initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-sky-900 p-6 text-white shadow-[0_24px_70px_-32px_rgba(79,70,229,.8)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><p className="text-xs font-black uppercase tracking-[0.22em] text-sky-300">Personal Exam Command Center</p><h1 className="mt-2 font-heading text-3xl font-black sm:text-5xl">{greeting}, {me?.name || "Aspirant"}.</h1><p className="mt-2 text-sm text-sky-100">One precise strike at a time. Today is yours to own.</p></div>
          <div className="flex items-center gap-3"><span className="rounded-full bg-orange-500/20 px-4 py-2 text-sm font-black text-orange-300"><Flame className="mr-1 inline size-4"/>{me?.streak_count || 0}-day streak</span><button onClick={() => void shareQuote()} className="rounded-full border border-white/20 px-3 py-2 text-xs font-bold"><Share2 className="mr-1 inline size-3"/>Share Quote</button></div>
        </div>
        <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-4">
          <motion.div key={quoteIndex} initial={{ opacity: 0, x: quoteDirection * 25 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="min-h-14 text-lg font-semibold italic">“{activeQuote}”</motion.div>
          <div className="mt-3 flex items-center justify-between gap-3"><button onClick={() => { setQuoteDirection(-1); setQuoteIndex((i) => (i - 1 + carouselQuotes.length) % carouselQuotes.length); }} className="rounded-full border border-white/20 px-3 py-1"><ChevronLeft className="size-4"/></button><div className="flex gap-1">{carouselQuotes.slice(0, 15).map((_, i) => <button key={i} onClick={() => setQuoteIndex(i)} className={`size-1.5 rounded-full ${i === quoteIndex % carouselQuotes.length ? "bg-sky-300" : "bg-white/30"}`}/>)}</div><button onClick={() => { setQuoteDirection(1); setQuoteIndex((i) => (i + 1) % carouselQuotes.length); }} className="rounded-full border border-white/20 px-3 py-1"><ChevronRight className="size-4"/></button></div>
        </div>
        <div className="mt-4 flex flex-wrap gap-3 text-xs"><span className="rounded-full bg-emerald-500/20 px-3 py-2 font-bold text-emerald-300"><span className="mr-2 inline-block size-2 animate-pulse rounded-full bg-emerald-400"/>1,284 aspirants practicing now</span><span className="rounded-full bg-rose-500/20 px-3 py-2 font-bold text-rose-200">Streak risk: complete 15 mins today to protect your rank</span></div>
      </motion.section>
      {officialAlerts.data?.length ? <div className="overflow-hidden rounded-xl bg-emerald-950 px-3 py-2 text-xs font-bold text-emerald-100"><div className="flex w-max animate-[ticker_35s_linear_infinite] gap-10">{officialAlerts.data.slice(0,8).map((alert)=><span key={alert.id}><span className="mr-2 text-emerald-400">● LIVE OFFICIAL {alert.conducting_body}</span>{alert.title}</span>)}</div></div> : null}

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between"><h2 className="font-heading text-xl">Pinned Target Exams</h2><button onClick={() => setSelectorOpen((open) => !open)} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-bold text-white">+ Pin Target Exams</button></div>
        {selectorOpen && <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{(catalog.data?.folders ?? []).map((folder) => {
          const selected = currentTargets.some((item) => item.exam_id === folder.id);
          return <button key={folder.id} onClick={() => void toggleTarget(folder)} className={`flex items-center gap-2 rounded-xl border p-3 text-left text-sm font-bold ${selected ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-200" : "hover:border-indigo-400"}`}>{folder.logo_url ? <img src={folder.logo_url} alt="" className="size-8 rounded-full object-cover"/> : <Target className="size-5 text-indigo-600"/>}<span className="flex-1">{folder.name}</span>{selected && <Check className="size-4 text-indigo-600"/>}</button>;
        })}</div>}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">{currentTargets.map((target) => {
          const setting = settings.find((item) => item.exam_id === target.exam_id);
          const folder = catalog.data?.folders.find((item) => item.id === target.exam_id);
          const date = target.target_date || target.exam_date || setting?.exam_date || "";
          const remaining = Math.max(0, 20 - latest.filter((item) => item.test_id.includes(target.exam_id)).length);
          return <motion.article key={target.exam_id} initial={{ opacity: 0, scale: .96 }} animate={{ opacity: 1, scale: 1 }} className="rounded-3xl border border-slate-200 bg-gradient-to-br from-white to-sky-50 p-5">
            <div className="flex items-center gap-3"><div className="flex size-12 items-center justify-center overflow-hidden rounded-full bg-indigo-100">{folder?.logo_url ? <img src={folder.logo_url} alt="" className="size-full object-cover"/> : <Target className="size-6 text-indigo-700"/>}</div><h3 className="flex-1 font-heading text-xl">{target.exam_name}</h3><span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-black text-indigo-700">{probability}% selection probability</span></div>
            <label className="mt-3 block text-xs font-semibold text-slate-600">Official / personal target date<input type="date" value={date} onChange={(e) => { const next = currentTargets.map((item) => item.exam_id === target.exam_id ? { ...item, target_date: e.target.value } : item); setPinnedTargets(next); window.localStorage.setItem("kapaglobal-target-exams", JSON.stringify(next)); void apiPut("/user/target-exams",{target_exams:next}).catch(()=>undefined); }} className="mt-1 h-9 w-full rounded-lg border px-3"/></label>
            {date ? <Countdown date={date}/> : <p className="mt-3 rounded-xl bg-slate-100 p-3 text-sm text-slate-500">Official date pending</p>}
            <div className="mt-4"><div className="mb-1 flex justify-between text-xs"><span>Attempted vs remaining tests</span><b>{remaining} remaining</b></div><div className="h-3 rounded-full bg-slate-200"><div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-sky-400" style={{ width: `${Math.min(100, (20 - remaining)*5)}%` }}/></div></div>
            <p className="mt-3 text-sm font-semibold text-rose-700">{Math.max(0, Math.round(55 - avgAccuracy * .55))} marks needed to cross safe-zone cutoff.</p>
            <button className="mt-4 w-full rounded-full bg-indigo-600 px-4 py-2 text-sm font-bold text-white">Start Next Remaining Test →</button>
          </motion.article>;
        })}</div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <h2 className="font-heading text-xl">Today's 3-Step Strike Plan</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-3">{(missions.data?.missions ?? []).map((mission, i) => <motion.article key={mission.id} initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i*.12 }} className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4"><span className="text-xs font-black text-indigo-600">STEP {i+1}</span><h3 className="mt-2 font-heading text-lg">{mission.title}</h3><p className="mt-1 text-sm text-slate-600">{mission.detail}</p><a href={mission.href} className="mt-4 block rounded-full bg-indigo-600 px-3 py-2 text-center text-xs font-bold text-white">{mission.action}</a></motion.article>)}</div>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-3xl border border-slate-200 bg-white p-5"><h2 className="font-heading text-xl">Daily Consistency Heatmap</h2><div className="mt-4 grid grid-cols-[repeat(20,minmax(8px,1fr))] gap-1">{heat.map((item) => <span key={item.day} title={`${item.count} questions`} className={`aspect-square rounded-sm ${item.count > 5 ? "bg-emerald-500" : item.count > 3 ? "bg-emerald-300" : item.count > 1 ? "bg-sky-200" : "bg-slate-100"}`}/>)}</div><p className="mt-3 text-xs text-slate-500">Total questions solved: {latest.reduce((sum,item)=>sum+item.correct+item.wrong,0)} · Longest streak: {me?.streak_count || 0} days</p></div>
        <div className="rounded-3xl border border-slate-200 bg-white p-5"><h2 className="font-heading text-xl">5-Axis Readiness Radar</h2><div className="h-72"><ResponsiveContainer width="100%" height="100%"><RadarChart data={radar}><PolarGrid/><PolarAngleAxis dataKey="axis"/><Radar dataKey="you" stroke="#4F46E5" fill="#6366F1" fillOpacity={.35}/><Radar dataKey="topper" stroke="#F59E0B" fill="#F59E0B" fillOpacity={.12}/><Tooltip/></RadarChart></ResponsiveContainer></div></div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5"><h2 className="font-heading text-xl">Score & Percentile Trajectory</h2><div className="h-72"><ResponsiveContainer width="100%" height="100%"><LineChart data={trajectory}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="label"/><YAxis/><Tooltip/><Line type="monotone" dataKey="score" stroke="#4F46E5" strokeWidth={3}/><Line type="monotone" dataKey="percentile" stroke="#059669" strokeWidth={2}/><Line type="monotone" dataKey="cutoff" stroke="#EF4444" strokeDasharray="5 5"/></LineChart></ResponsiveContainer></div></section>
      <section className="rounded-3xl border border-rose-200 bg-rose-50 p-5"><h2 className="flex items-center gap-2 font-heading text-xl"><Zap className="size-5 text-rose-600"/>Marks Left on the Table</h2><div className="mt-3 grid gap-3 sm:grid-cols-3"><div className="rounded-2xl bg-white p-4"><b>Negative guessing</b><p className="mt-1 text-2xl font-black text-rose-700">{latest.reduce((sum,item)=>sum+item.wrong,0)*.66} marks</p></div><div className="rounded-2xl bg-white p-4"><b>Time-trap leak</b><p className="mt-1 text-2xl font-black text-amber-700">{Math.round(latest.reduce((sum,item)=>sum+item.time_taken_seconds,0)/60*.12)} mins</p></div><div className="rounded-2xl bg-white p-4"><b>What-If Clean Attempt</b><p className="mt-1 text-2xl font-black text-emerald-700">Rank #{Math.max(1, 118 - latest.length*2)}</p></div></div></section>
    </div>
  );
}
