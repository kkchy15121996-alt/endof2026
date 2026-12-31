import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ChevronLeft, ChevronRight, Menu, User, X } from "lucide-react";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import type { QuestionPublic, TestDetail, TestResult } from "@/lib/types";
import { PageLoader } from "@/components/AppShell";
import PostTestAnalytics from "@/components/PostTestAnalytics";
import { useMe } from "@/hooks/useMe";
import { useSite } from "@/hooks/useSite";
import { EXAM_PRESETS, type ExamPresetId } from "@/lib/examPresets";
import { setLang, useLang, withLang } from "@/lib/lang";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const shapeClass = "relative flex size-8 items-center justify-center text-xs font-bold";
const EMPTY_QUESTIONS: QuestionPublic[] = [];
const shapeStyle = (status: string, theme?: NonNullable<ReturnType<typeof useSite>["data"]>["cbt_theme"]) => status === "not-visited"
  ? { background:"#e2e8f0", color:"#334155" }
  : status === "not-answered"
    ? { background:theme?.not_answered_color||"#dc2626", color:"#fff", clipPath:"polygon(0 0,100% 0,100% 72%,50% 100%,0 72%)" }
    : status === "answered"
      ? { background:theme?.answered_color||"#16a34a", color:"#fff", clipPath:"polygon(0 28%,50% 0,100% 28%,100% 100%,0 100%)" }
      : { background:theme?.marked_color||"#7c3aed", color:"#fff", borderRadius:"9999px" };

