import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowUpRight, BellRing, Check, CircleDot, Star } from "lucide-react";
import { apiGet, apiPut } from "@/lib/api";
import type { AlertPrefs } from "@/lib/types";
import { errDetail } from "@/lib/checkout";
import { useMe } from "@/hooks/useMe";
import { useAlertPrefs } from "@/hooks/useAccess";
import { PageLoader } from "@/components/AppShell";

type ExamNotification = { id:string; kind:string; title:string; exam:string; alert_type:string; summary?:string; created_at?:string; action_label:string; action_url:string; verified?:boolean; target_match?:boolean; exam_date?:string };
type TargetExam = { exam_id:string; exam_name:string; exam_date?:string; target_date?:string; category_target?:string };
type FeedResponse = { items:ExamNotification[]; target_exams:string[]; scope:string };

const PORTAL_FALLBACKS: ExamNotification[] = [
  {id:"portal-ssc-latest",kind:"official",title:"Staff Selection Commission official notices",exam:"SSC",alert_type:"Notification",summary:"Official notification and examination information from SSC.",action_label:"Open Notice ↗",action_url:"https://ssc.gov.in/",verified:true},
  {id:"portal-nta-latest",kind:"official",title:"NTA public notices and admit-card updates",exam:"NTA",alert_type:"Admit Card",summary:"Check public notices, examination schedules, and admit-card updates.",action_label:"Open Notice ↗",action_url:"https://www.nta.ac.in/",verified:true},
  {id:"portal-upsc-latest",kind:"official",title:"UPSC examination notifications and calendar",exam:"UPSC",alert_type:"Exam Date",summary:"Open official examination notifications and the exam calendar.",action_label:"Open Notice ↗",action_url:"https://upsc.gov.in/",verified:true},
  {id:"portal-rrb-latest",kind:"official",title:"Railway Recruitment Board official notices",exam:"RRB",alert_type:"Notification",summary:"Open the official RRB notice board for recruitment updates.",action_label:"Open Notice ↗",action_url:"https://www.rrbcdg.gov.in/",verified:true},
  {id:"portal-ibps-latest",kind:"official",title:"IBPS recruitment notifications and calendar",exam:"IBPS",alert_type:"Notification",summary:"Official banking recruitment notifications and examination updates.",action_label:"Open Notice ↗",action_url:"https://www.ibps.in/",verified:true},
  {id:"mock-test-catalog",kind:"test",title:"Browse exam-specific mock tests",exam:"All Exams",alert_type:"Mock Test Library",summary:"Open the latest available practice tests and choose your exam folder.",action_label:"Start Test →",action_url:"/test-series",verified:true},
  {id:"current-affairs-quiz-catalog",kind:"current_affairs",title:"Current affairs updates and quizzes",exam:"Current Affairs",alert_type:"Current Affairs",summary:"Read recent exam-focused updates and open linked practice quizzes.",action_label:"Read Update ↗",action_url:"/current-affairs",verified:true},
];

function useSavePrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { exams:string[]; email_alerts:boolean }) => apiPut<AlertPrefs>("/alerts/prefs", body),
    onSuccess: data => { qc.setQueryData(["alerts","prefs"], data); void qc.invalidateQueries({queryKey:["exam-alert-feed"]}); },
    onError: error => toast.error(errDetail(error, "Could not save exam preferences")),
  });
}

