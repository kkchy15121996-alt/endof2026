import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, Line, LineChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiGet } from "@/lib/api";
import type { TestAttemptOut, TestResult } from "@/lib/types";
import PostTestAnalytics from "@/components/PostTestAnalytics";

export default function Analytics() {
  const [searchParams]=useSearchParams();
  const attempt=searchParams.get("attempt");
  const test=searchParams.get("test");
  const fallback=searchParams.get("fallback");
  let fallbackResult:TestResult|null=null;
  if(fallback==="1"){try{fallbackResult=JSON.parse(sessionStorage.getItem("kapaglobal-fallback-result")||"null") as TestResult|null;}catch{fallbackResult=null;}}
  const attemptResult=useQuery({queryKey:["tests",test,"attempt",attempt],queryFn:()=>apiGet<TestResult>(`/tests/${test}/attempts/${attempt}`),enabled:Boolean(attempt&&test),retry:false});
  const attemptAnalytics=useQuery({queryKey:["tests","attempt",attempt,"analytics"],queryFn:()=>apiGet<TestResult["analytics"]>(`/tests/attempts/${attempt}/analytics`),enabled:Boolean(attempt),retry:false});
  const attempts = useQuery({ queryKey: ["tests", "my-attempts"], queryFn: () => apiGet<TestAttemptOut[]>("/tests/my-attempts") });
  const data = (attempts.data ?? []).slice().reverse();
  const trajectory = data.map((item, i) => ({ label: `Attempt ${i+1}`, score: item.score, percentile: item.accuracy, cutoff: 55 }));
  const radar = [
    { axis:"Speed", you:72, topper:90 }, { axis:"Accuracy", you:data.length ? data.reduce((s,x)=>s+x.accuracy,0)/data.length : 62, topper:92 },
    { axis:"Question Selection", you:68, topper:89 }, { axis:"Stamina", you:64, topper:88 }, { axis:"Cutoff Margin", you:58, topper:95 },
  ];
  const heat = Array.from({length:140},(_,i)=>({day:i,count:(i*11+i*i)%7}));
  if(fallbackResult?.analytics)return <div className="p-4 sm:p-6"><PostTestAnalytics result={fallbackResult}/></div>;
  if(attempt&&(attemptResult.isError||attemptAnalytics.isError))return <div className="p-8 text-rose-700">Attempt analytics unavailable. Please reopen the attempt from My Attempts.</div>;
  if(attempt&&attemptResult.data){
    if(attemptResult.isLoading||attemptAnalytics.isLoading||!attemptAnalytics.data)return <div className="p-8">Loading deep post-test analytics…</div>;
    return <div className="p-4 sm:p-6"><PostTestAnalytics result={{...attemptResult.data,analytics:attemptAnalytics.data}}/></div>;
  }
  return <div className="space-y-6 p-4 sm:p-6">
    <header><p className="text-xs font-black uppercase tracking-[0.18em] text-indigo-600">Personal Analytics Lab</p><h1 className="mt-2 font-heading text-4xl font-black">Your Exam Intelligence</h1></header>
    <section className="grid gap-5 lg:grid-cols-2">
      <div className="rounded-3xl border bg-white p-5"><h2 className="font-heading text-xl">5-Axis You vs Selected Topper</h2><div className="h-80"><ResponsiveContainer width="100%" height="100%"><RadarChart data={radar}><PolarGrid/><PolarAngleAxis dataKey="axis"/><Radar dataKey="you" stroke="#4F46E5" fill="#6366F1" fillOpacity={0.35}/><Radar dataKey="topper" stroke="#F59E0B" fill="#F59E0B" fillOpacity={0.12}/><Tooltip/></RadarChart></ResponsiveContainer></div></div>
      <div className="rounded-3xl border bg-white p-5"><h2 className="font-heading text-xl">20-Week Consistency Heatmap</h2><div className="mt-5 grid grid-cols-[repeat(20,minmax(8px,1fr))] gap-1">{heat.map((item)=><span key={item.day} title={`${item.count} questions`} className={`aspect-square rounded-sm ${item.count>5?"bg-emerald-500":item.count>3?"bg-emerald-300":item.count>1?"bg-sky-200":"bg-slate-100"}`}/>)}</div><p className="mt-4 text-sm text-slate-500">{data.reduce((s,x)=>s+x.correct+x.wrong,0)} questions solved · longest streak tracked by dashboard</p></div>
    </section>
    <section className="rounded-3xl border bg-white p-5"><h2 className="font-heading text-xl">Dot-to-Dot Score & Percentile Trajectory</h2><div className="h-80"><ResponsiveContainer width="100%" height="100%"><LineChart data={trajectory}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="label"/><YAxis/><Tooltip/><Line type="monotone" dataKey="score" stroke="#4F46E5" strokeWidth={3} dot={{r:5}}/><Line type="monotone" dataKey="percentile" stroke="#059669" strokeWidth={2} dot={{r:4}}/><Line type="monotone" dataKey="cutoff" stroke="#EF4444" strokeDasharray="6 6"/></LineChart></ResponsiveContainer></div></section>
    <section className="rounded-3xl border bg-white p-5"><h2 className="font-heading text-xl">Effort Curve</h2><div className="h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trajectory}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="label"/><YAxis/><Tooltip/><Area type="monotone" dataKey="score" stroke="#4F46E5" fill="#818CF8" fillOpacity={0.3}/></AreaChart></ResponsiveContainer></div></section>
  </div>;
}