function StatusShape({ status, number, active, onClick, theme }: { status:string; number:number; active:boolean; onClick:()=>void; theme?: NonNullable<ReturnType<typeof useSite>["data"]>["cbt_theme"] }) {
  return <button onClick={onClick} className={`${shapeClass} ${active?"ring-2 ring-sky-600 ring-offset-1":""}`} style={shapeStyle(status,theme)}>
    {number}
    {status==="answered-marked"&&<span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-emerald-500 text-[10px] text-white"><Check className="size-3"/></span>}
  </button>;
}

function seededShuffle<T>(items:T[], seed:string):T[] {
  let hash=2166136261;
  for(let i=0;i<seed.length;i++) hash=(hash^seed.charCodeAt(i))*16777619;
  const out=[...items];
  for(let i=out.length-1;i>0;i--) { hash=(hash*1664525+1013904223)>>>0; const j=hash%(i+1); [out[i],out[j]]=[out[j],out[i]]; }
  return out;
}

function CandidatePhoto({ name, large=false }: { name:string; large?:boolean }) {
  return <div className={`flex items-center justify-center rounded-full border-4 border-sky-700 bg-slate-200 text-sky-800 ${large?"size-36":"size-10"}`} title={name}>
    <User className={large?"size-20":"size-6"}/>
  </div>;
}

const timeLabel=(s:number|null)=>s===null?"--:--":`${String(Math.floor(s/60)).padStart(2,"0")}:${String(s%60).padStart(2,"0")}`;
const calculatorToken=(key:string)=>key==="PI"?"Math.PI":key==="sin("? "Math.sin(":key==="cos("? "Math.cos(":key==="tan("? "Math.tan(":key==="sqrt("? "Math.sqrt(":key==="log("? "Math.log10(":key;
type TestSubmitPayload={answers:Record<string,string>;time_taken_seconds:number;question_time_seconds:Record<string,number>;answer_key_map:Record<string,Record<string,string>>;client_attempt_id:string};

export default function TestTake() {
  const navigate=useNavigate();
  const queryClient=useQueryClient();
  const cbt=useSite().data?.cbt_theme;
  const fontFamily=cbt?.cbt_font_family==="Arial / Institutional"?"Arial, Helvetica, sans-serif":cbt?.cbt_font_family==="Noto Sans Devanagari"?"Noto Sans Devanagari, sans-serif":cbt?.cbt_font_family==="Georgia Serif"?"Georgia, serif":cbt?.cbt_font_family||"Inter, sans-serif";
  const {testId}=useParams<{testId:string}>();
  const [searchParams]=useSearchParams();
  const attemptId=searchParams.get("attempt");
  const lang=useLang();
  const {data:me}=useMe();
  const storageKey=`kapaglobal-cbt-attempt:${me?.id||"guest"}:${testId||"unknown"}`;
  const [stage,setStage]=useState(1);
  const [attemptSeed,setAttemptSeed]=useState<string>(()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`);
  const [defaultLanguage,setDefaultLanguage]=useState("");
  const [declaration,setDeclaration]=useState(false);
  const [fullscreenLock,setFullscreenLock]=useState(false);
  const [paused,setPaused]=useState(false);
  const [current,setCurrent]=useState(0);
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const [marked,setMarked]=useState<Set<string>>(new Set());
  const [visited,setVisited]=useState<Set<string>>(new Set());
  const [secondsLeft,setSecondsLeft]=useState<number|null>(null);
  const [sectionSeconds,setSectionSeconds]=useState<number|null>(null);
  const [sectionRemaining,setSectionRemaining]=useState<Record<string,number>>({});
  const [activeSection,setActiveSection]=useState("PART-A");
  const [completedSections,setCompletedSections]=useState<Set<string>>(new Set());
  const [result,setResult]=useState<TestResult|null>(null);
  const [submitModal,setSubmitModal]=useState(false);
  const [reportOpen,setReportOpen]=useState(false);
  const [reportReason,setReportReason]=useState("");
  const [instructionsOpen,setInstructionsOpen]=useState(false);
  const [paperOpen,setPaperOpen]=useState(false);
  const [calculatorOpen,setCalculatorOpen]=useState(false);
  const [calc,setCalc]=useState("");
  const [calcPos,setCalcPos]=useState({x:0,y:0});
  const calcDrag=useRef<{x:number;y:number;px:number;py:number}|null>(null);
  const [paletteOpen,setPaletteOpen]=useState(true);
  const [isMobile,setIsMobile]=useState(()=>typeof window!=="undefined"&&window.matchMedia("(max-width: 767px)").matches);
  const [stateReady,setStateReady]=useState(false);
  const [resumeQuestionId,setResumeQuestionId]=useState("");
  const [submissionError,setSubmissionError]=useState("");
  const [pendingPayload,setPendingPayload]=useState<TestSubmitPayload|null>(null);
  const [questionSeconds,setQuestionSeconds]=useState(0);
  const questionTimes=useRef<Record<string,number>>({});
  const questionStarted=useRef(Date.now());
  const testStartedAt=useRef(Date.now());
  const lastQuestion=useRef<string|null>(null);
  const lastActiveSection=useRef<string|null>(null);
  const detail=useQuery({queryKey:["tests",testId,lang],queryFn:()=>apiGet<TestDetail>(withLang(`/tests/${testId}`,lang)),enabled:Boolean(testId)});
  const previous=useQuery({queryKey:["tests",testId,"attempt",attemptId],queryFn:()=>apiGet<TestResult>(`/tests/${testId}/attempts/${attemptId}`),enabled:Boolean(attemptId),retry:false});
  const previousAnalytics=useQuery({queryKey:["tests","attempt",attemptId,"analytics"],queryFn:()=>apiGet<TestResult["analytics"]>(`/tests/attempts/${attemptId}/analytics`),enabled:Boolean(attemptId),retry:false});
  const originalQuestions:QuestionPublic[]=detail.data?.questions??EMPTY_QUESTIONS;
  const rules=detail.data?.test;
  const sectionLock=Boolean(rules?.sectional_lock||(rules?.sectional_timer_enabled&&rules?.sectional_switching_allowed===false));
  const sections=useMemo(()=>rules?.shuffle_sections?seededShuffle(rules.sections?.length?rules.sections:["PART-A","PART-B","PART-C","PART-D"],`${attemptSeed}-sections`):rules?.sections?.length?rules.sections:["PART-A","PART-B","PART-C","PART-D"],[rules?.shuffle_sections,rules?.sections,attemptSeed]);
  const questions=useMemo(()=>{
    let out=rules?.shuffle_questions?seededShuffle(originalQuestions,attemptSeed):[...originalQuestions];
    if(rules?.shuffle_options) out=out.map((q)=>({...q,options:seededShuffle(q.options,`${attemptSeed}-${q.id}`)}));
    return out;
  },[originalQuestions,rules?.shuffle_questions,rules?.shuffle_options,attemptSeed]);
  const sectionQuestions=useMemo(()=>{
    const matched=sections.map((section)=>questions.filter((q)=>section.toLowerCase().includes(q.subject.toLowerCase())||q.subject.toLowerCase().includes(section.toLowerCase())));
    const matchedIds=new Set(matched.flat().map((q)=>q.id));
    const unmatched=questions.filter((q)=>!matchedIds.has(q.id));
    return sections.map((_,i)=>matched[i].length?matched[i]:unmatched.filter((__,j)=>j%sections.length===i));
  },[questions,sections]);
  const q=questions[current];
  const reportQuestion=useMutation({mutationFn:()=>apiPost(`/questions/${q?.id}/report`,{reason:reportReason}),onSuccess:()=>{setReportOpen(false);setReportReason("");toast.success("Question report submitted for review");},onError:(error)=>toast.error(error instanceof Error?error.message:"Could not report question")});
  const answerMap=useMemo(()=>{
    const map:Record<string,Record<string,string>>={};
    questions.forEach((question)=>{map[question.id]={};question.options.forEach((option,index)=>map[question.id]["ABCD"[index]]=option.key);});
    return map;
  },[questions]);
  useEffect(()=>{
    const media=window.matchMedia("(max-width: 767px)");
    const update=()=>{setIsMobile(media.matches);if(media.matches)setPaletteOpen(false);};
    update();media.addEventListener("change",update);return()=>media.removeEventListener("change",update);
  },[]);
  useEffect(()=>{
    if(!testId||attemptId){setStateReady(true);return;}
    setStateReady(false);
    try{
      const raw=localStorage.getItem(storageKey);
      if(raw){
        const saved=JSON.parse(raw) as {status?:string;attempt_seed?:string;answers?:Record<string,string>;marked?:string[];visited?:string[];current_question_id?:string;active_section?:string;seconds_left?:number|null;section_seconds?:number|null;section_remaining?:Record<string,number>;completed_sections?:string[];question_times?:Record<string,number>;started_at?:number;pending_payload?:TestSubmitPayload|null};
        if(saved.attempt_seed)setAttemptSeed(saved.attempt_seed);
        if(saved.status==="running"){
          setAnswers(saved.answers??{});setMarked(new Set(saved.marked??[]));setVisited(new Set(saved.visited??[]));
          setResumeQuestionId(saved.current_question_id??"");setActiveSection(saved.active_section??"PART-A");
          setSecondsLeft(saved.seconds_left??null);setSectionSeconds(saved.section_seconds??null);
          setSectionRemaining(saved.section_remaining??{});setCompletedSections(new Set(saved.completed_sections??[]));
          questionTimes.current=saved.question_times??{};if(saved.started_at)testStartedAt.current=saved.started_at;setPendingPayload(saved.pending_payload??null);if(saved.pending_payload)setSubmissionError("A previous submission is still pending. Retry it to confirm your result.");setStage(4);
        }
      }
    }catch{localStorage.removeItem(storageKey);}
    setStateReady(true);
  },[storageKey,testId,attemptId]);
  useEffect(()=>{
    if(!stateReady||stage!==4||attemptId||!detail.data)return;
    const states:Record<string,{selectedIndex:number|null;status:"not_visited"|"not_answered"|"answered"|"marked"|"answered_marked";timeSpentSec:number}>={};
    for(const question of questions){
      const selected=answers[question.id];const wasMarked=marked.has(question.id);const wasVisited=visited.has(question.id);
      states[question.id]={selectedIndex:selected?question.options.findIndex((option)=>option.key===selected):null,status:wasMarked?(selected?"answered_marked":"marked"):selected?"answered":wasVisited?"not_answered":"not_visited",timeSpentSec:questionTimes.current[question.id]??0};
    }
    localStorage.setItem(storageKey,JSON.stringify({status:"running",attempt_seed:attemptSeed,answers,answer_states:states,marked:[...marked],visited:[...visited],current_question_id:questions[current]?.id??"",active_section:activeSection,seconds_left:secondsLeft,section_seconds:sectionSeconds,section_remaining:sectionRemaining,completed_sections:[...completedSections],question_times:questionTimes.current,started_at:testStartedAt.current,pending_payload:pendingPayload}));
  },[stateReady,stage,attemptId,detail.data,storageKey,attemptSeed,answers,marked,visited,current,questions,activeSection,secondsLeft,sectionSeconds,sectionRemaining,completedSections,pendingPayload]);
  useEffect(()=>{if(!resumeQuestionId||!questions.length)return;const index=questions.findIndex((question)=>question.id===resumeQuestionId);if(index>=0)setCurrent(index);setResumeQuestionId("");},[resumeQuestionId,questions]);
  const submit=useMutation({
    mutationFn:(payload:TestSubmitPayload)=>apiPost<TestResult>(`/tests/${testId}/submit`,payload),
    onSuccess:(res)=>{
      localStorage.removeItem(storageKey);setPendingPayload(null);setSubmissionError("");
      const doc=document as Document & {webkitExitFullscreen?:()=>Promise<void>};
      if(document.fullscreenElement)void document.exitFullscreen();
      else if(doc.webkitExitFullscreen)void doc.webkitExitFullscreen();
      void queryClient.invalidateQueries({queryKey:["tests","my-attempts"]});
      navigate(`/analytics?attempt=${res.id}&test=${res.test_id}`);
    },
    onError:(err,payload)=>{
      setPendingPayload(payload);
      setSubmissionError(err instanceof ApiError&&err.status===401?"Sign in again to submit. Your answers are saved on this device.":"Submission is temporarily unavailable. Your answers are saved on this device; retry when connected.");
      try{
        const saved=JSON.parse(localStorage.getItem(storageKey)||"{}") as Record<string,unknown>;
        localStorage.setItem(storageKey,JSON.stringify({...saved,pending_payload:payload}));
      }catch(error){
        toast.error(error instanceof Error?`Could not save submission retry state: ${error.message}`:"Could not save submission retry state.");
      }
      toast.error("Submission not confirmed. Your answers are safely saved and can be retried.");
    },
  });
  const submitAttempt=(retry=false)=>{
    setSubmissionError("");
    if(retry&&pendingPayload){submit.mutate(pendingPayload);return;}
    const now=Date.now();
    if(lastQuestion.current)questionTimes.current[lastQuestion.current]=(questionTimes.current[lastQuestion.current]||0)+Math.max(0,Math.floor((now-questionStarted.current)/1000));
    const totalTime=rules?.timer_mode==="untimed"?Math.max(0,Math.floor((now-testStartedAt.current)/1000)):Math.max(0,(rules?.duration_mins||0)*60-(secondsLeft||0));
    const submittedAnswers=Object.fromEntries(Object.entries(answers).map(([questionId,selected])=>[
      questionId,
      Object.entries(answerMap[questionId]||{}).find(([,originalKey])=>originalKey===selected)?.[0]||selected,
    ]));
    submit.mutate({answers:submittedAnswers,time_taken_seconds:totalTime,question_time_seconds:{...questionTimes.current},answer_key_map:answerMap,client_attempt_id:attemptSeed});
  };
  useEffect(()=>{
    if(!pendingPayload)return;
    const retryWhenOnline=()=>{if(navigator.onLine)submit.mutate(pendingPayload);};
    window.addEventListener("online",retryWhenOnline);
    return()=>window.removeEventListener("online",retryWhenOnline);
  },[pendingPayload]);
  useEffect(()=>{if(!previous.data)return;setResult({...previous.data,analytics:previousAnalytics.data});setStage(5);},[previous.data,previousAnalytics.data]);
  useEffect(()=>{if(stage!==4||paused||pendingPayload||secondsLeft===null||result)return;if(secondsLeft<=0){submitAttempt();return;}const id=setInterval(()=>setSecondsLeft((s)=>s===null?s:s-1),1000);return()=>clearInterval(id);},[stage,paused,pendingPayload,secondsLeft,result]);
  useEffect(()=>{if(stage!==4||paused||pendingPayload||!rules?.sectional_timer_enabled||sectionSeconds===null)return;if(sectionSeconds<=0){const index=sections.indexOf(activeSection);setCompletedSections((s)=>new Set(s).add(activeSection));if(index<sections.length-1){const next=sections[index+1];setActiveSection(next);setCurrent(questions.findIndex((x)=>x.id===sectionQuestions[index+1]?.[0]?.id));setSectionSeconds(sectionRemaining[next]??(rules.section_durations?.[next]||Math.round(rules.duration_mins/sections.length))*60);}else submitAttempt();return;}const id=setInterval(()=>setSectionSeconds((s)=>{const n=Math.max(0,(s??0)-1);setSectionRemaining((r)=>({...r,[activeSection]:n}));return n;}),1000);return()=>clearInterval(id);},[stage,paused,pendingPayload,sectionSeconds,activeSection,rules,sections,sectionQuestions,questions,sectionRemaining]);
  useEffect(()=>{const change=()=>{const doc=document as Document & {webkitFullscreenElement?:Element};setFullscreenLock(Boolean(stage===4&&rules?.enforce_fullscreen&&!document.fullscreenElement&&!doc.webkitFullscreenElement));};document.addEventListener("fullscreenchange",change);document.addEventListener("webkitfullscreenchange",change);change();return()=>{document.removeEventListener("fullscreenchange",change);document.removeEventListener("webkitfullscreenchange",change);};},[stage,rules?.enforce_fullscreen]);
  useEffect(()=>{if(!q)return;setVisited((v)=>new Set(v).add(q.id));setQuestionSeconds(0);const now=Date.now();if(lastQuestion.current)questionTimes.current[lastQuestion.current]=(questionTimes.current[lastQuestion.current]||0)+Math.round((now-questionStarted.current)/1000);lastQuestion.current=q.id;questionStarted.current=now;},[q?.id]);
  useEffect(()=>{if(stage!==4||paused||!q)return;const id=setInterval(()=>setQuestionSeconds((s)=>s+1),1000);return()=>clearInterval(id);},[stage,paused,q?.id]);
  useEffect(()=>{if(!q)return;const idx=sectionQuestions.findIndex((qs)=>qs.some((x)=>x.id===q.id));if(idx>=0)setActiveSection(sections[idx]);},[q?.id,sectionQuestions,sections]);
  useEffect(()=>{if(stage!==4)return;const first=sectionQuestions.findIndex((qs)=>qs.length>0);if(first>=0&&!sectionQuestions[sections.indexOf(activeSection)]?.length){setActiveSection(sections[first]);setCurrent(questions.findIndex((x)=>x.id===sectionQuestions[first]?.[0]?.id));}},[stage,activeSection,sectionQuestions,sections,questions]);
  useEffect(()=>{if(stage!==4||!rules?.sectional_timer_enabled||!activeSection)return;if(lastActiveSection.current!==activeSection){lastActiveSection.current=activeSection;setSectionSeconds(sectionRemaining[activeSection]??(rules.section_durations?.[activeSection]||Math.round(rules.duration_mins/sections.length))*60);} },[stage,rules?.sectional_timer_enabled,activeSection,sectionRemaining,rules,sections.length]);
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(stage!==4||!q)return;const k=e.key.toUpperCase();const map:Record<string,string>={"1":"A","2":"B","3":"C","4":"D","A":"A","B":"B","C":"C","D":"D"};if(map[k]){const original=answerMap[q.id]?.[map[k]]||map[k];setAnswers((a)=>({...a,[q.id]:original}));}if(e.key==="Enter")moveNext();};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[stage,q,answerMap,questions.length]);
  const enterFullscreen=async()=>{try{const root=document.documentElement as HTMLElement & {webkitRequestFullscreen?:()=>Promise<void>};if(root.requestFullscreen)await root.requestFullscreen();else if(root.webkitRequestFullscreen)await root.webkitRequestFullscreen();else throw new Error("Fullscreen unsupported");setFullscreenLock(false);}catch{setFullscreenLock(true);}};
  const startExam=async()=>{await enterFullscreen();setStage(2);};
  const begin=async()=>{
    const durations=Object.fromEntries(sections.map((s)=>[s,(rules?.section_durations?.[s]||Math.round((rules?.duration_mins||60)/sections.length))*60]));
    testStartedAt.current=Date.now();setSectionRemaining(durations);setSectionSeconds(rules?.timer_mode==="sectional"||rules?.sectional_timer_enabled?(durations[activeSection]??durations[sections[0]]??60):null);
    setSecondsLeft(rules?.timer_mode==="untimed"?null:(rules?.duration_mins||60)*60);setStage(4);await enterFullscreen();
  };
  const statusFor=(question:QuestionPublic)=>{
    if(!visited.has(question.id))return "not-visited";
    if(marked.has(question.id)&&answers[question.id])return "answered-marked";
    if(marked.has(question.id))return "marked";
    if(answers[question.id])return "answered";
    return "not-answered";
  };
  const selectOption=(key:string)=>{if(!q)return;setAnswers((a)=>({...a,[q.id]:key}));setVisited((v)=>new Set(v).add(q.id));};
  const clear=()=>{if(!q)return;setAnswers((a)=>{const n={...a};delete n[q.id];return n;});setMarked((m)=>{const n=new Set(m);n.delete(q.id);return n;});setVisited((v)=>new Set(v).add(q.id));};
  const moveNext=()=>{
    if(!q)return;
    const idx=sections.indexOf(activeSection);const qs=sectionQuestions[idx]||[];const pos=qs.findIndex((x)=>x.id===q.id);
    if(sectionLock&&pos>=0&&pos<qs.length-1){setCurrent(questions.findIndex((x)=>x.id===qs[pos+1].id));return;}
    if(sectionLock&&pos===qs.length-1&&idx<sections.length-1){setCompletedSections((current)=>new Set(current).add(activeSection));const next=sections[idx+1];setActiveSection(next);setCurrent(questions.findIndex((x)=>x.id===sectionQuestions[idx+1]?.[0]?.id));if(rules?.sectional_timer_enabled)setSectionSeconds(sectionRemaining[next]??(rules.section_durations?.[next]||Math.round(rules.duration_mins/sections.length))*60);return;}
    setCurrent((i)=>Math.min(questions.length-1,i+1));
  };
  const moveBack=()=>{
    if(!q)return;
    const idx=sections.indexOf(activeSection);const qs=sectionQuestions[idx]||[];const pos=qs.findIndex((x)=>x.id===q.id);
    if(sectionLock&&pos===0&&idx>0)return;
    if(sectionLock&&pos>0){setCurrent(questions.findIndex((x)=>x.id===qs[pos-1].id));return;}
    setCurrent((i)=>Math.max(0,i-1));
  };
  const saveNext=(mark=false)=>{if(!q)return;if(mark)setMarked((m)=>new Set(m).add(q.id));moveNext();};
  const markNext=()=>{if(!q)return;setMarked((m)=>new Set(m).add(q.id));moveNext();};
  const jump=(i:number)=>{setCurrent(i);setVisited((v)=>new Set(v).add(questions[i].id));const idx=sectionQuestions.findIndex((qs)=>qs.some((x)=>x.id===questions[i].id));if(idx>=0)setActiveSection(sections[idx]);};
  const switchSection=(section:string)=>{
    const targetIndex=sections.indexOf(section);const currentIndex=sections.indexOf(activeSection);
    if(sectionLock&&targetIndex!==currentIndex)return;
    const idx=sections.indexOf(section);let first=sectionQuestions[idx]?.[0];
    if(!first){const populated=sectionQuestions.findIndex((qs)=>qs.length>0);if(populated<0)return;setActiveSection(sections[populated]);setCurrent(questions.findIndex((x)=>x.id===sectionQuestions[populated]?.[0]?.id));toast.info("That section has no questions — moved to the first populated section.");return;}
    setActiveSection(section);setCurrent(questions.findIndex((x)=>x.id===first.id));
    if(rules?.sectional_timer_enabled)setSectionSeconds(sectionRemaining[section]??(rules.section_durations?.[section]||Math.round(rules.duration_mins/sections.length))*60);
  };
  const requestSubmit=()=>{
    if(rules?.allow_early_submit===false&&secondsLeft!==null&&secondsLeft>0){
      toast.error("Early submission disabled by Admin — wait for timer or complete all sections");
      return;
    }
    setSubmitModal(true);
  };
  const sectionCounts=(section:string)=>{const idx=sections.indexOf(section);const qs=sectionQuestions[idx]||[];return {total:qs.length,answered:qs.filter(x=>answers[x.id]).length,notAnswered:qs.filter(x=>visited.has(x.id)&&!answers[x.id]).length,marked:qs.filter(x=>marked.has(x.id)&&!answers[x.id]).length,answeredMarked:qs.filter(x=>marked.has(x.id)&&answers[x.id]).length,notVisited:qs.filter(x=>!visited.has(x.id)).length};};
  const counts=sectionCounts(activeSection);
  if(detail.isLoading||attemptId&&previous.isLoading)return <PageLoader label="Loading CBT exam"/>;
  if(detail.isError||!detail.data)return <div className="p-10">Test unavailable.</div>;
  if(stage===5&&result)return <div className="fixed inset-0 z-[99999] overflow-y-auto bg-white p-4"><PostTestAnalytics result={result}/></div>;
  if(stage===1)return <div className="fixed inset-0 z-[99999] grid h-screen w-screen place-items-center overflow-hidden bg-slate-950 font-sans text-slate-900" style={{fontFamily}}><div className="grid h-full w-full max-w-6xl bg-white lg:grid-cols-2"><div className="border-r border-slate-300 p-8"><h1 className="text-2xl font-bold">Candidate System Login & Verification</h1><div className="mt-8 space-y-4 text-sm"><p><b>System Number:</b> C001</p><p><b>Exam Name:</b> {detail.data.test.title}</p><p><b>Shift / Paper Code:</b> {searchParams.get("shift")||"SHIFT-1 / P001"}</p><p><b>Roll Number:</b> {me?.id||"KG2026XXXX"}</p></div></div><div className="grid place-items-center bg-slate-50 p-8"><div className="text-center"><CandidatePhoto name={me?.name||"Candidate"} large/><p className="mt-4 text-xl font-bold">{me?.name||"Candidate"}</p><Button onClick={()=>void startExam()} className="mt-6 rounded-none bg-sky-700">Proceed to Instructions →</Button></div></div></div></div>;
  if(stage===2)return <div className="fixed inset-0 z-[99999] h-screen w-screen overflow-y-auto bg-white font-sans" style={{fontFamily}}><header className="border-b border-slate-400 p-4" style={{backgroundColor:cbt?.header_bg||"#0c4a6e",color:cbt?.header_text||"#ffffff"}}><b>National Testing Agency / KapaGlobal CBT Engine</b></header><div className="mx-auto max-w-5xl p-6 pb-24"><h1 className="text-2xl font-bold">Official General Instructions</h1><div className="mt-5 grid gap-4 lg:grid-cols-[1fr_220px]"><div><ol className="list-decimal space-y-3 pl-5 text-sm leading-6"><li>The total duration of the examination is shown in the timer. The examination will auto-submit when the timer reaches zero.</li><li>Read each question carefully. The language switcher changes question text, passage and options instantly.</li><li>Use the question palette to navigate. A question is “Not Visited” until it is opened.</li><li>Save & Next records your selected answer. Clear removes the selected answer. Mark for Review records review status.</li><li>Answered & Marked questions are evaluated with the selected answer. Marked without an answer is not evaluated.</li><li>Negative marking applies exactly as shown in the exam-specific marking table.</li><li>Do not press browser Back or refresh. If fullscreen exits, use the resume overlay immediately.</li></ol><div className="mt-5 grid gap-3 sm:grid-cols-2">{["not-visited","not-answered","answered","marked","answered-marked"].map((status)=><div key={status} className="flex items-center gap-3 border border-slate-300 p-3"><StatusShape status={status} number={1} active={false} onClick={()=>{}} theme={cbt}/><span className="text-xs font-bold">{status==="not-visited"?"Not Visited":status==="not-answered"?"Not Answered":status==="answered"?"Answered":status==="marked"?"Marked for Review":"Answered & Marked for Review"}</span></div>)}</div></div><div className="border border-slate-300 p-4 text-center"><CandidatePhoto name={me?.name||"Candidate"} large/><b className="mt-3 block">{me?.name||"Candidate"}</b></div></div></div><div className="fixed inset-x-0 bottom-0 border-t border-slate-400 bg-slate-100 p-3 text-right"><Button onClick={()=>setStage(3)} className="rounded-none bg-sky-700">Next →</Button></div></div>;
  if(stage===3)return <div className="fixed inset-0 z-[99999] h-screen w-screen overflow-y-auto bg-white font-sans" style={{fontFamily}}><header className="border-b border-slate-400 p-4" style={{backgroundColor:cbt?.header_bg||"#0c4a6e",color:cbt?.header_text||"#ffffff"}}>Exam Specific Instructions</header><div className="mx-auto max-w-5xl p-6"><h1 className="text-2xl font-bold">Exam Rules & Section Summary</h1><section className="mt-4 grid gap-2 rounded-2xl border border-sky-200 bg-sky-50 p-4 sm:grid-cols-2 lg:grid-cols-4"><div><p className="text-[10px] font-black uppercase tracking-widest text-sky-800">Pattern</p><b>{EXAM_PRESETS[(rules?.exam_preset as ExamPresetId)||"upsc_state_custom"]?.label||"Custom Practice"}</b></div><div><p className="text-[10px] font-black uppercase tracking-widest text-sky-800">Total questions / duration</p><b>{questions.length} questions ? {rules?.timer_mode==="untimed"?"Untimed practice":`${rules?.duration_mins??60} minutes`}</b></div><div><p className="text-[10px] font-black uppercase tracking-widest text-sky-800">Section lock</p><b>{sectionLock?"Enabled ? future parts unlock in order":"Disabled ? free section switching"}</b></div><div><p className="text-[10px] font-black uppercase tracking-widest text-sky-800">Marking</p><b>+{rules?.marks_correct??rules?.marks_per_q??2} / ?{rules?.marks_wrong??rules?.negative??0.5}</b></div></section><table className="mt-4 w-full border-collapse text-sm"><thead><tr className="bg-slate-100"><th className="border border-slate-300 p-2 text-left">Section Name</th><th className="border border-slate-300 p-2">Total Questions</th><th className="border border-slate-300 p-2">Marks per Correct</th><th className="border border-slate-300 p-2">Negative Marking</th><th className="border border-slate-300 p-2">Duration</th></tr></thead><tbody>{sections.map((s,i)=><tr key={s}><td className="border border-slate-300 p-2">{s}</td><td className="border border-slate-300 p-2 text-center">{sectionQuestions[i]?.length||0}</td><td className="border border-slate-300 p-2 text-center">+{rules?.marks_correct??rules?.marks_per_q??2}</td><td className="border border-slate-300 p-2 text-center">-{rules?.marks_wrong??rules?.negative??0.5}</td><td className="border border-slate-300 p-2 text-center">{rules?.timer_mode==="untimed"?"Untimed practice":`${rules?.section_durations?.[s]??rules?.duration_mins??60} mins`}</td></tr>)}</tbody></table><label className="mt-6 block text-sm font-bold">Choose your default language<select value={defaultLanguage} onChange={(e)=>{setDefaultLanguage(e.target.value);setLang(e.target.value==="Hindi"?"hi":"en");}} className="mt-2 h-11 w-full border border-slate-400 px-3"><option value="">Select language</option><option>English</option><option>Hindi</option></select></label><label className="mt-5 flex gap-3 border border-slate-300 p-4 text-sm"><input type="checkbox" checked={declaration} onChange={(e)=>setDeclaration(e.target.checked)}/>I have read and understood all the instructions and I am ready to begin.</label><div className="mt-6 flex justify-between"><Button variant="outline" onClick={()=>setStage(2)} className="rounded-none"><ChevronLeft/> Previous</Button><Button disabled={!defaultLanguage||!declaration} onClick={()=>void begin()} className="rounded-none bg-emerald-700">I am ready to begin</Button></div></div></div>;
  if(stage===5&&result)return <div className="fixed inset-0 z-[99999] overflow-y-auto bg-white p-4"><PostTestAnalytics result={result}/></div>;
  return <div className="fixed inset-0 z-[99999] h-screen w-screen overflow-hidden bg-white font-sans text-slate-900 select-none" style={{fontFamily}}>
    {submissionError&&<div className="fixed inset-0 z-[250] grid place-items-center bg-slate-950/75 p-4"><section className="w-full max-w-lg rounded-2xl bg-white p-6 text-slate-900 shadow-2xl"><h2 className="font-heading text-xl font-black">Local scorecard · server confirmation pending</h2><p className="mt-2 text-sm text-slate-600">{submissionError}</p><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-emerald-50 p-4"><p className="text-xs font-bold uppercase text-emerald-800">Answered</p><p className="mt-1 text-2xl font-black text-emerald-950">{Object.keys(pendingPayload?.answers??{}).length}</p></div><div className="rounded-xl bg-slate-100 p-4"><p className="text-xs font-bold uppercase text-slate-600">Unanswered</p><p className="mt-1 text-2xl font-black text-slate-900">{Math.max(0,questions.length-Object.keys(pendingPayload?.answers??{}).length)}</p></div></div><p className="mt-3 text-xs leading-relaxed text-slate-500">Your selected answers remain stored on this device. Correctness and marks will be calculated by the server after a successful retry.</p><div className="mt-4 flex justify-end"><Button disabled={submit.isPending||!pendingPayload} onClick={()=>submitAttempt(true)} className="bg-sky-700">{submit.isPending?"Retrying…":"Retry submission"}</Button></div></section></div>}
    {paused&&<div className="fixed inset-0 z-[180] grid place-items-center bg-slate-950/85 text-white backdrop-blur-md"><div className="text-center"><h2 className="text-3xl font-bold">Test Paused — Resume Anytime</h2><p className="mt-2 text-sm text-slate-300">The countdown and question canvas are locked.</p><Button onClick={()=>setPaused(false)} className="mt-6 rounded-none bg-sky-700">Resume Test</Button></div></div>}
    {fullscreenLock&&<div className="fixed inset-0 z-[200] grid place-items-center bg-slate-950 text-white"><div className="text-center"><h2 className="text-2xl font-bold">Click to Resume Fullscreen</h2><Button onClick={()=>void enterFullscreen()} className="mt-5 rounded-none">Resume Fullscreen</Button></div></div>}
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-slate-400 px-3 py-2 text-white md:h-16 md:flex-nowrap md:gap-4 md:px-4" style={{backgroundColor:cbt?.header_bg||"#0c4a6e",color:cbt?.header_text||"#ffffff"}}>
      <div className="flex min-w-0 flex-1 items-center gap-2"><b className="min-w-0 truncate text-xs md:text-sm">{detail.data.test.title}</b><span className="shrink-0 border border-sky-300 px-2 py-1 text-[10px] md:text-xs">{activeSection}</span></div>
      <div className="flex items-center gap-1.5 text-[10px] md:gap-3 md:text-xs"><div className="hidden items-center gap-2 md:flex"><CandidatePhoto name={me?.name||"Candidate"}/><span><b>{me?.name||"Candidate"}</b><br/>C001 ? {me?.id||"KG2026XXXX"}</span></div><span className={`shrink-0 border px-2 py-1.5 font-mono md:px-3 md:text-base ${secondsLeft!==null&&secondsLeft<120?"animate-pulse border-rose-400 bg-rose-700":"border-sky-300"}`}>{rules?.timer_mode==="untimed"?"Untimed":`Time ${timeLabel(secondsLeft)}`}</span>{(rules?.sectional_timer_enabled||rules?.timer_mode==="sectional")&&<span className={`shrink-0 border px-2 py-1.5 font-mono ${sectionSeconds!==null&&sectionSeconds<120?"animate-pulse border-rose-400 bg-rose-700":"border-sky-300"}`}>Section {timeLabel(sectionSeconds)}</span>}{rules?.allow_pause_test!==false&&<button onClick={()=>setPaused((value)=>!value)} className="shrink-0 rounded-lg border border-sky-300 px-2.5 py-2">{paused?"Resume":"? Pause"}</button>}<button onClick={requestSubmit} className="shrink-0 rounded-lg bg-sky-600 px-3 py-2 font-black text-white">Submit</button></div>
    </header>
    <nav className="border-b border-slate-300 bg-slate-100 px-2 py-2">
      <div className="flex gap-2 overflow-x-auto whitespace-nowrap text-[10px] font-bold md:text-xs"><button onClick={()=>setInstructionsOpen(true)} className="rounded border bg-white px-3 py-2">SYMBOLS</button><button onClick={()=>setInstructionsOpen(true)} className="rounded border bg-white px-3 py-2">INSTRUCTIONS</button><button onClick={requestSubmit} className="rounded border bg-white px-3 py-2">OVERALL TEST SUMMARY</button><button onClick={()=>setPaperOpen(true)} className="rounded border bg-white px-3 py-2">QUESTION PAPER</button>{rules?.enable_onscreen_calculator&&<button onClick={()=>setCalculatorOpen(true)} className="rounded border bg-white px-3 py-2">CALCULATOR</button>}</div>
      <div className="mt-2 flex gap-2 overflow-x-auto whitespace-nowrap text-[10px] font-black md:text-xs">{sections.map((section,index)=>{const locked=sectionLock&&section!==activeSection;return <button key={section} disabled={locked} onClick={()=>switchSection(section)} className={`shrink-0 rounded border px-3 py-2 ${activeSection===section?"bg-sky-700 text-white":"bg-white"} ${locked?"opacity-60":""}`}>{section} {locked?"🔒":""} · {sectionQuestions[index]?.length||0}</button>;})}</div>
    </nav>
    <div className="grid h-[calc(100dvh-210px)] grid-cols-1 overflow-hidden md:h-[calc(100vh-8rem)] md:grid-cols-[minmax(0,1fr)_320px]">
      <main className="min-w-0 overflow-y-auto border-r border-slate-300 pb-2">{q&&<><div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-slate-50 px-3 py-2 text-[11px] md:px-4 md:text-sm"><b>Question No. {current+1}</b><span className="rounded bg-slate-200 px-2 py-1 font-bold">+{rules?.marks_correct??rules?.marks_per_q??2} / ?{rules?.marks_wrong??rules?.negative??0.5}</span><button type="button" aria-label="Report question" onClick={()=>setReportOpen(true)} className="rounded-full border border-rose-200 bg-white px-2.5 py-1 font-black text-rose-700">! Report</button><span className="hidden sm:inline">Question Time: {timeLabel(questionSeconds)}</span><div className="flex gap-1"><button onClick={()=>setLang("en")} className={`rounded border px-2 py-1 ${lang==="en"?"bg-sky-700 text-white":"bg-white"}`}>EN</button><button onClick={()=>setLang("hi")} className={`rounded border px-2 py-1 ${lang==="hi"?"bg-sky-700 text-white":"bg-white"}`}>???</button></div></div><div className={`grid ${q.passage_en||q.passage_hi?"lg:grid-cols-2":"grid-cols-1"} min-h-0`}>{(q.passage_en||q.passage_hi)&&<div className="overflow-y-auto border-b border-slate-300 bg-slate-50 p-4 text-sm leading-6 text-slate-900 lg:border-b-0 lg:border-r md:p-5">{lang==="hi"?(q.passage_hi||q.passage_en||""):(q.passage_en||"")}</div>}<div className="min-w-0 p-4 md:p-5"><p className="whitespace-pre-line break-words text-base leading-7 text-slate-950 md:text-[17px]">{lang==="hi"?(q.question_hi||q.question_en||q.question_text||""):(q.question_en||q.question_text||"")}</p>{lang==="en"&&q.statements?.map((statement,index)=><p key={index} className="mt-2 text-slate-950">{statement}</p>)}<div className="mt-5 space-y-3">{q.options.map((option,index)=><label key={option.key} className={`flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm text-slate-950 transition ${answers[q.id]===option.key?"border-sky-600 bg-sky-50 ring-1 ring-sky-600":"border-slate-300 bg-white hover:bg-slate-50"}`}><input type="radio" name={`q-${q.id}`} checked={answers[q.id]===option.key} onChange={()=>selectOption(option.key)} className="size-4 accent-sky-700"/><span className="font-black">({"ABCD"[index]})</span><span className="min-w-0 break-words">{lang==="hi"?(q.options_hi?.find((item)=>item.key===option.key)?.text||option.text):(q.options_en?.find((item)=>item.key===option.key)?.text||option.text)}</span></label>)}</div></div></div></>}</main>
      {isMobile&&paletteOpen&&<button aria-label="Close question palette drawer" onClick={()=>setPaletteOpen(false)} className="fixed inset-0 z-[280] bg-slate-950/55"/>}
      <aside className={`${isMobile?(paletteOpen?"fixed inset-y-0 right-0 z-[290] w-[min(92vw,360px)] shadow-2xl":"hidden"):"hidden md:block"} min-w-0 overflow-hidden bg-slate-50`}><div className="flex items-center justify-between border-b border-slate-300 bg-white p-3"><div><b>Question Palette</b><p className="text-[10px] text-slate-500">{questions.filter((question)=>answers[question.id]).length} of {questions.length} answered</p></div><button type="button" onClick={()=>setPaletteOpen(false)} aria-label="Close palette" className="rounded-full border p-2 md:hidden"><X className="size-4"/></button><button type="button" onClick={()=>setPaletteOpen((value)=>!value)} className="hidden rounded border p-2 md:block" aria-label="Toggle palette">{paletteOpen?<ChevronRight/>:<ChevronLeft/>}</button></div><div className="h-[calc(100%-58px)] overflow-y-auto"><div className="grid grid-cols-2 gap-2 p-3 text-[10px]">{[["Not Visited","not-visited",counts.notVisited],["Not Answered","not-answered",counts.notAnswered],["Answered","answered",counts.answered],["Marked","marked",counts.marked],["Answered & Marked","answered-marked",counts.answeredMarked]].map(([label,status,count])=><div key={String(status)} className="flex items-center gap-2"><StatusShape status={String(status)} number={Number(count)} active={false} onClick={()=>{}} theme={cbt}/><span>{label}</span></div>)}</div><div className="border-y border-slate-300 bg-sky-950 p-2 text-xs font-bold text-white">{activeSection} · Part Analysis</div><div className="overflow-x-auto border-b bg-white"><table className="w-full min-w-[510px] text-[10px]"><thead className="bg-slate-100"><tr><th className="p-2 text-left">Part</th><th className="p-2">Total</th><th className="p-2">Answered</th><th className="p-2">Not answered</th><th className="p-2">Marked</th><th className="p-2">Not visited</th></tr></thead><tbody>{sections.map((section)=>{const analysis=sectionCounts(section);return <tr key={section} className={section===activeSection?"bg-sky-50 font-bold":""}><td className="p-2">{section}</td><td className="p-2 text-center">{analysis.total}</td><td className="p-2 text-center">{analysis.answered+analysis.answeredMarked}</td><td className="p-2 text-center">{analysis.notAnswered}</td><td className="p-2 text-center">{analysis.marked+analysis.answeredMarked}</td><td className="p-2 text-center">{analysis.notVisited}</td></tr>;})}</tbody></table></div><div className="grid grid-cols-5 gap-3 p-3">{(sectionQuestions[sections.indexOf(activeSection)]||[]).map((question,index)=><StatusShape key={question.id} status={statusFor(question)} number={index+1} active={q?.id===question.id} onClick={()=>{jump(questions.findIndex((item)=>item.id===question.id));if(isMobile)setPaletteOpen(false);}} theme={cbt}/>)}</div><div className="space-y-1 border-t bg-white p-3 text-xs"><p>Answered <b className="float-right">{counts.answered+counts.answeredMarked}</b></p><p>Not Answered <b className="float-right">{counts.notAnswered}</b></p><p>Marked for Review <b className="float-right">{counts.marked+counts.answeredMarked}</b></p></div></div></aside>
    </div>
    <div className="fixed inset-x-0 bottom-0 z-[130] hidden h-16 items-center gap-2 border-t border-slate-400 bg-slate-100 px-3 text-xs font-bold md:flex"><Button onClick={moveBack} variant="outline" className="rounded-none"><ChevronLeft/> BACK</Button><Button onClick={moveNext} variant="outline" className="rounded-none">NEXT <ChevronRight/></Button><Button onClick={()=>saveNext(false)} className="rounded-none" style={{backgroundColor:cbt?.save_btn_color||"#15803d",color:"#fff"}}>SAVE & NEXT</Button><Button onClick={clear} variant="outline" className="rounded-none">CLEAR RESPONSE</Button><Button onClick={()=>saveNext(true)} className="rounded-none bg-amber-600">SAVE & MARK FOR REVIEW</Button><Button onClick={markNext} className="rounded-none bg-violet-700">MARK FOR REVIEW & NEXT</Button><Button onClick={requestSubmit} className="ml-auto rounded-none" style={{backgroundColor:cbt?.submit_btn_color||"#0284c7",color:"#fff"}}>SUBMIT</Button></div>
    <div className="fixed inset-x-0 bottom-0 z-[130] grid grid-cols-4 gap-1 border-t border-slate-300 bg-slate-100 p-1 pb-[env(safe-area-inset-bottom)] text-[10px] font-black md:hidden"><Button onClick={moveBack} variant="outline" className="h-10 px-1">? Back</Button><Button onClick={clear} variant="outline" className="h-10 px-1">Clear</Button><Button onClick={()=>saveNext(true)} className="h-10 bg-amber-600 px-1">Mark & Next</Button><Button onClick={()=>saveNext(false)} className="h-10 px-1" style={{backgroundColor:cbt?.save_btn_color||"#15803d",color:"#fff"}}>Save & Next</Button></div>
    {isMobile&&!paletteOpen&&<button type="button" onClick={()=>setPaletteOpen(true)} className="fixed bottom-16 right-3 z-[150] inline-flex items-center gap-2 rounded-full bg-sky-700 px-4 py-3 text-xs font-black text-white shadow-xl"><Menu className="size-4"/>Palette</button>}
    {instructionsOpen&&<div className="fixed inset-0 z-[100000] grid place-items-center bg-slate-950/80 p-4"><div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto bg-white p-6 text-slate-900"><div className="flex items-center justify-between"><h2 className="text-xl font-bold">Instructions & 5 NTA Symbol Legends</h2><button onClick={()=>setInstructionsOpen(false)} className="cursor-pointer border px-3 py-2">Close</button></div><ol className="mt-4 list-decimal space-y-2 pl-5 text-sm"><li>Timer auto-submits at zero.</li><li>Save & Next records answer.</li><li>Clear removes answer.</li><li>Mark for Review stores review status.</li><li>Answered & Marked is evaluated.</li><li>Negative marking is exact per table.</li><li>Use 1/2/3/4 or A/B/C/D to select; Enter moves next.</li></ol><div className="mt-5 grid gap-3">{["not-visited","not-answered","answered","marked","answered-marked"].map((status)=><div key={status} className="flex items-center gap-3"><StatusShape status={status} number={1} active={false} onClick={()=>{}} theme={cbt}/><span className="text-sm">{status==="not-visited"?"Grey square — Not Visited":status==="not-answered"?"Red down-polygon — Not Answered":status==="answered"?"Green up-polygon — Answered":status==="marked"?"Purple circle — Marked for Review":"Purple circle + green check — Answered & Marked for Review"}</span></div>)}</div></div></div>}
    {reportOpen&&<div className="fixed inset-0 z-[100002] grid place-items-center bg-slate-950/65 p-4"><div className="w-full max-w-md rounded-2xl bg-white p-5"><h2 className="font-heading text-xl font-black">Report question {current+1}</h2><textarea value={reportReason} onChange={(event)=>setReportReason(event.target.value)} minLength={3} maxLength={500} className="mt-3 min-h-24 w-full rounded-xl border p-3 text-sm" placeholder="Describe an issue with the question or options"/><div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={()=>setReportOpen(false)}>Cancel</Button><Button disabled={reportReason.trim().length<3||reportQuestion.isPending} onClick={()=>reportQuestion.mutate()}>Send report</Button></div></div></div>}
    {paperOpen&&<div className="fixed inset-0 z-[100000] grid place-items-center bg-slate-950/80 p-4"><div className="max-h-[85vh] w-full max-w-4xl overflow-y-auto bg-white p-6 text-slate-900"><div className="flex items-center justify-between"><h2 className="text-xl font-bold">Question Paper — {lang==="hi"?"Hindi":"English"}</h2><button onClick={()=>setPaperOpen(false)} className="cursor-pointer border px-3 py-2">Close</button></div>{questions.map((x,i)=><div key={x.id} className="border-b py-4 text-sm"><b>Q{i+1}. Marks +{rules?.marks_correct??rules?.marks_per_q??2} / -{rules?.marks_wrong??rules?.negative??0.5}</b>{(x.passage_en||x.passage_hi)&&<p className="mt-2 whitespace-pre-line text-[#0f172a]">{lang==="hi"?(x.passage_hi||x.passage_en||""):(x.passage_en||"")}</p>}<p className="mt-2 text-[#0f172a]">{lang==="hi"?(x.question_hi||x.question_en||x.question_text||""):(x.question_en||x.question_text||"")}</p><div className="mt-2 space-y-1">{x.options.map((o,index)=><p key={o.key}>({"ABCD"[index]}) {lang==="hi"?(x.options_hi?.find(y=>y.key===o.key)?.text||o.text):(x.options_en?.find(y=>y.key===o.key)?.text||o.text)}</p>)}</div></div>)}</div></div>}
    <Dialog open={calculatorOpen} onOpenChange={setCalculatorOpen}><DialogContent className="rounded-none" style={{marginLeft:calcPos.x,marginTop:calcPos.y}} onPointerMove={(e)=>{const d=calcDrag.current;if(!d)return;setCalcPos({x:d.x+(e.clientX-d.px),y:d.y+(e.clientY-d.py)});}} onPointerUp={()=>{calcDrag.current=null;}} onPointerCancel={()=>{calcDrag.current=null;}}><DialogHeader className="cursor-move touch-none" onPointerDown={(e)=>{calcDrag.current={x:calcPos.x,y:calcPos.y,px:e.clientX,py:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}}><DialogTitle>Calculator (drag header)</DialogTitle></DialogHeader><input value={calc} onChange={(e)=>setCalc(e.target.value)} className="h-12 w-full border px-3 font-mono"/><div className="mt-3 grid grid-cols-4 gap-2">{["sin(","cos(","tan(","sqrt(","log(","PI","(",")"].map((key)=><button key={key} onClick={()=>setCalc((v)=>v+calculatorToken(key))} className="border p-2 text-xs">{key}</button>)}{["7","8","9","/","4","5","6","*","1","2","3","-","0",".","=","+"].map((key)=><button key={key} onClick={()=>key==="="?setCalc(String(Function(`"use strict";return (${calc})`)())):setCalc((v)=>v+key)} className="border p-3">{key}</button>)}</div></DialogContent></Dialog>
    {submitModal&&<div className="fixed inset-0 z-[100001] grid place-items-center bg-slate-950/80 p-4"><div className="max-h-[85vh] w-full max-w-4xl overflow-y-auto bg-white p-6 text-slate-900"><h2 className="text-xl font-bold">Overall Test Summary</h2><table className="mt-4 w-full border-collapse text-xs"><thead><tr><th className="border p-2">Section</th><th className="border p-2">Total</th><th className="border p-2">Answered</th><th className="border p-2">Not Answered</th><th className="border p-2">Marked</th><th className="border p-2">Answered & Marked</th><th className="border p-2">Not Visited</th></tr></thead><tbody>{sections.map((s)=><tr key={s}><td className="border p-2">{s}</td>{(()=>{const c=sectionCounts(s);return <>{[c.total,c.answered,c.notAnswered,c.marked,c.answeredMarked,c.notVisited].map((n,i)=><td key={i} className="border p-2 text-center">{n}</td>)}</>})()}</tr>)}</tbody></table><p className="mt-5 font-bold">Are you sure you want to submit?</p><div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={()=>setSubmitModal(false)}>Cancel</Button><Button onClick={()=>{setSubmitModal(false);submitAttempt();}} className="rounded-none" style={{backgroundColor:cbt?.submit_btn_color||"#0284c7",color:"#fff"}}>Confirm &amp; Submit Test</Button></div></div></div>}
  </div>;
}
