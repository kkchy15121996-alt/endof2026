import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, ArrowRight, Check, ChevronDown, Coins, Flame, FolderOpen, Play, Share2, Target, Trophy } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { apiGet, apiPut } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import { usePublicSiteSettings } from "@/hooks/useSite";
import type { TestAttemptAnalytics, TestAttemptOut, TestResult } from "@/lib/types";
import PostTestAnalytics from "@/components/PostTestAnalytics";
import MyEnrolledBatches from "@/components/MyEnrolledBatches";
import StudentReferralSquad from "@/components/StudentReferralSquad";
import HelpSupportLink from "@/components/HelpSupportLink";

interface TargetExam {
  exam_id: string;
  exam_name: string;
  exam_date: string;
  target_date?: string;
  form_last_date?: string;
  category_target: string;
}
interface ExamSetting {
  exam_id: string;
  exam_name: string;
  exam_date: string;
  form_last_date?: string;
  application_deadline?: string;
  last_date?: string;
  default_cohort_size: number;
}
interface Catalog { folders: { id: string; name: string; logo_url: string }[]; settings: ExamSetting[] }
interface Mission { id: string; title: string; detail: string; action: string; href: string }
interface SavedReel { id: string; title: string; thumbnail_url?: string; category?: string }
interface OfficialAlert { id: string; title: string; conducting_body?: string; matched_exam_id?: string; apply_last_date?: string; last_date?: string; exam_date?: string }
type FolderKey = "countdowns" | "performance" | "analytics" | "library";
type LibraryTab = "saved" | "mistakes" | "recent";

const quotes = [
  "One precise strike at a time. Today is yours to own.",
  "Every wrong question is a map to your next five marks.",
  "Speed comes from calm. Accuracy comes from clarity.",
  "आज का छोटा अभ्यास, कल का बड़ा विश्वास बनाता है।",
];

function Countdown({ label, date }: { label: string; date: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const timestamp = date ? new Date(date).getTime() : Number.NaN;
  const valid = Number.isFinite(timestamp);
  const diff = valid ? Math.max(0, timestamp - now) : 0;
  const values = [
    Math.floor(diff / 86400000),
    Math.floor(diff / 3600000) % 24,
    Math.floor(diff / 60000) % 60,
    Math.floor(diff / 1000) % 60,
  ];
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3 text-white shadow-[0_12px_35px_-22px_rgba(2,132,199,.8)]">
      <p className="text-[9px] font-black uppercase tracking-[0.18em] text-sky-300">{label}</p>
      {valid ? (
        <div className="mt-2 flex items-center justify-between gap-1 font-mono">
          {values.map((value, index) => (
            <div key={index} className="flex items-center gap-1">
              {index > 0 && <span className="animate-pulse text-sky-400">:</span>}
              <span className="text-base font-black tabular-nums text-sky-100">{String(value).padStart(2, "0")}</span>
            </div>
          ))}
        </div>
      ) : <p className="mt-2 font-mono text-base font-black tracking-widest text-slate-400">-- : -- : -- : --</p>}
      <p className="mt-1 text-[10px] text-slate-400">{valid ? new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "Date not announced"}</p>
    </div>
  );
}

