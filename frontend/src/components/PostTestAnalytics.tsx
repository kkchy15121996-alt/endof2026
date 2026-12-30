import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { AlertTriangle, BrainCircuit, Bookmark, ChevronRight, Share2, Timer, Trophy } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { ChapterAnalytics, TestResult } from "@/lib/types";
import { apiPost } from "@/lib/api";

const categories = ["UR", "OBC", "EWS", "SC", "ST"] as const;
type Category = typeof categories[number];

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
}

export default function PostTestAnalytics({ result }: { result: TestResult }) {
  const analytics = result.analytics;
  const [category, setCategory] = useState<Category>("UR");
  const [chapterTab, setChapterTab] = useState<"weak" | "strong" | "uncategorized">("weak");
  const [subject, setSubject] = useState("Overall");
  const [solutionIndex, setSolutionIndex] = useState<number | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [solutionFilter, setSolutionFilter] = useState("All");
  const [solutionLanguage, setSolutionLanguage] = useState<"en" | "hi">("en");
  const [bookmarked, setBookmarked] = useState<string[]>([]);
  const distribution = useMemo(() => analytics?.distribution ?? [], [analytics?.distribution]);
  if (!analytics) return null;
  const overall = analytics.overall;
  const cutoff = analytics.cutoffs[category];
  const gap = overall.score - cutoff;
  const chapterGroups: Record<typeof chapterTab, ChapterAnalytics[]> = {
    weak: analytics.weak_chapters,
    strong: analytics.strong_chapters,
    uncategorized: analytics.uncategorized_chapters,
  };
  const chapters = chapterGroups[chapterTab];
  const compare = subject === "Overall"
    ? analytics.compare.overall
    : analytics.compare.sections[subject] ?? analytics.compare.overall;
  const sectionNames = ["Overall", ...analytics.sectional_summary.map((item) => item.name)];
  const solution = solutionIndex === null ? null : result.review[solutionIndex];
  const questionAnalysis = analytics.question_analysis ?? [];
  const analysisById = new Map(questionAnalysis.map((item) => [item.question_id, item]));
  const visibleSolutions = result.review.map((item, index) => ({ item, index, metrics: analysisById.get(item.question.id) })).filter(({ item, metrics }) =>
    solutionFilter === "All" || (solutionFilter === "Wrong Only" && Boolean(item.selected) && !item.correct) ||
    (solutionFilter === "Skipped" && !item.selected) || (solutionFilter === "Bookmarked" && bookmarked.includes(item.question.id)) ||
    (solutionFilter === "Time Traps" && ["Time Trap", "Overtime", "Silly Mistake"].includes(metrics?.pace_tag ?? "")));
  const bubbleToSolution = (questionId: string) => {
    const index = result.review.findIndex((item) => item.question.id === questionId);
    if (index >= 0) setSolutionIndex(index);
  };
  const share = async () => {
    const text = `I scored ${overall.score}/${overall.max_score} on ${result.test_title} — Rank #${overall.rank}, ${overall.percentile}% percentile.`;
    if (navigator.share) await navigator.share({ title: "KapaGlobal Scorecard", text });
    else await navigator.clipboard.writeText(text);
  };
  const saveMistakes = async () => {
    const wrongIds = result.review.filter((item) => item.selected && !item.correct).map((item) => item.question.id);
    await apiPost("/revision/mistakes", { question_ids: wrongIds });
  };
  const reattemptWrong = () => {
    const wrongIds = result.review.filter((item) => item.selected && !item.correct).map((item) => item.question.id);
    sessionStorage.setItem("kapaglobal_wrong_reattempt", JSON.stringify(wrongIds));
    window.location.href = `/test-series/${result.test_id}?wrongOnly=1`;
  };
  return (
    <div className="space-y-6" data-testid="post-test-analytics">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => window.location.reload()} className="rounded-full">Reattempt Full Test</Button>
        <Button variant="outline" onClick={reattemptWrong} className="rounded-full">Reattempt Wrong Questions Only</Button>
        <Button variant="outline" onClick={() => document.getElementById("result-solutions")?.scrollIntoView({ behavior: "smooth" })} className="rounded-full">View Solutions</Button>
        <Button variant="outline" onClick={() => void share()} className="rounded-full"><Share2 className="size-4" /> Share Scorecard</Button>
      </div>

      <section className="rounded-3xl border border-sky-100 bg-gradient-to-br from-sky-50 to-white p-5 shadow-sm">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            ["Rank", `#${overall.rank}`], ["Score", `${overall.score}/${overall.max_score}`], ["Attempted", `${overall.attempted}/${overall.total_questions}`],
            ["Accuracy", `${overall.accuracy}%`], ["Percentile", `${overall.percentile}%`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-white bg-white/90 p-4 text-center shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
              <p className="mt-1 font-mono text-xl font-bold text-sky-700">{value}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-700">Category cutoff:</span>
          {categories.map((item) => <button key={item} onClick={() => setCategory(item)} className={`rounded-full px-3 py-1 text-xs font-bold ${category === item ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-600"}`}>{item}</button>)}
        </div>
        <div className={`mt-3 rounded-2xl p-4 text-sm font-semibold ${gap >= 0 ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
          You scored {Math.abs(gap)} marks {gap >= 0 ? "more" : "less"} than the {category} cutoff ({cutoff}).
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <h2 className="font-heading text-xl">Sectional Summary</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="py-3">Section</th><th>Score</th><th>Attempted</th><th>Accuracy</th><th>Time</th></tr></thead>
            <tbody>{analytics.sectional_summary.map((item) => (
              <tr key={item.name} className="border-b border-slate-100">
                <td className="py-4 font-semibold">{item.name}</td>
                <td>{item.score}/{item.max_score}</td><td>{item.attempted}/{item.total}</td>
                <td><div className="h-2 w-28 rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${item.accuracy}%` }} /></div><span>{item.accuracy}%</span></td>
                <td><div className="h-2 w-28 rounded-full bg-slate-100"><div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.min(100, item.time_seconds * 100 / Math.max(1, item.allocated_seconds))}%` }} /></div><span>{formatTime(item.time_seconds)}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <h2 className="font-heading text-xl">Chapter Strength & Weakness Matrix</h2>
        <div className="mt-3 flex gap-2">{(["weak", "strong", "uncategorized"] as const).map((tab) => <button key={tab} onClick={() => setChapterTab(tab)} className={`rounded-full px-4 py-2 text-xs font-bold ${chapterTab === tab ? "bg-violet-600 text-white" : "bg-slate-100"}`}>{tab === "weak" ? "Weak Chapters" : tab === "strong" ? "Strong Chapters" : "Uncategorized"}</button>)}</div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">{chapters.map((chapter) => (
          <div key={chapter.name} className="rounded-2xl border border-slate-100 p-4">
            <div className="flex justify-between text-sm"><b>{chapter.name}</b><span>{chapter.correct_pct}%</span></div>
            <div className="mt-2 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-violet-500" style={{ width: `${chapter.correct_pct}%` }} /></div>
            <div className="mt-3 flex flex-wrap gap-2">{chapter.question_bubbles.map((bubble) => <button key={bubble.question_id} onClick={() => bubbleToSolution(bubble.question_id)} className={`size-8 rounded-full text-xs font-bold ${bubble.status === "correct" ? "bg-emerald-100 text-emerald-700" : bubble.status === "wrong" ? "bg-rose-100 text-rose-700" : "bg-slate-200 text-slate-600"}`}>{bubble.q_no}</button>)}</div>
          </div>
        ))}</div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <h2 className="font-heading text-xl">Marks Distribution & Rank Predictor</h2>
        <div className="mt-3 rounded-2xl bg-sky-50 p-3 text-sm">Rank #{overall.rank} of {overall.total_participants} · Your score {overall.score} · Rank marker {analytics.rank_marker.position_pct}% from top</div>
        <div className="relative mx-auto mt-5 h-10 max-w-3xl rounded-full bg-gradient-to-r from-emerald-400 via-sky-400 to-violet-500">
          <span className="absolute -top-7 rounded-full bg-slate-900 px-2 py-1 text-xs font-bold text-white" style={{ left: `${Math.min(92, Math.max(2, analytics.rank_marker.position_pct))}%`, transform: "translateX(-50%)" }}>Rank #{overall.rank}</span>
        </div>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={distribution}><defs><linearGradient id="dist" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#0284C7" stopOpacity={0.8}/><stop offset="95%" stopColor="#0284C7" stopOpacity={0.05}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="label" tick={{ fontSize: 10 }}/><YAxis/><Tooltip/><Area type="monotone" dataKey="count" stroke="#0284C7" fill="url(#dist)" /></AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-heading text-xl">Compare With Topper</h2><select value={subject} onChange={(e) => setSubject(e.target.value)} className="rounded-lg border px-3 py-2 text-sm">{sectionNames.map((name) => <option key={name}>{name}</option>)}</select></div>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[600px] text-sm"><thead><tr className="border-b text-slate-500"><th className="py-3 text-left">Metric</th><th>You</th><th>Topper</th><th>Average</th></tr></thead><tbody>{(["score","accuracy","correct","wrong","time_seconds"] as const).map((metric) => <tr key={metric} className="border-b"><td className="py-3 font-semibold capitalize">{metric.replace("_"," ")}</td>{(["you","topper","average"] as const).map((who) => <td key={who} className="text-center">{metric === "time_seconds" ? formatTime(compare[who][metric]) : compare[who][metric]}{metric === "accuracy" ? "%" : ""}</td>)}</tr>)}</tbody></table></div>
      </section>

      <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
        <h2 className="flex items-center gap-2 font-heading text-xl"><BrainCircuit className="size-5 text-amber-700"/>AI Diagnostic & Speed-Accuracy Checks</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl bg-white p-4"><p className="font-semibold text-rose-700"><Timer className="mr-1 inline size-4"/>Time traps</p>{analytics.time_trap_questions.length ? analytics.time_trap_questions.slice(0,6).map((q) => <p key={q.question_id} className="mt-2 text-sm">Q{q.q_no} · {formatTime(q.time_spent)} · {q.reason}</p>) : <p className="mt-2 text-sm text-slate-500">No major time traps detected.</p>}</div>
          <div className="rounded-2xl bg-white p-4"><p className="font-semibold text-amber-700"><AlertTriangle className="mr-1 inline size-4"/>Silly mistakes</p>{analytics.silly_mistakes.length ? analytics.silly_mistakes.slice(0,6).map((q) => <p key={q.question_id} className="mt-2 text-sm">Q{q.q_no} · {formatTime(q.time_spent)} · {q.reason}</p>) : <p className="mt-2 text-sm text-slate-500">No obvious silly mistakes detected.</p>}</div>
        </div>
        <div className="mt-4 h-52 rounded-2xl bg-white p-3">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={analytics.accuracy_vs_speed_quadrant}>
              <CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="q_no" tick={{ fontSize: 10 }}/><YAxis/><Tooltip/>
              <Bar dataKey="time_spent" fill="#8B5CF6" radius={[4,4,0,0]}/>
            </BarChart>
          </ResponsiveContainer>
          <p className="text-center text-xs text-slate-500">Question-by-question pacing. The diagnostic engine classifies fast/accurate, slow/accurate, fast/error and slow/error responses.</p>
        </div>
        <Button onClick={() => setPlanOpen(true)} className="mt-4 rounded-full"><Trophy className="size-4"/>AI Study Action Plan</Button>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-3xl border border-slate-200 bg-white p-5"><h2 className="font-heading text-xl">5-Axis Exam Readiness Radar</h2><p className="text-xs text-slate-500">Speed · Accuracy · Question Selection · Stamina · Cutoff Margin</p><div className="h-72"><ResponsiveContainer width="100%" height="100%"><RadarChart data={analytics.readiness_radar}><PolarGrid/><PolarAngleAxis dataKey="axis"/><Radar dataKey="value" stroke="#0284C7" fill="#38BDF8" fillOpacity={0.35}/><Tooltip/></RadarChart></ResponsiveContainer></div></div>
        <div className="rounded-3xl border border-slate-200 bg-white p-5"><h2 className="font-heading text-xl">Difficulty Mastery</h2><div className="mt-4 grid gap-3">{analytics.difficulty_mastery.map((item)=><div key={item.difficulty} className="rounded-2xl bg-slate-50 p-4"><div className="flex justify-between text-sm"><b>{item.difficulty}</b><span>{item.correct_pct}%</span></div><div className="mt-2 h-2 rounded-full bg-slate-200"><div className="h-full rounded-full bg-violet-500" style={{width:`${item.correct_pct}%`}}/></div></div>)}</div></div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-3xl border border-sky-200 bg-sky-50 p-5"><h2 className="font-heading text-xl">What-If Potential Score</h2><p className="mt-3 text-sm">Without negative marking, your potential score is <b>{analytics.what_if.score}</b>, a gain of <b>{analytics.what_if.score_gain}</b> marks. Estimated rank: <b>#{analytics.what_if.rank}</b>.</p></div>
        <div className="rounded-3xl border border-slate-200 bg-white p-5"><h2 className="font-heading text-xl">Stamina Curve</h2><div className="h-52"><ResponsiveContainer width="100%" height="100%"><LineChart data={analytics.stamina_curve}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="q_no"/><YAxis/><Tooltip/><Line type="monotone" dataKey="rolling_accuracy" stroke="#059669"/></LineChart></ResponsiveContainer></div></div>
      </section>
      <section className="rounded-3xl border border-slate-200 bg-white p-5"><h2 className="font-heading text-xl">Question-by-Question Time vs Topper Pace</h2><div className="h-72"><ResponsiveContainer width="100%" height="100%"><LineChart data={analytics.question_pace}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="q_no"/><YAxis/><Tooltip/><Line type="monotone" dataKey="you_seconds" stroke="#0284C7" name="You"/><Line type="monotone" dataKey="topper_seconds" stroke="#F59E0B" name="Topper"/></LineChart></ResponsiveContainer></div></section>
      <section className="rounded-3xl border border-slate-200 bg-white p-5"><h2 className="font-heading text-xl">Subject & Chapter Stacked Mastery</h2><div className="mt-3 h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={analytics.chapter_mastery ?? []} margin={{bottom:28}}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name" angle={-20} textAnchor="end" interval={0} height={55} tick={{fontSize:10}}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="correct" stackId="a" fill="#10B981" name="Correct"/><Bar dataKey="wrong" stackId="a" fill="#EF4444" name="Wrong"/><Bar dataKey="skipped" stackId="a" fill="#64748B" name="Skipped"/></BarChart></ResponsiveContainer></div></section>
      <section className="grid gap-4 lg:grid-cols-2"><div className="rounded-3xl border border-sky-200 bg-white p-5"><h2 className="font-heading text-xl">Cumulative Score Trajectory</h2><div className="mt-3 h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={questionAnalysis}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="q_no" tickFormatter={(n)=>`Q${n}`}/><YAxis/><Tooltip/><Line type="monotone" dataKey="running_cumulative_score" stroke="#0284C7" strokeWidth={3} dot={{r:3}}/></LineChart></ResponsiveContainer></div></div><div className="rounded-3xl border border-violet-200 bg-white p-5"><h2 className="font-heading text-xl">Speed vs Accuracy Quadrant</h2><p className="text-xs text-slate-500">Sections against topper and cutoff benchmarks.</p><div className="mt-3 h-64"><ResponsiveContainer width="100%" height="100%"><ScatterChart><CartesianGrid strokeDasharray="3 3"/><XAxis type="number" dataKey="speed" name="Questions/minute"/><YAxis type="number" dataKey="accuracy" name="Accuracy %" domain={[0,100]}/><ZAxis range={[70,70]}/><Tooltip/><Scatter name="You" data={analytics.sectional_summary.map((s)=>({section:s.name,speed:s.attempted*60/Math.max(1,s.time_seconds),accuracy:s.accuracy}))} fill="#0284C7"/><Scatter name="Topper" data={analytics.sectional_summary.map((s)=>({section:s.name,speed:s.total*60/Math.max(1,s.allocated_seconds*.82),accuracy:92}))} fill="#10B981"/><Scatter name="Cutoff" data={analytics.sectional_summary.map((s)=>({section:s.name,speed:s.total*60/Math.max(1,s.allocated_seconds),accuracy:52}))} fill="#F59E0B"/></ScatterChart></ResponsiveContainer></div></div></section>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>void saveMistakes()} className="rounded-full">Save Mistakes to Revision Deck</Button></div>

      <section id="result-solutions" className="rounded-3xl border border-slate-200 bg-white p-5">
        <h2 className="font-heading text-xl">Graph-Wise Solutions Explorer</h2>
        <div className="mt-3 h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={questionAnalysis}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="q_no" tickFormatter={(n)=>`Q${n}`}/><YAxis/><Tooltip/><Bar dataKey="user_time_seconds" fill="#38BDF8" name="Your time (s)" onClick={(point)=>document.getElementById(`solution-${(point.payload as {question_id:string}).question_id}`)?.scrollIntoView({behavior:"smooth",block:"center"})}/><Line type="monotone" dataKey="running_cumulative_score" stroke="#7C3AED" name="Cumulative score" dot={{r:4}}/></LineChart></ResponsiveContainer></div>
        <div className="mt-3 flex flex-wrap gap-2">{["All","Wrong Only","Time Traps","Skipped","Bookmarked"].map((filter)=><button key={filter} onClick={()=>setSolutionFilter(filter)} className={`rounded-full px-3 py-1 text-xs font-bold ${solutionFilter===filter?"bg-sky-700 text-white":"bg-slate-100"}`}>{filter}</button>)}<button onClick={()=>setSolutionLanguage("en")} className="ml-auto rounded-full bg-slate-100 px-3 py-1 text-xs">English</button><button onClick={()=>setSolutionLanguage("hi")} className="rounded-full bg-slate-100 px-3 py-1 text-xs">Hindi</button></div>
        <div className="mt-3 space-y-4">{visibleSolutions.map(({item,index,metrics})=>{const id=item.question.id;const status=item.correct?"Correct":item.selected?"Wrong":"Skipped";const max=Math.max(1,metrics?.user_time_seconds??0,metrics?.topper_time_seconds??0,metrics?.avg_time_seconds??0);const saved=bookmarked.includes(id);return <article id={`solution-${id}`} key={id} className="rounded-2xl border p-4"><p className="text-xs font-bold text-slate-500">Q{index+1} · {item.question.subject} · {status}</p><p className="mt-1 font-semibold">{item.question.question_text}</p><div className="mt-3 grid gap-3 rounded-xl bg-slate-950 p-3 text-xs text-white md:grid-cols-2"><div><b>Time comparison</b>{([["You",metrics?.user_time_seconds??0,"bg-sky-400"],["Topper",metrics?.topper_time_seconds??0,"bg-emerald-400"],["Avg",metrics?.avg_time_seconds??0,"bg-amber-300"]] as const).map(([name,value,color])=><div key={name} className="mt-1 flex items-center gap-2"><span className="w-20">{name} ({value}s)</span><div className="h-2 flex-1 bg-slate-700"><div className={`h-full ${color}`} style={{width:`${value*100/max}%`}}/></div></div>)}</div><div><b>Crowd response</b><div className="mt-2 flex h-4 overflow-hidden rounded"><span className="bg-emerald-500" style={{width:`${metrics?.cohort_correct_pct??0}%`}}/><span className="bg-rose-500" style={{width:`${metrics?.cohort_wrong_pct??0}%`}}/><span className="bg-slate-400" style={{width:`${metrics?.cohort_skipped_pct??0}%`}}/></div><p className="mt-1">Right {metrics?.cohort_correct_pct??0}% · Wrong {metrics?.cohort_wrong_pct??0}% · Skipped {metrics?.cohort_skipped_pct??0}%</p></div></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><b className="rounded-full bg-amber-100 px-3 py-1 text-xs">{metrics?.pace_tag??status}</b><button onClick={()=>{setBookmarked((old)=>saved?old.filter((x)=>x!==id):[...old,id]);void apiPost("/revision/mistakes",{question_ids:[id]});}} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs"><Bookmark className="size-3"/>{saved?"Saved to Revision Notebook":"Save to Revision Notebook"}</button></div><p className="mt-3 whitespace-pre-line rounded-xl bg-sky-50 p-3 text-sm">{solutionLanguage==="hi"?(metrics?.solution_hi||item.question.heavy_explanation||item.question.explanation):(metrics?.solution_en||item.question.heavy_explanation||item.question.explanation)}</p><p className="mt-1 text-xs text-violet-800">Key concept: {metrics?.key_concept||item.question.chapter||item.question.topic||"Core concept"}{metrics?.shortcut_formula?` · Shortcut: ${metrics.shortcut_formula}`:""}</p></article>;})}</div>
        <div className="mt-3 space-y-2">{result.review.map((item, index) => <button key={item.question.id} onClick={() => setSolutionIndex(index)} className="flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm"><span>Q{index + 1} · {item.question.subject} · {item.correct ? "Correct" : item.selected ? "Wrong" : "Skipped"}</span><ChevronRight className="size-4"/></button>)}</div>
      </section>

      <Dialog open={solutionIndex !== null} onOpenChange={(open) => !open && setSolutionIndex(null)}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>Question solution</DialogTitle></DialogHeader>{solution && <div><p className="font-medium">{solution.question.question_text}</p><p className="mt-3 text-sm text-emerald-700">Correct answer: {solution.question.answer_key}. {solution.question.options.find((o) => o.key === solution.question.answer_key)?.text}</p><p className="mt-3 whitespace-pre-line text-sm text-slate-700">{solution.question.heavy_explanation || solution.question.explanation}</p></div>}</DialogContent></Dialog>
      <Dialog open={planOpen} onOpenChange={setPlanOpen}><DialogContent><DialogHeader><DialogTitle>AI Study Action Plan</DialogTitle></DialogHeader><ul className="list-disc space-y-2 pl-5 text-sm">{analytics.ai_study_plan.map((item) => <li key={item}>{item}</li>)}</ul></DialogContent></Dialog>
    </div>
  );
}
