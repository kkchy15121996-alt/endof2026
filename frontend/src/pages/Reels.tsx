import { useEffect, useMemo, useState } from "react";
import { Heart, MessageCircle, Bookmark, Share2, ExternalLink, Volume2, VolumeX } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { useMe } from "@/hooks/useMe";

interface Reel { id:string; title:string; summary:string; category:string; exam_tags:string[]; media_type:"youtube_short"|"mp4_url"; video_url:string; thumbnail_url:string; source_name:string; source_url:string; teacher_name:string; teacher_brand:string; teacher_logo_url:string; teacher_channel_url:string; likes_count:number; comments:{user_name:string;text:string}[]; shares_count:number; status:string }
function youtubeId(url:string){ const m=url.match(/(?:shorts\/|youtu\.be\/|v=)([A-Za-z0-9_-]{6,})/); return m?.[1] || ""; }
export default function Reels(){
  const {data:me}=useMe();
  const [category,setCategory]=useState("All");
  const [reels,setReels]=useState<Reel[]>([]);
  const [active,setActive]=useState(0);
  const [muted,setMuted]=useState(true);
  const [commentOpen,setCommentOpen]=useState(false);
  const [comment,setComment]=useState("");
  useEffect(()=>{void apiGet<Reel[]>(`/reels?category=${encodeURIComponent(category)}`).then(setReels);},[category]);
  const current=reels[active];
  const next=()=>setActive((i)=>Math.min(reels.length-1,i+1));
  const prev=()=>setActive((i)=>Math.max(0,i-1));
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="ArrowDown")next();if(e.key==="ArrowUp")prev();};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);});
  const like=async()=>{if(!me)return;await apiPost(`/reels/${current.id}/like`,{});setReels((r)=>r.map((x,i)=>i===active?{...x,likes_count:x.likes_count+1}:x));};
  const share=async()=>{await apiPost(`/reels/${current.id}/share`,{});const url=`${location.origin}/reels#${current.id}`;if(navigator.share)await navigator.share({title:current.title,text:current.summary,url});else await navigator.clipboard.writeText(url);}
  const sendComment=async()=>{if(!comment.trim())return;await apiPost(`/reels/${current.id}/comment`,{text:comment});setComment("");setCommentOpen(false);}
  const categories=["All","Current Affairs","Exam Alerts","Quick Tricks","Polity"];
  return <div className="fixed inset-0 z-[80] overflow-hidden bg-slate-950 text-white">
    <div className="absolute left-4 top-4 z-20 flex gap-2 overflow-x-auto">{categories.map((c)=><button key={c} onClick={()=>setCategory(c==="Quick Tricks"?"Maths/Reasoning Tricks":c)} className={`rounded-full px-3 py-1 text-xs font-bold ${category===c?"bg-indigo-500":"bg-white/10"}`}>{c}</button>)}</div>
    <div className="h-full snap-y snap-mandatory overflow-y-auto" onWheel={(e)=>e.deltaY>0?next():prev()}>
      {reels.map((reel,index)=><section key={reel.id} id={reel.id} className="relative h-screen snap-start">
        <div className="mx-auto h-full max-w-[430px] bg-black">
          {reel.media_type==="youtube_short" ? <iframe className="h-full w-full" src={`https://www.youtube.com/embed/${youtubeId(reel.video_url)}?autoplay=${index===active?1:0}&loop=1&playlist=${youtubeId(reel.video_url)}&rel=0&mute=${muted?1:0}`} allow="autoplay; encrypted-media" title={reel.title}/> : <video className="h-full w-full object-cover" src={reel.video_url} autoPlay={index===active} muted={muted} loop playsInline/>}
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/30"/>
          <div className="absolute bottom-6 left-4 right-20">
            <a href={reel.teacher_channel_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full bg-indigo-600/90 px-3 py-1 text-xs font-bold">{reel.teacher_name} · {reel.teacher_brand} <ExternalLink className="size-3"/></a>
            <h1 className="mt-3 text-xl font-black">{reel.title}</h1><p className="mt-1 text-sm text-slate-200">{reel.summary}</p>
            <a href={reel.source_url} target="_blank" rel="noreferrer" className="mt-3 inline-flex rounded-full bg-white/15 px-3 py-1 text-xs">Source: {reel.source_name} • Read Full News ↗</a>
          </div>
          <div className="absolute bottom-24 right-4 flex flex-col gap-5 text-center">
            <button onClick={()=>void like()}><Heart className="mx-auto size-7 fill-rose-500 text-rose-500"/><span className="text-xs">{reel.likes_count}</span></button>
            <button onClick={()=>setCommentOpen(true)}><MessageCircle className="mx-auto size-7"/><span className="text-xs">{reel.comments.length}</span></button>
            <button onClick={()=>void share()}><Share2 className="mx-auto size-7"/><span className="text-xs">{reel.shares_count}</span></button>
            <button onClick={()=>{void apiPost("/revision/mistakes",{question_ids:[reel.id]});}}><Bookmark className="mx-auto size-7"/></button>
            <button onClick={()=>setMuted((v)=>!v)}>{muted?<VolumeX className="mx-auto size-7"/>:<Volume2 className="mx-auto size-7"/>}</button>
          </div>
        </div>
      </section>)}
    </div>
    {commentOpen && current && <div className="fixed inset-y-0 right-0 z-30 w-full max-w-sm bg-white p-5 text-slate-900"><button onClick={()=>setCommentOpen(false)} className="text-sm font-bold">Close</button><h2 className="mt-4 font-heading text-xl">Comments</h2>{current.comments.map((c,i)=><div key={i} className="mt-3 border-b pb-2"><b>{c.user_name}</b><p className="text-sm">{c.text}</p></div>)}<div className="mt-4 flex gap-2"><input value={comment} onChange={(e)=>setComment(e.target.value)} className="h-10 flex-1 border px-3"/><button onClick={()=>void sendComment()} className="bg-indigo-600 px-3 text-white">Send</button></div></div>}
  </div>
}