function FolderFrame({
  id, title, summary, icon: Icon, open, onToggle, children,
}: {
  id: FolderKey;
  title: string;
  summary: string;
  icon: LucideIcon;
  open: boolean;
  onToggle: (id: FolderKey) => void;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_18px_45px_-38px_rgba(15,23,42,.45)]" data-testid={`workspace-folder-${id}`}>
      <button type="button" onClick={() => onToggle(id)} aria-expanded={open} className="flex w-full items-center gap-3 p-4 text-left sm:p-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-700"><Icon className="size-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-heading text-sm font-bold text-slate-900 sm:text-base">{title}</span>
          <span className="mt-0.5 block truncate text-xs text-slate-500">{summary}</span>
        </span>
        <ChevronDown className={`size-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="border-t border-slate-100 p-4 sm:p-5">{children}</div>}
    </section>
  );
}

export default function Dashboard() {
  const { data: me } = useMe();
  const wallet=useQuery({queryKey:["coins","wallet","dashboard"],queryFn:()=>apiGet<{wallet:{balance:number};analytics:{rupees_saved:number}}>("/wallet"),enabled:!!me,staleTime:30_000});
  const [searchParams] = useSearchParams();
  const catalog = useQuery({ queryKey: ["exams", "catalog", "command"], queryFn: () => apiGet<Catalog>("/exams/catalog") });
  const targets = useQuery({ queryKey: ["user", "target-exams"], queryFn: () => apiGet<{ target_exams: TargetExam[] }>("/user/target-exams") });
  const targetData = targets.data;
  const refetchTargets = targets.refetch;
  const missions = useQuery({ queryKey: ["user", "daily-missions"], queryFn: () => apiGet<{ missions: Mission[]; wrong_question_ids: string[] }>("/user/daily-missions") });
  const attempts = useQuery({ queryKey: ["tests", "my-attempts"], queryFn: () => apiGet<TestAttemptOut[]>("/tests/my-attempts") });
  const officialAlerts = useQuery({ queryKey: ["official-alerts", "countdowns"], queryFn: () => apiGet<OfficialAlert[]>("/official-alerts") });
  const { data: publicSettings } = usePublicSiteSettings();
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>("saved");
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [openSection, setOpenSection] = useState<FolderKey | null>(() => searchParams.get("section") === "analytics" ? "analytics" : "countdowns");
  const [pinnedTargets, setPinnedTargets] = useState<TargetExam[]>(() => {
    try { return JSON.parse(window.localStorage.getItem("kapaglobal-target-exams") || "[]") as TargetExam[]; } catch { return []; }
  });
  const carouselQuotes = useMemo(() => [...quotes, ...(publicSettings?.motivational_quotes ?? [])], [publicSettings?.motivational_quotes]);
  const activeQuote = carouselQuotes[quoteIndex % carouselQuotes.length] || quotes[0];
  const orderedAttempts = useMemo(
    () => (attempts.data ?? []).slice().sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at)),
    [attempts.data],
  );
  const latestAttempt = orderedAttempts[0];
  const latestResult = useQuery({
    queryKey: ["tests", latestAttempt?.test_id, "attempt", latestAttempt?.id],
    queryFn: () => apiGet<TestResult>(`/tests/${latestAttempt!.test_id}/attempts/${latestAttempt!.id}`),
    enabled: Boolean(latestAttempt),
    retry: false,
  });
  const latestAnalytics = useQuery({
    queryKey: ["tests", "attempt", latestAttempt?.id, "analytics"],
    queryFn: () => apiGet<TestAttemptAnalytics>(`/tests/attempts/${latestAttempt!.id}/analytics`),
    enabled: Boolean(latestAttempt),
    retry: false,
  });
  const selectedAttempt = searchParams.get("attempt");
  const selectedTest = searchParams.get("test");
  const selectedResult = useQuery({
    queryKey: ["tests", selectedTest, "attempt", selectedAttempt],
    queryFn: () => apiGet<TestResult>(`/tests/${selectedTest}/attempts/${selectedAttempt}`),
    enabled: Boolean(selectedAttempt && selectedTest),
    retry: false,
  });
  const selectedAnalytics = useQuery({
    queryKey: ["tests", "attempt", selectedAttempt, "analytics"],
    queryFn: () => apiGet<TestAttemptAnalytics>(`/tests/attempts/${selectedAttempt}/analytics`),
    enabled: Boolean(selectedAttempt),
    retry: false,
  });
  const fallbackResult = useMemo(() => {
    if (searchParams.get("fallback") !== "1") return null;
    try { return JSON.parse(sessionStorage.getItem("kapaglobal-fallback-result") || "null") as TestResult | null; } catch { return null; }
  }, [searchParams]);
  const userId = me?.id;
  const savedReelIds = useMemo(() => {
    if (!userId) return [];
    try {
      const saved = JSON.parse(window.localStorage.getItem(`kapaglobal-saved-reels:${userId}`) || "[]") as unknown;
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
    } catch (error) {
      console.warn("Could not read saved reels", error);
      return [];
    }
  }, [userId]);
  const savedReels = useQuery({
    queryKey: ["reels", "saved", me?.id, savedReelIds],
    queryFn: async () => {
      const reels = await apiGet<SavedReel[]>("/reels");
      const byId = new Map(reels.map((reel) => [reel.id, reel]));
      return savedReelIds.map((id) => byId.get(id)).filter((reel): reel is SavedReel => Boolean(reel));
    },
    enabled: openSection === "library" && libraryTab === "saved" && savedReelIds.length > 0,
  });
  const settings = catalog.data?.settings ?? [];
  const currentTargets = pinnedTargets;
  const selectedTarget = currentTargets[0];
  const selectedSetting = settings.find((item) => item.exam_id === selectedTarget?.exam_id);
  const targetName = selectedTarget?.exam_name.toLowerCase() || "";
  const targetAgency = targetName.includes("ssc") ? "ssc"
    : targetName.includes("upsc") || targetName.includes("civil services") ? "upsc"
      : targetName.includes("rail") || targetName.includes("rrb") ? "rrb"
        : targetName.includes("bank") || targetName.includes("ibps") ? "ibps"
          : targetName.includes("nta") || targetName.includes("jee") || targetName.includes("neet") || targetName.includes("cuet") ? "nta" : "";
  const matchesTarget = (alert: OfficialAlert) => alert.matched_exam_id === selectedTarget?.exam_id
    || Boolean(targetAgency && alert.conducting_body?.toLowerCase().includes(targetAgency));
  const applicationAlert = officialAlerts.data?.find((alert) => matchesTarget(alert) && (alert.apply_last_date || alert.last_date));
  const examAlert = officialAlerts.data?.find((alert) => matchesTarget(alert) && alert.exam_date);
  const targetFolders = catalog.data?.folders ?? [];
  const latest = orderedAttempts;
  const latestDetail = latestResult.data;
  const avgAccuracy = latest.length ? latest.reduce((sum, item) => sum + item.accuracy, 0) / latest.length : 0;
  const totalSolved = latest.reduce((sum, item) => sum + item.correct + item.wrong, 0);
  const trajectory = latest.slice(0, 12).reverse().map((item, i) => ({ label: `T${i + 1}`, score: item.score, percentile: item.accuracy, cutoff: 55 }));
  const radarValues = [
    { axis: "Speed", fallback: 68, topper: 88 },
    { axis: "Accuracy", fallback: avgAccuracy, topper: 92 },
    { axis: "Question Selection", fallback: 72, topper: 90 },
    { axis: "Stamina", fallback: 65, topper: 86 },
    { axis: "Cutoff Margin", fallback: 58, topper: 94 },
  ];
  const radar = radarValues.map((item) => ({
    axis: item.axis,
    you: latestAnalytics.data?.readiness_radar.find((point) => point.axis === item.axis)?.value ?? item.fallback,
    topper: item.topper,
  }));
  const activityByDate = useMemo(() => {
    const counts = new Map<string, number>();
    for (const attempt of orderedAttempts) {
      const date = new Date(attempt.submitted_at);
      if (Number.isNaN(date.getTime())) continue;
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from({ length: 140 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (139 - index));
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      return { day: index, date: key, count: counts.get(key) ?? 0 };
    });
  }, [orderedAttempts]);
  const completedTests = latest.length;
  const progress = Math.min(100, completedTests / 20 * 100);
  const weakTopics = latestAnalytics.data?.weak_chapters ?? [];
  const wrongQuestions = (latestDetail?.review ?? []).filter((item) => !item.correct && item.selected);

  useEffect(() => {
    const section = searchParams.get("section");
    setOpenSection(section === "analytics" ? "analytics" : "countdowns");
  }, [searchParams]);
  useEffect(() => {
    const id = window.setInterval(() => setQuoteIndex((index) => (index + 1) % carouselQuotes.length), 6000);
    return () => window.clearInterval(id);
  }, [carouselQuotes.length]);
  useEffect(() => {
    if (targetData?.target_exams?.length) setPinnedTargets(targetData.target_exams);
  }, [targetData]);
  useEffect(() => {
    if (!me || !targetData || targetData.target_exams.length || !pinnedTargets.length) return;
    void apiPut("/user/target-exams", { target_exams: pinnedTargets }).then(() => refetchTargets()).catch(() => undefined);
  }, [me, targetData, refetchTargets, pinnedTargets]);

  const toggleTarget = async (folder: { id: string; name: string }) => {
    const setting = settings.find((item) => item.exam_id === folder.id);
    const exists = currentTargets.some((item) => item.exam_id === folder.id);
    const next = exists
      ? currentTargets.filter((item) => item.exam_id !== folder.id)
      : [...currentTargets, { exam_id: folder.id, exam_name: folder.name, exam_date: setting?.exam_date || "", target_date: setting?.exam_date || "", category_target: "UR" }];
    setPinnedTargets(next);
    window.localStorage.setItem("kapaglobal-target-exams", JSON.stringify(next));
    try { await apiPut("/user/target-exams", { target_exams: next }); await refetchTargets(); } catch { /* retain the local target selection */ }
  };
  const shareQuote = async () => {
    if (navigator.share) await navigator.share({ title: "KapaGlobal Exam Quote", text: activeQuote });
    else await navigator.clipboard.writeText(activeQuote);
  };
  const toggleSection = (section: FolderKey) => setOpenSection((current) => current === section ? null : section);
  const formLastDate = applicationAlert?.apply_last_date || applicationAlert?.last_date || selectedTarget?.form_last_date || selectedSetting?.form_last_date || selectedSetting?.application_deadline || selectedSetting?.last_date || "";
  const examDate = examAlert?.exam_date || selectedSetting?.exam_date || selectedTarget?.exam_date || "";

  return (
    <div className="mx-auto max-w-6xl space-y-3 p-3 sm:space-y-4 sm:p-6">
      <header className="flex flex-wrap items-center gap-3 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm sm:px-5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 font-heading text-lg font-black text-white">{me?.name?.slice(0, 1).toUpperCase() || "A"}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-heading text-base font-bold text-slate-900">{me?.name || "Aspirant"}</p>
          <span className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-700"><Target className="size-3" />{selectedTarget?.exam_name || "Choose target exam"}</span>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/wallet" data-testid="dashboard-kapacoins" className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] font-black text-amber-900 hover:bg-amber-100"><Coins className="size-3.5" />{wallet.data?.wallet.balance ?? 0} Coins<span className="hidden md:inline"> · ₹{(wallet.data?.analytics.rupees_saved ?? 0).toFixed(0)} saved</span></Link>
          <span className="rounded-xl bg-amber-50 px-2.5 py-2 text-[10px] font-black text-amber-800"><Trophy className="mr-1 inline size-3.5" />{latestDetail?.rank ? `AIR #${latestDetail.rank}` : "AIR —"}</span>
          <span className="rounded-xl bg-orange-50 px-2.5 py-2 text-[10px] font-black text-orange-700"><Flame className="mr-1 inline size-3.5" />{me?.streak_count || 0}</span>
          <HelpSupportLink className="border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100" />
        </div>
        <div className="w-full overflow-hidden rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 sm:w-[min(100%,360px)]">
          <motion.div key={quoteIndex} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} className="truncate">{activeQuote}</motion.div>
        </div>
        <button type="button" onClick={() => void shareQuote()} aria-label="Share today's quote" className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><Share2 className="size-4" /></button>
      </header>

      <StudentReferralSquad />

      <MyEnrolledBatches />

      <FolderFrame id="countdowns" title="Live Exam Countdowns & Readiness" summary={`${completedTests} tests completed · ${currentTargets.length} target exams`} icon={Target} open={openSection === "countdowns"} onToggle={toggleSection}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-600">{selectedTarget ? `Tracking ${selectedTarget.exam_name}` : "Pin an exam to track its application and exam dates."}</p>
          <button type="button" onClick={() => setSelectorOpen((open) => !open)} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">{selectorOpen ? "Done" : "Choose target"}</button>
        </div>
        {selectorOpen && <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{targetFolders.map((folder) => {
          const selected = currentTargets.some((item) => item.exam_id === folder.id);
          return <button key={folder.id} onClick={() => void toggleTarget(folder)} className={`flex items-center gap-2 rounded-xl border p-2.5 text-left text-xs font-bold ${selected ? "border-indigo-500 bg-indigo-50 ring-1 ring-indigo-200" : "border-slate-200 hover:border-indigo-300"}`}>
            {folder.logo_url ? <img src={folder.logo_url} alt="" className="size-7 rounded-full object-cover" /> : <Target className="size-4 text-indigo-600" />}
            <span className="flex-1">{folder.name}</span>{selected && <Check className="size-4 text-indigo-600" />}
          </button>;
        })}</div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Countdown label="Form Last Date" date={formLastDate} />
          <Countdown label="Exam Date" date={examDate} />
        </div>
        {selectedTarget && officialAlerts.isError && <p className="mt-2 text-[11px] text-amber-700">Official date feed is unavailable; displayed dates may be incomplete.</p>}
        <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50 p-4">
          <div className="flex items-center justify-between text-xs"><span className="font-bold text-slate-700">Tests completed</span><b className="text-indigo-700">{completedTests} / 20</b></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-sky-400 transition-[width]" style={{ width: `${progress}%` }} /></div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">{totalSolved.toLocaleString("en-IN")} questions · {Math.round(avgAccuracy)}% average accuracy</span>
            <Link to={`/test-series${selectedTarget ? `?exam=${encodeURIComponent(selectedTarget.exam_name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""))}` : ""}`} className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700">Start Next Test <ArrowRight className="size-3.5" /></Link>
          </div>
        </div>
        {missions.data?.missions.length ? <div className="mt-4 grid gap-2 md:grid-cols-3">{missions.data.missions.map((mission) => <article key={mission.id} className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3"><p className="text-xs font-bold text-slate-800">{mission.title}</p><p className="mt-1 text-[11px] text-slate-500">{mission.detail}</p><Link to={mission.href} className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700">{mission.action} <ArrowRight className="size-3" /></Link></article>)}</div> : null}
      </FolderFrame>

      <FolderFrame id="performance" title="Topic & Subject-Wise Performance Frame" summary={`${latestDetail?.subject_analysis.length ?? 0} subjects · ${weakTopics.length} weak topics identified`} icon={Activity} open={openSection === "performance"} onToggle={toggleSection}>
        {latestAnalytics.isError ? <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">Topic analytics could not be loaded. Please reopen your latest test for updated analysis.</p> : null}
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 text-xs font-black uppercase tracking-wide text-slate-500">Subject accuracy · latest test</h3>
            <div className="space-y-2">{(latestDetail?.subject_analysis ?? []).map((subject) => <div key={subject.subject} className="rounded-xl border border-slate-100 p-3">
              <div className="flex items-center justify-between gap-2 text-xs"><b className="truncate">{subject.subject}</b><span className="text-slate-500">{subject.correct}/{subject.attempted} correct · {Math.round(subject.accuracy)}%</span></div>
              <div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, Math.max(0, subject.accuracy))}%` }} /></div>
            </div>)}
            {!latestDetail?.subject_analysis.length && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Complete a test to see subject accuracy.</p>}</div>
          </div>
          <div>
            <h3 className="mb-2 text-xs font-black uppercase tracking-wide text-slate-500">Weak chapters · latest test</h3>
            <div className="space-y-2">{weakTopics.slice(0, 5).map((topic) => <div key={topic.name} className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-100 bg-rose-50/40 p-3">
              <div className="min-w-0 flex-1"><b className="block truncate text-xs text-slate-800">{topic.name}</b><span className="text-[11px] text-slate-500">{topic.correct_pct}% accuracy · {topic.attempted} attempted</span></div>
              <Link to={`/pyq-practice?topic=${encodeURIComponent(topic.name)}`} className="rounded-full bg-white px-3 py-1.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-100 hover:bg-indigo-50">Practice Weak Topic <ArrowRight className="ml-1 inline size-3" /></Link>
            </div>)}
            {!weakTopics.length && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Your topic breakdown will appear after a test with question analytics.</p>}</div>
          </div>
        </div>
      </FolderFrame>

      <FolderFrame id="analytics" title="Visual Analytics & Rank Graphs" summary={`${latest.length} scorecards · ${latestDetail?.rank ? `latest AIR #${latestDetail.rank}` : "rank appears after a test"}`} icon={Activity} open={openSection === "analytics"} onToggle={toggleSection}>
        {fallbackResult?.analytics && <div className="mb-5"><PostTestAnalytics result={fallbackResult} /></div>}
        {selectedAttempt && (selectedResult.isError || selectedAnalytics.isError) && <p className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">Attempt analytics are unavailable. Reopen this test from Recent Tests to try again.</p>}
        {selectedAttempt && selectedResult.data && selectedAnalytics.isLoading && <p className="mb-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Loading detailed post-test analytics…</p>}
        {selectedAttempt && selectedResult.data && selectedAnalytics.data && <div className="mb-5"><PostTestAnalytics result={{ ...selectedResult.data, analytics: selectedAnalytics.data }} /></div>}
        <div className="grid gap-4 lg:grid-cols-2">
          <article className="rounded-2xl border border-slate-100 bg-white p-4">
            <h3 className="font-heading text-sm font-bold">20-Week Study Consistency</h3>
            <div className="mt-3 grid grid-cols-[repeat(20,minmax(8px,1fr))] gap-1">{activityByDate.map((item) => <span key={item.day} title={`${item.date}: ${item.count} completed test${item.count === 1 ? "" : "s"}`} className={`aspect-square rounded-sm ${item.count > 2 ? "bg-emerald-600" : item.count > 0 ? "bg-emerald-300" : "bg-slate-100"}`} />)}</div>
            <p className="mt-2 text-[10px] text-slate-500">Activity shown from completed test attempts · {totalSolved.toLocaleString("en-IN")} questions solved</p>
          </article>
          <article className="rounded-2xl border border-slate-100 bg-white p-4">
            <h3 className="font-heading text-sm font-bold">5-Axis Skill Radar · You vs Topper</h3>
            <div className="h-64"><ResponsiveContainer width="100%" height="100%"><RadarChart data={radar}><PolarGrid /><PolarAngleAxis dataKey="axis" tick={{ fontSize: 10 }} /><Radar dataKey="you" name="You" stroke="#4F46E5" fill="#6366F1" fillOpacity={0.35} /><Radar dataKey="topper" name="Topper" stroke="#F59E0B" fill="#F59E0B" fillOpacity={0.12} /><Tooltip /></RadarChart></ResponsiveContainer></div>
          </article>
        </div>
        <article className="mt-4 rounded-2xl border border-slate-100 bg-white p-4">
          <h3 className="font-heading text-sm font-bold">Dot-to-Dot Score Trajectory</h3>
          <div className="h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={trajectory}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="label" /><YAxis /><Tooltip /><Line type="monotone" dataKey="score" name="Score" stroke="#4F46E5" strokeWidth={3} dot={{ r: 4 }} /><Line type="monotone" dataKey="percentile" name="Accuracy" stroke="#059669" strokeWidth={2} dot={{ r: 3 }} /><Line type="monotone" dataKey="cutoff" name="Cutoff guide" stroke="#EF4444" strokeDasharray="5 5" /></LineChart></ResponsiveContainer></div>
          {trajectory.length < 2 && <p className="text-center text-xs text-slate-500">Complete more tests to build a score trajectory.</p>}
        </article>
        <article className="mt-4 rounded-2xl border border-slate-100 bg-white p-4">
          <h3 className="font-heading text-sm font-bold">Effort Curve</h3>
          <div className="h-56"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trajectory}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="label" /><YAxis /><Tooltip /><Area type="monotone" dataKey="score" name="Score" stroke="#4F46E5" fill="#818CF8" fillOpacity={0.3} /></AreaChart></ResponsiveContainer></div>
        </article>
      </FolderFrame>

      <FolderFrame id="library" title="Saved Reels, Wrong Questions & Recent Tests" summary={`${savedReelIds.length} saved reels · ${wrongQuestions.length} recent mistakes · ${latest.length} tests`} icon={FolderOpen} open={openSection === "library"} onToggle={toggleSection}>
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Revision library">
          {([
            ["saved", "Saved Reels"],
            ["mistakes", "Mistake Revision Deck"],
            ["recent", "Recent Tests"],
          ] as [LibraryTab, string][]).map(([tab, label]) => <button key={tab} type="button" role="tab" aria-selected={libraryTab === tab} onClick={() => setLibraryTab(tab)} className={`rounded-full px-3 py-2 text-xs font-bold ${libraryTab === tab ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{label}</button>)}
        </div>
        {libraryTab === "saved" && <div className="grid gap-2 sm:grid-cols-2">{savedReels.isLoading ? <p className="text-sm text-slate-500">Loading saved reels…</p> : savedReels.isError ? <p className="text-sm text-rose-700">Saved reels could not be loaded.</p> : (savedReels.data ?? []).map((reel) => <Link key={reel.id} to={`/reels#${encodeURIComponent(reel.id)}`} className="flex items-center gap-3 rounded-2xl border border-slate-100 p-2.5 hover:border-indigo-200 hover:bg-indigo-50/40">
          {reel.thumbnail_url ? <img src={reel.thumbnail_url} alt="" className="size-12 rounded-xl object-cover" /> : <span className="flex size-12 items-center justify-center rounded-xl bg-fuchsia-50 text-fuchsia-600"><Play className="size-5" /></span>}
          <span className="min-w-0 flex-1"><b className="block truncate text-xs">{reel.title}</b><span className="text-[10px] text-slate-500">{reel.category || "Reel"}</span></span><ArrowRight className="size-4 text-slate-400" />
        </Link>)}{!savedReels.isLoading && !savedReels.isError && !(savedReels.data?.length) && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Save a reel to add it to your revision library.</p>}</div>}
        {libraryTab === "mistakes" && <div className="space-y-2">{latestResult.isLoading ? <p className="text-sm text-slate-500">Loading your latest test review…</p> : latestResult.isError ? <p className="text-sm text-rose-700">Your latest test review could not be loaded.</p> : wrongQuestions.map((item, index) => <article key={item.question.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-100 bg-rose-50/40 p-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-rose-100 text-xs font-black text-rose-700">{index + 1}</span>
          <div className="min-w-0 flex-1"><b className="line-clamp-2 text-xs">{item.question.question_text}</b><span className="text-[10px] text-slate-500">{item.question.chapter || item.question.topic || item.question.subject}</span></div>
          <Link to={`/analytics?attempt=${encodeURIComponent(latestAttempt?.id || "")}&test=${encodeURIComponent(latestAttempt?.test_id || "")}`} className="text-[10px] font-bold text-indigo-700">Review answer <ArrowRight className="ml-1 inline size-3" /></Link>
        </article>)}{!latestResult.isLoading && !latestResult.isError && !wrongQuestions.length && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">{latestAttempt ? "No incorrect answered questions in your latest test." : "Complete a test to build your mistake revision deck."}</p>}</div>}
        {libraryTab === "recent" && <div className="grid gap-2 sm:grid-cols-2">{latest.slice(0, 6).map((attempt) => <Link key={attempt.id} to={`/analytics?attempt=${encodeURIComponent(attempt.id)}&test=${encodeURIComponent(attempt.test_id)}`} className="rounded-2xl border border-slate-100 p-3 transition hover:border-indigo-200 hover:bg-indigo-50/30">
          <div className="flex items-start justify-between gap-2"><b className="line-clamp-2 text-xs">{attempt.test_title}</b><span className="shrink-0 rounded-full bg-indigo-50 px-2 py-1 text-[10px] font-black text-indigo-700">{attempt.score}/{attempt.max_score}</span></div>
          <p className="mt-2 text-[10px] text-slate-500">{Math.round(attempt.accuracy)}% accuracy · {new Date(attempt.submitted_at).toLocaleDateString("en-IN")}</p>
        </Link>)}{!latest.length && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Your completed test scorecards will appear here.</p>}</div>}
      </FolderFrame>
    </div>
  );
}
