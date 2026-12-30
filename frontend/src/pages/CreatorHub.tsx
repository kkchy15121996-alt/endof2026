import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, BadgeCheck, BookOpen, ChevronDown, ChevronRight, CirclePlay, FileText, FolderTree, GraduationCap, LockKeyhole, Users, Youtube } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPut } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import AppShell from "@/components/AppShell";

type HubTest = { id:string; title:string; subject?:string; duration_mins?:number; question_ids?:string[]; question_count?:number; node_id?:string; creator_slug?:string };
type HubFolder = { id:string; name?:string; title?:string; subject?:string; slug?:string; parent_id?:string; node_type?:string; resource_type?:string; asset_url?:string; icon_url?:string; photo_url?:string; price_type?:string; price_inr?:number; test_id?:string };
type HubReel = { id:string; title:string; thumbnail_url?:string; video_url:string; media_type:string; category?:string };
type HubArticle = { id:string; title:string; subject?:string; summary?:string; content?:string; article_type?:string; source_url?:string; created_at?:string };
type CreatorStorefront = { creator:{slug:string;name:string;brand_name:string;bio:string;banner_url:string;avatar_url:string;channel_url:string;followers:number;following:boolean}; folders:HubFolder[]; subjects:{subject:string;folders:HubFolder[];tests:HubTest[]}[]; tests:HubTest[]; reels:HubReel[]; articles:HubArticle[]; playlists:{title:string;url:string}[] };
const tabs=["Folders & Tests","Reels & Shorts","Blog & Notes","Classes"] as const;

