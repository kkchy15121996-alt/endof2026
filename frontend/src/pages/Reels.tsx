import { useEffect, useMemo, useRef, useState } from "react";
import { Heart, MessageCircle, Bookmark, Share2, ExternalLink, Volume2, VolumeX, UserPlus, BrainCircuit } from "lucide-react";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import { useNavigate } from "react-router-dom";

interface Reel { id:string; title:string; summary:string; category:string; exam_tags:string[]; media_type:"youtube_short"|"mp4_url"; video_url:string; thumbnail_url:string; source_name:string; source_url:string; teacher_name:string; teacher_brand:string; teacher_logo_url:string; teacher_channel_url:string; likes_count:number; comments:{user_name:string;text:string;teacher_reply?:string;teacher_reply_badge?:string}[]; shares_count:number; status:string }
function youtubeId(url:string){ const m=url.match(/(?:shorts\/|youtu\.be\/|v=)([A-Za-z0-9_-]{6,})/); return m?.[1] || ""; }
const FALLBACK_REELS: Reel[] = [
  {id:"fallback-pib",title:"PIB Exam Alert: official notice check",summary:"Open the exact official notice before planning your next mock or application.",category:"Exam Alerts",exam_tags:["SSC","UPSC"],media_type:"youtube_short",video_url:"https://www.youtube.com/@PIBIndia",thumbnail_url:"https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=700",source_name:"PIB India",source_url:"https://pib.gov.in",teacher_name:"KapaGlobal Desk",teacher_brand:"KapaGlobal Exam News",teacher_logo_url:"",teacher_channel_url:"https://www.youtube.com/@PIBIndia",likes_count:0,comments:[],shares_count:0,status:"approved"},
  {id:"fallback-upsc",title:"UPSC CSE: official syllabus map",summary:"Use the official syllabus as the first source of truth for every chapter.",category:"Current Affairs",exam_tags:["UPSC"],media_type:"youtube_short",video_url:"https://www.youtube.com/@UPSCOfficial",thumbnail_url:"https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=700",source_name:"UPSC",source_url:"https://upsc.gov.in",teacher_name:"Sharma Sir",teacher_brand:"GS by Sharma Sir",teacher_logo_url:"",teacher_channel_url:"https://www.youtube.com/@UPSCOfficial",likes_count:0,comments:[],shares_count:0,status:"approved"},
  {id:"fallback-nta",title:"NTA: official exam schedule check",summary:"Verify every date on the exact NTA notice before you lock your study plan.",category:"Exam Alerts",exam_tags:["NTA","CUET","JEE Main","NEET"],media_type:"youtube_short",video_url:"https://www.youtube.com/@NTAOfficial",thumbnail_url:"https://images.unsplash.com/photo-1523050854058-8df90110c9f1?w=700",source_name:"NTA",source_url:"https://www.nta.ac.in",teacher_name:"KapaGlobal Desk",teacher_brand:"NTA Exam Updates",teacher_logo_url:"",teacher_channel_url:"https://www.youtube.com/@NTAOfficial",likes_count:0,comments:[],shares_count:0,status:"approved"},
  {id:"fallback-ssc",title:"SSC: 3-second reasoning elimination",summary:"Eliminate the two weakest options first, then verify the remaining pair.",category:"Maths/Reasoning Tricks",exam_tags:["SSC","Railways"],media_type:"youtube_short",video_url:"https://www.youtube.com/@SSCOfficial",thumbnail_url:"https://images.unsplash.com/photo-1509228468518-180dd4864904?w=700",source_name:"SSC",source_url:"https://ssc.gov.in",teacher_name:"Ravi Sir",teacher_brand:"Reasoning Rush",teacher_logo_url:"",teacher_channel_url:"https://www.youtube.com/@SSCOfficial",likes_count:0,comments:[],shares_count:0,status:"approved"},
  {id:"fallback-ibps",title:"IBPS: banking awareness 60-second recap",summary:"Link the banking term to the exact exam-use case, not just a definition.",category:"Polity & Economy",exam_tags:["Banking","IBPS"],media_type:"youtube_short",video_url:"https://www.youtube.com/@IBPSOfficial",thumbnail_url:"https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=700",source_name:"IBPS",source_url:"https://www.ibps.in",teacher_name:"Neha Ma'am",teacher_brand:"Banking by Neha",teacher_logo_url:"",teacher_channel_url:"https://www.youtube.com/@IBPSOfficial",likes_count:0,comments:[],shares_count:0,status:"approved"},
  {id:"fallback-rrb",title:"RRB NTPC: official update & prep angle",summary:"Open the official RRB notice, then map the update to your remaining mock plan.",category:"Exam Alerts",exam_tags:["Railways","RRB NTPC"],media_type:"youtube_short",video_url:"https://www.youtube.com/@RRBOfficial",thumbnail_url:"https://images.unsplash.com/photo-1474487548417-781cb71495f3?w=700",source_name:"RRB",source_url:"https://www.rrbcdg.gov.in",teacher_name:"KapaGlobal Desk",teacher_brand:"Railway Exam Updates",teacher_logo_url:"",teacher_channel_url:"https://www.youtube.com/@RRBOfficial",likes_count:0,comments:[],shares_count:0,status:"approved"},
];
export default function Reels(){
  const {data:me}=useMe();
  const navigate=useNavigate();
  const [category,setCategory]=useState("All");
  const [reels,setReels]=useState<Reel[]>([]);
  const [active,setActive]=useState(0);
  const [muted,setMuted]=useState(true);
  const [commentOpen,setCommentOpen]=useState(false);
  const [comment,setComment]=useState("");
  const touchStart=useRef(0);
  const [followed,setFollowed]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem("kapaglobal-followed-teachers")||"[]")}catch{return []}});
  useEffect(()=>{if(!me)return;void apiGet<{followed_teachers:string[]}>("/user/followed-teachers").then((d)=>setFollowed(d.followed_teachers)).catch(()=>undefined)},[me]);
  const follow=async()=>{if(!current)return;const next=followed.includes(current.teacher_name)?followed.filter((x)=>x!==current.teacher_name):[...followed,current.teacher_name];setFollowed(next);localStorage.setItem("kapaglobal-followed-teachers",JSON.stringify(next));if(me)await apiPut("/user/followed-teachers",{followed_teachers:next}).catch(()=>undefined);}
  useEffect(()=>{void apiGet<Reel[]>(`/reels?category=${encodeURIComponent(category)}`).then((data)=>setReels(data.length?data:FALLBACK_REELS.filter((r)=>category==="All"||r.category===category))).catch(()=>setReels(FALLBACK_REELS.filter((r)=>category==="All"||r.category===category)));},[category]);
  const current=reels[active];
  const next=()=>setActive((i)=>Math.min(reels.length-1,i+1));
  const prev=()=>setActive((i)=>Math.max(0,i-1));
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="ArrowDown")next();if(e.key==="ArrowUp")prev();};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);});
  const like=async()=>{if(!me)return;await apiPost(`/reels/${current.id}/like`,{});setReels((r)=>r.map((x,i)=>i===active?{...x,likes_count:x.likes_count+1}:x));};
  const share=async()=>{await apiPost(`/reels/${current.id}/share`,{});const url=`${location.origin}/reels#${current.id}`;if(navigator.share)await navigator.share({title:current.title,text:current.summary,url});else await navigator.clipboard.writeText(url);}
  const sendComment=async()=>{if(!comment.trim()||!current)return;await apiPost(`/reels/${current.id}/comment`,{text:comment});setComment("");setCommentOpen(false);}
  const quiz=async()=>{if(!current)return;try{const data=await apiPost<{test_id:string}>(`/reels/${current.id}/quiz`,{});navigate(`/test-series/${data.test_id}`);}catch{navigate("/test-series");}}
  const categories=["All","Current Affairs","Exam Alerts","Quick Tricks","Polity"];
  return <div className="fixed inset-0 z-[80] overflow-hidden bg-slate-950 text-white">
    <div className="absolute left-4 top-4 z-20 flex gap-2 overflow-x-auto">{categories.map((c)=><button key={c} onClick={()=>setCategory(c==="Quick Tricks"?"Maths/Reasoning Tricks":c)} className={`rounded-full px-3 py-1 text-xs font-bold ${category===c?"bg-indigo-500":"bg-white/10"}`}>{c}</button>)}</div>
    <div className="h-full snap-y snap-mandatory overflow-y-auto" onWheel={(e)=>e.deltaY>0?next():prev()} onTouchStart={(e)=>touchStart.current=e.touches[0].clientY} onTouchEnd={(e)=>{const delta=touchStart.current-e.changedTouches[0].clientY;if(Math.abs(delta)>45)delta>0?next():prev();}}>
      {reels.map((reel,index)=><section key={reel.id} id={reel.id} className="relative h-screen snap-start">
        <div className="mx-auto h-full max-w-[430px] bg-black">
          {reel.media_type==="youtube_short" && youtubeId(reel.video_url) ? <iframe className="h-full w-full" src={`https://www.youtube.com/embed/${youtubeId(reel.video_url)}?autoplay=${index===active?1:0}&mute=${muted?1:0}&loop=1&playlist=${youtubeId(reel.video_url)}&controls=1&rel=0`} allow="autoplay; encrypted-media" title={reel.title}/> : reel.media_type==="mp4_url" ? <video className="h-full w-full object-cover" src={reel.video_url} autoPlay={index===active} muted={muted} loop playsInline/> : <div className="relative h-full"><img src={reel.thumbnail_url} alt="" className="h-full w-full object-cover"/><a href={reel.teacher_channel_url} target="_blank" rel="noreferrer" className="absolute inset-x-10 top-1/2 rounded-full bg-indigo-600 px-5 py-3 text-center text-sm font-bold">Open Official Channel / Video ↗</a></div>}
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/30"/>
          <div className="absolute bottom-6 left-4 right-20">
            <div className="flex items-center gap-2"><div className="flex size-10 items-center justify-center rounded-full bg-indigo-600 font-black">{reel.teacher_logo_url?<img src={reel.teacher_logo_url} alt="" className="size-full rounded-full object-cover"/>:reel.teacher_name.slice(0,1)}</div><div><b>{reel.teacher_name}</b><p className="text-xs text-sky-200">{reel.teacher_brand}</p></div><button onClick={()=>void follow()} className="ml-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">{followed.includes(reel.teacher_name)?"Following":"Follow / Connect"}</button><a href={reel.teacher_channel_url} target="_blank" rel="noreferrer" className="rounded-full bg-indigo-600/90 px-3 py-1 text-xs font-bold">Visit Channel / Batch ↗</a></div>
            <h1 className="mt-3 text-xl font-black">{reel.title}</h1><p className="mt-1 text-sm text-slate-200">{reel.summary}</p>
            <a href={reel.source_url} target="_blank" rel="noreferrer" className="mt-3 inline-flex rounded-full bg-white/15 px-3 py-1 text-xs">Source: {reel.source_name} • Read Full News ↗</a>
          </div>
          <div className="absolute bottom-24 right-4 flex flex-col gap-5 text-center">
            <button onClick={()=>void like()}><Heart className="mx-auto size-7 fill-rose-500 text-rose-500"/><span className="text-xs">{reel.likes_count}</span></button>
            <button onClick={()=>setCommentOpen(true)}><MessageCircle className="mx-auto size-7"/><span className="text-xs">{reel.comments.length}</span></button>
            <button onClick={()=>void share()}><Share2 className="mx-auto size-7"/><span className="text-xs">{reel.shares_count}</span></button>
            <button onClick={()=>void quiz()}><BrainCircuit className="mx-auto size-7"/><span className="text-[10px]">5-Q Quiz</span></button>
            <button onClick={()=>{void apiPost("/revision/mistakes",{question_ids:[reel.id]});}}><Bookmark className="mx-auto size-7"/></button>
            <button onClick={()=>setMuted((v)=>!v)}>{muted?<VolumeX className="mx-auto size-7"/>:<Volume2 className="mx-auto size-7"/>}</button>
          </div>
        </div>
      </section>)}
    </div>
    {commentOpen && current && <div className="fixed inset-y-0 right-0 z-30 w-full max-w-sm bg-white p-5 text-slate-900"><button onClick={()=>setCommentOpen(false)} className="text-sm font-bold">Close</button><h2 className="mt-4 font-heading text-xl">Ask Teacher / Doubt Comment</h2>{current.comments.map((c,i)=><div key={i} className="mt-3 border-b pb-2"><b>{c.user_name}</b><p className="text-sm">{c.text}</p>{c.teacher_reply && <p className="mt-1 rounded-lg bg-emerald-50 p-2 text-sm"><b className="text-emerald-700">{c.teacher_reply_badge || "Teacher Reply"}:</b> {c.teacher_reply}</p>}</div>)}<div className="mt-4 flex gap-2"><input value={comment} onChange={(e)=>setComment(e.target.value)} placeholder="Ask your exam doubt..." className="h-10 flex-1 border px-3"/><button onClick={()=>void sendComment()} className="bg-indigo-600 px-3 text-white">Send</button></div></div>}
  </div>
}