export function FollowButton({ exam }: { exam:string }) {
  const {data:me}=useMe(); const {data:prefs}=useAlertPrefs(); const save=useSavePrefs();
  if(!me)return <Link to="/login" className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800"><Star className="size-3.5"/>Sign in to follow {exam}</Link>;
  if(!prefs)return null;
  const on=prefs.exams.includes(exam);
  return <button type="button" disabled={save.isPending} onClick={()=>save.mutate({exams:on?prefs.exams.filter(item=>item!==exam):[...prefs.exams,exam],email_alerts:prefs.email_alerts},{onSuccess:()=>toast.success(on?`Unfollowed ${exam}`:`Following ${exam}`)})} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${on?"bg-amber-400 text-slate-900":"border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"}`}><Star className={`size-3.5 ${on?"fill-slate-900":""}`}/>{on?`Following ${exam}`:`Follow ${exam}`}</button>;
}

function matchesTarget(item:ExamNotification, targets:string[]) {
  if(!targets.length)return false;
  const aliases:Record<string,string>={railways:"rrb",railway:"rrb",banking:"ibps",bank:"ibps","upsc cse":"upsc","ssc cgl":"ssc"};
  const haystack=`${item.exam} ${item.title} ${item.summary||""}`.toLowerCase();
  return targets.some(raw=>{const target=raw.toLowerCase().trim();const canonical=aliases[target]||target;return Boolean(canonical&&haystack.includes(canonical));});
}

export default function Alerts() {
  const {data:prefs,isLoading}=useAlertPrefs(); const save=useSavePrefs();
  const targetQuery=useQuery({queryKey:["target-exams"],queryFn:()=>apiGet<{target_exams:TargetExam[]}>("/user/target-exams"),retry:false});
  const [scope,setScope]=useState<"targets"|"all">("targets"); const [bodyFilter,setBodyFilter]=useState("All");
  const targetNames=useMemo(()=>[...new Set([...(prefs?.exams||[]),...(targetQuery.data?.target_exams||[]).map(item=>item.exam_name).filter(Boolean)])],[prefs?.exams,targetQuery.data?.target_exams]);
  const feed=useQuery({queryKey:["exam-alert-feed",scope],queryFn:()=>apiGet<FeedResponse>(`/exam-alerts?scope=${scope}&t=${Date.now()}`),refetchInterval:15_000});
  if(isLoading||!prefs)return <PageLoader label="Loading exam notifications"/>;
  const allItems=[...(feed.data?.items||[]),...PORTAL_FALLBACKS].reduce<ExamNotification[]>((result,item)=>{if(!result.some(existing=>existing.id===item.id))result.push(item);return result;},[]);
  const scoped=scope==="all"||!targetNames.length?allItems:allItems.filter(item=>item.target_match||matchesTarget(item,targetNames));
  const filters=["All","SSC","NTA","UPSC","RRB","IBPS"];
  const visible=scoped.filter(item=>bodyFilter==="All"||item.exam.toLowerCase().includes(bodyFilter.toLowerCase())||(bodyFilter==="RRB"&&/railway/i.test(item.exam)));
  const toggleExam=(exam:string)=>save.mutate({exams:prefs.exams.includes(exam)?prefs.exams.filter(item=>item!==exam):[...prefs.exams,exam],email_alerts:prefs.email_alerts});
  const formatDate=(value?:string)=>{if(!value)return "Recent";const date=new Date(value);return Number.isNaN(date.valueOf())?"Recent":date.toLocaleDateString("en-IN",{day:"numeric",month:"short"});};
  return <main className="mx-auto min-h-[70vh] max-w-5xl space-y-4 px-4 py-5 sm:px-6" data-testid="alerts-page">
    <header className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-sky-50 text-sky-700"><BellRing className="size-5"/></span><div><h1 className="font-heading text-xl font-black text-slate-900">Exam Notifications</h1><p className="text-xs text-slate-500">Official notices, new mocks, and current-affairs quizzes for your exams.</p></div></div><span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-bold text-emerald-700"><span className="size-1.5 animate-pulse rounded-full bg-emerald-500"/>Live · refreshes every 15s</span></header>
    <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex rounded-xl bg-slate-100 p-1"><button type="button" onClick={()=>setScope("targets")} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${scope==="targets"?"bg-white text-slate-900 shadow":"text-slate-500"}`}>My Target Exams</button><button type="button" onClick={()=>setScope("all")} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${scope==="all"?"bg-white text-slate-900 shadow":"text-slate-500"}`}>All Exams</button></div><span className="text-[11px] text-slate-500">{targetNames.length?`${targetNames.length} exams selected`:"Select exams to personalize your feed"}</span></div><div className="mt-3 flex flex-wrap gap-1.5">{prefs.available_exams.map(exam=>{const chosen=prefs.exams.includes(exam);return <button type="button" key={exam} disabled={save.isPending} onClick={()=>toggleExam(exam)} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${chosen?"border-sky-600 bg-sky-600 text-white":"border-slate-200 bg-white text-slate-600 hover:border-sky-300"}`}>{chosen&&<Check className="size-3"/>}{exam}</button>;})}</div></section>
    <section data-testid="official-alerts-feed" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-3 sm:px-4"><div className="flex items-center gap-2"><CircleDot className="size-4 text-emerald-600"/><h2 className="text-sm font-bold text-slate-900">Latest exam updates</h2><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">{visible.length}</span></div><div className="flex max-w-full gap-1 overflow-x-auto">{filters.map(filter=><button type="button" key={filter} onClick={()=>setBodyFilter(filter)} className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${bodyFilter===filter?"bg-slate-900 text-white":"bg-slate-100 text-slate-600"}`}>{filter}</button>)}</div></div>
      <div className="divide-y divide-slate-100">{visible.map(item=><article key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 transition hover:bg-slate-50/70 sm:px-4"><span className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-black ${item.kind==="official"?"bg-emerald-50 text-emerald-800":item.kind==="test"?"bg-indigo-50 text-indigo-800":"bg-amber-50 text-amber-800"}`}>{item.alert_type}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><h3 className="truncate text-sm font-bold text-slate-900">{item.title}</h3><span className="text-[10px] font-semibold text-slate-500">{item.exam}</span>{item.verified&&<span className="text-[9px] font-bold text-emerald-700">Verified source</span>}</div><p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{item.summary||`${item.exam} update · ${formatDate(item.created_at)}`}</p></div><span className="hidden text-[10px] text-slate-400 sm:block">{formatDate(item.created_at)}</span>{item.action_url.startsWith("http")?<a href={item.action_url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-bold text-sky-700 hover:border-sky-300 hover:bg-sky-50">{item.action_label}<ArrowUpRight className="size-3"/></a>:<Link to={item.action_url} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-bold text-sky-700 hover:border-sky-300 hover:bg-sky-50">{item.action_label}</Link>}</article>)}
      </div>{feed.isFetching&&<div className="border-t border-slate-100 px-4 py-1 text-right text-[9px] text-slate-400">Syncing updates…</div>}</section>
    <p className="px-1 text-[10px] text-slate-400">Official source links open in a new tab. Mock tests and study updates open inside KapaGlobal.</p>
  </main>;
}