function FolderBranch({node,nodes,tests,open,onToggle}: {node:HubFolder;nodes:HubFolder[];tests:HubTest[];open:Set<string>;onToggle:(id:string)=>void}) {
  const children=nodes.filter(item=>item.parent_id===node.id);
  const linked=tests.filter(test=>test.node_id===node.id||test.id===node.test_id);
  const hasContent=children.length>0||linked.length>0||Boolean(node.asset_url);
  const title=node.name||node.title||node.subject||"Untitled folder";
  return <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <button type="button" onClick={()=>onToggle(node.id)} className="flex w-full min-w-0 items-center gap-3 p-3 text-left sm:p-4">
      {node.photo_url||node.icon_url?<img src={node.photo_url||node.icon_url} alt="" className="size-10 shrink-0 rounded-xl object-cover"/>:<span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><FolderTree className="size-5"/></span>}
      <span className="min-w-0 flex-1"><span className="block truncate font-bold text-slate-900">{title}</span><span className="mt-0.5 block truncate text-[11px] text-slate-500">{node.subject||node.node_type||"Study folder"} · {node.price_type==="paid"?`₹${node.price_inr||0}`:"Free"}</span></span>
      {hasContent?(open.has(node.id)?<ChevronDown className="size-4 shrink-0 text-slate-500"/>:<ChevronRight className="size-4 shrink-0 text-slate-500"/>):<span className="text-[10px] text-slate-400">Empty</span>}
    </button>
    {open.has(node.id)&&<div className="space-y-2 border-t border-slate-100 bg-slate-50/70 p-3 sm:p-4">
      {node.asset_url&&<a href={node.asset_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-xl border bg-white p-3 text-sm font-semibold text-indigo-700"><FileText className="size-4"/>{node.resource_type==="video"?"Open video class":node.resource_type==="pdf"?"Open PDF / notes":"Open learning resource"}<ArrowUpRight className="ml-auto size-4"/></a>}
      {linked.map(test=><div key={test.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><GraduationCap className="size-5"/></span><div className="min-w-0 flex-1"><b className="block truncate text-sm">{test.title}</b><p className="mt-1 text-[11px] text-slate-500">{test.question_count??test.question_ids?.length??0} questions · {test.duration_mins??5} min · Full-screen CBT</p></div><Link to={`/test-series/${test.id}`} className="rounded-full bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white">Start test →</Link></div>)}
      {children.map(child=><FolderBranch key={child.id} node={child} nodes={nodes} tests={tests} open={open} onToggle={onToggle}/>)}
      {!children.length&&!linked.length&&!node.asset_url&&<p className="p-2 text-xs text-slate-500">Add a test, PDF or lecture from the creator studio.</p>}
    </div>}
  </article>;
}

export default function CreatorHub() {
  const {slug=""}=useParams();
  const {data:me}=useMe();
  const queryClient=useQueryClient();
  const [tab,setTab]=useState<(typeof tabs)[number]>(tabs[0]);
  const [open,setOpen]=useState<Set<string>>(()=>new Set());
  const query=useQuery({queryKey:["creator-storefront",slug],queryFn:()=>apiGet<CreatorStorefront>(`/creators/${encodeURIComponent(slug)}/storefront`),refetchInterval:10_000});
  const follow=useMutation({mutationFn:(following:boolean)=>apiPut(`/creators/${encodeURIComponent(slug)}/follow`,{following}),onSuccess:()=>{void queryClient.invalidateQueries({queryKey:["creator-storefront",slug]})},onError:()=>toast.error("Could not update creator follow")});
  if(query.isLoading)return <AppShell><div className="mx-auto max-w-6xl p-8 text-slate-500">Loading Creator Hub…</div></AppShell>;
  if(query.error||!query.data)return <AppShell><div className="mx-auto max-w-4xl p-8"><h1 className="font-heading text-3xl font-black">Creator not found</h1><p className="mt-2 text-slate-500">This Creator Hub may not be published yet.</p><Link to="/reels" className="mt-5 inline-flex rounded-full bg-indigo-600 px-4 py-2 text-sm font-bold text-white">Back to Reels</Link></div></AppShell>;
  const data=query.data; const creator=data.creator; const folders=data.folders||[];
  const rootFolders=folders.filter(item=>!item.parent_id);
  const toggle=(id:string)=>setOpen(current=>{const next=new Set(current);if(next.has(id))next.delete(id);else next.add(id);return next});
  return <AppShell><main className="mx-auto min-h-[80vh] max-w-6xl space-y-5 px-4 py-6 md:px-8">
    <header className="overflow-hidden rounded-[2rem] border border-slate-200/80 bg-white shadow-[0_16px_60px_-35px_rgba(15,23,42,.45)]">
      <div className="relative h-36 overflow-hidden bg-gradient-to-br from-indigo-950 via-sky-800 to-cyan-500 md:h-52">{creator.banner_url&&<img src={creator.banner_url} alt="" className="h-full w-full object-cover"/>}<div className="absolute inset-0 bg-gradient-to-r from-black/20 to-transparent"/></div>
      <div className="p-4 sm:p-6 md:p-7">
        <div className="flex min-w-0 flex-wrap items-center gap-3 sm:gap-4">
          <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl border-2 border-white bg-indigo-100 text-2xl font-black text-indigo-800 shadow-md sm:size-20">{creator.avatar_url?<img src={creator.avatar_url} alt="" className="h-full w-full object-cover"/>:(creator.name||"C").slice(0,1)}</div>
          <div className="min-w-0 flex-1"><h1 className="flex flex-wrap items-center gap-1.5 font-heading text-xl font-bold text-slate-900 sm:text-2xl">{creator.name}<BadgeCheck className="size-5 shrink-0 text-sky-600"/></h1><p className="mt-1 truncate text-sm font-medium text-slate-600">{creator.brand_name}</p><p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 sm:text-sm">{creator.bio}</p></div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"><Users className="size-3.5"/>{creator.followers.toLocaleString()} followers</span>
          <button type="button" disabled={follow.isPending} onClick={()=>{if(!me){toast.message("Sign in to follow this creator");return}follow.mutate(!creator.following)}} className={`rounded-full px-4 py-2 text-xs font-bold transition ${creator.following?"border border-slate-200 bg-white text-slate-800":"bg-indigo-600 text-white shadow-sm shadow-indigo-200"}`}>{follow.isPending?"Saving…":creator.following?"Following":"Follow"}</button>
          {creator.channel_url&&<a href={creator.channel_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"><Youtube className="size-4 text-rose-600"/>YouTube <ArrowUpRight className="size-3.5"/></a>}
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-2 text-[10px] font-bold text-emerald-700"><span className="size-1.5 animate-pulse rounded-full bg-emerald-500"/>Live • Synced</span>
        </div>
      </div>
    </header>
    <nav className="flex max-w-full gap-1.5 overflow-x-auto whitespace-nowrap rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{tabs.map(item=><button type="button" key={item} onClick={()=>setTab(item)} className={`shrink-0 rounded-xl px-3 py-2.5 text-xs font-bold transition sm:px-4 sm:text-sm ${tab===item?"bg-slate-950 text-white":"text-slate-600 hover:bg-slate-100"}`}>{item}</button>)}</nav>
    {tab===tabs[0]&&<section className="space-y-3">{rootFolders.map(node=><FolderBranch key={node.id} node={node} nodes={folders} tests={data.tests||[]} open={open} onToggle={toggle}/>)}{!rootFolders.length&&<p className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">Subject folders are being prepared for this creator.</p>}</section>}
    {tab===tabs[1]&&<section><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="font-heading text-xl font-black">Reels & Shorts</h2><Link to={`/reels?creator=${encodeURIComponent(creator.slug)}`} className="rounded-full border bg-white px-3 py-2 text-xs font-bold">Watch creator feed ↗</Link></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{data.reels.map(reel=><Link key={reel.id} to={`/reels?creator=${encodeURIComponent(creator.slug)}#${reel.id}`} className="group relative aspect-[9/16] overflow-hidden rounded-2xl bg-slate-950"><img src={reel.thumbnail_url||""} alt="" className="h-full w-full object-cover transition group-hover:scale-105"/><div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent"/><p className="absolute bottom-3 left-3 right-3 line-clamp-2 text-sm font-bold text-white"><CirclePlay className="mr-1 inline size-4"/>{reel.title}</p></Link>)}</div>{!data.reels.length&&<p className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">No public reels yet.</p>}</section>}
    {tab===tabs[2]&&<section className="grid gap-3 md:grid-cols-2">{data.articles.map(article=><article key={article.id} className="rounded-2xl border bg-white p-5"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-indigo-700"><FileText className="size-4"/>{article.subject||article.article_type||"Study Notes"}</div><h2 className="mt-2 font-heading text-xl font-bold">{article.title}</h2>{article.summary&&<p className="mt-2 text-sm text-slate-600">{article.summary}</p>}<div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{article.content}</div>{article.source_url&&<a href={article.source_url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center text-xs font-bold text-indigo-700">Reference ↗</a>}</article>)}{!data.articles.length&&<p className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">No articles published yet.</p>}</section>}
    {tab===tabs[3]&&<section className="grid gap-3 md:grid-cols-2">{data.playlists.map((playlist,index)=><a key={`${playlist.url}-${index}`} href={playlist.url} target="_blank" rel="noreferrer" className="flex items-center gap-4 rounded-2xl border bg-white p-5 hover:border-rose-300"><span className="grid size-12 place-items-center rounded-xl bg-rose-50 text-rose-600"><Youtube className="size-6"/></span><span className="min-w-0 flex-1 truncate font-bold">{playlist.title}</span><ArrowUpRight className="size-4 shrink-0"/></a>)}{!data.playlists.length&&<p className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500"><BookOpen className="mx-auto mb-2 size-6"/>Video classes will appear when the creator adds a public channel or playlist.</p>}</section>}
  </main></AppShell>;
}
