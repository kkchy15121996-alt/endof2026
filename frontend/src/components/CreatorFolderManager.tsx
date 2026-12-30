import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { toast } from "sonner";
import { FilePlus2, FolderPlus, Pencil, Trash2 } from "lucide-react";

type CreatorNode = { id:string; name:string; title?:string; parent_id?:string; subject?:string; node_type:string; resource_type?:string; asset_url?:string; icon_url?:string; photo_url?:string; price_type?:string; price_inr?:number; test_id?:string };
type Props = { mode:"partner"|"admin"; initialSlug?:string; canCreate?:boolean; canEdit?:boolean; canDelete?:boolean };
const kinds = [["folder","Folder"],["subfolder","Sub-folder"],["subject","Subject"],["cbt_test","CBT Test"],["pdf","PDF / Notes"],["video","Video Lecture"]] as const;

export default function CreatorFolderManager({mode,initialSlug="kapaglobal-desk",canCreate=true,canEdit=true,canDelete=true}:Props) {
  const qc=useQueryClient();
  const [slug,setSlug]=useState(initialSlug);
  const [editing,setEditing]=useState<string>("");
  const [draft,setDraft]=useState({name:"",parent_id:"",subject:"",node_type:"folder",asset_url:"",icon_url:"",photo_url:"",price_type:"free",price_inr:"0",questions_json:""});
  const base=mode==="partner"?"/partner/folders":"/admin/creator-folders";
  const query=useQuery({queryKey:["creator-folders",mode,slug],queryFn:()=>apiGet<{folders:CreatorNode[]}>(mode==="partner"?base:`${base}?creator_slug=${encodeURIComponent(slug)}`),refetchInterval:10_000});
  const nodes=query.data?.folders??[];
  const ordered=useMemo(()=>{const out:{node:CreatorNode;depth:number}[]=[];const visit=(parent:string,depth:number,seen:Set<string>)=>{for(const node of nodes.filter(n=>(n.parent_id||"")===parent)){if(seen.has(node.id))continue;out.push({node,depth});const next=new Set(seen);next.add(node.id);visit(node.id,depth+1,next)}};visit("",0,new Set());for(const node of nodes)if(!out.some(x=>x.node.id===node.id))out.push({node,depth:0});return out},[nodes]);
  const refresh=()=>qc.invalidateQueries({queryKey:["creator-folders",mode,slug]});
  const save=useMutation({mutationFn:()=>{const body={...draft,creator_slug:slug,resource_type:draft.node_type==="cbt_test"?"cbt_test":draft.node_type==="pdf"?"pdf":draft.node_type==="video"?"video":"folder",node_type:["folder","subfolder","subject"].includes(draft.node_type)?draft.node_type:"resource",price_inr:Number(draft.price_inr)||0,questions:draft.node_type==="cbt_test"&&draft.questions_json.trim()?JSON.parse(draft.questions_json):undefined};return editing?apiPut(`${base}/${editing}`,body):apiPost(base,body)},onSuccess:()=>{toast.success(editing?"Creator folder updated":"Creator content added");setEditing("");setDraft({name:"",parent_id:"",subject:"",node_type:"folder",asset_url:"",icon_url:"",photo_url:"",price_type:"free",price_inr:"0",questions_json:""});void refresh();},onError:(e)=>toast.error(e instanceof Error?e.message:"Could not save creator folder")});
  const remove=useMutation({mutationFn:(id:string)=>apiDelete(`${base}/${id}${mode==="admin"?`?creator_slug=${encodeURIComponent(slug)}`:""}`),onSuccess:()=>{toast.success("Folder and nested items removed");void refresh()},onError:()=>toast.error("Could not delete creator folder")});
  const beginEdit=(node:CreatorNode)=>{setEditing(node.id);setDraft({name:node.name||node.title||"",parent_id:node.parent_id||"",subject:node.subject||"",node_type:node.resource_type==="cbt_test"?"cbt_test":node.resource_type==="pdf"?"pdf":node.resource_type==="video"?"video":node.node_type||"folder",asset_url:node.asset_url||"",icon_url:node.icon_url||"",photo_url:node.photo_url||"",price_type:node.price_type||"free",price_inr:String(node.price_inr||0),questions_json:""})};
  const field="h-10 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";
  return <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-heading text-xl font-black">Folder-to-folder content manager</h2><p className="mt-1 text-xs text-slate-500">Create nested subjects, CBT practice, notes and video links. Updates publish to the Creator Hub.</p></div><span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[10px] font-bold text-emerald-700"><span className="size-1.5 animate-pulse rounded-full bg-emerald-500"/>Live • 10s sync</span></div>
    {mode==="admin"&&<label className="mt-4 block max-w-sm text-[11px] font-bold uppercase tracking-wide text-slate-500">Creator slug<input className={`${field} mt-1 w-full normal-case tracking-normal`} value={slug} onChange={e=>setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g,""))}/></label>}
    {(mode==="admin"||canCreate||canEdit)&&<form className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" onSubmit={e=>{e.preventDefault();if(editing?canEdit:canCreate)save.mutate()}}>
      <input required className={field} placeholder="Folder / content title" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/>
      <select className={field} value={draft.node_type} onChange={e=>setDraft({...draft,node_type:e.target.value})}>{kinds.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
      <select className={field} value={draft.parent_id} onChange={e=>setDraft({...draft,parent_id:e.target.value})}><option value="">Top level</option>{ordered.filter(x=>x.node.node_type!=="resource").map(({node,depth})=><option key={node.id} value={node.id}>{"　".repeat(Math.min(depth,5))}{node.name}</option>)}</select>
      <input className={field} placeholder="Subject (optional)" value={draft.subject} onChange={e=>setDraft({...draft,subject:e.target.value})}/>
      <input className={field} placeholder="PDF / video URL (optional)" value={draft.asset_url} onChange={e=>setDraft({...draft,asset_url:e.target.value})}/>
      <input className={field} placeholder="Icon image URL" value={draft.icon_url} onChange={e=>setDraft({...draft,icon_url:e.target.value})}/>
      <input className={field} placeholder="Cover photo URL" value={draft.photo_url} onChange={e=>setDraft({...draft,photo_url:e.target.value})}/>
      <div className="flex gap-2"><select className={`${field} flex-1`} value={draft.price_type} onChange={e=>setDraft({...draft,price_type:e.target.value})}><option value="free">Free</option><option value="paid">Paid ₹</option></select>{draft.price_type==="paid"&&<input type="number" min="0" className={`${field} w-24`} value={draft.price_inr} onChange={e=>setDraft({...draft,price_inr:e.target.value})}/>}</div>
      {draft.node_type==="cbt_test"&&<textarea className="min-h-24 rounded-xl border border-slate-200 p-3 text-xs sm:col-span-2 lg:col-span-4" value={draft.questions_json} onChange={e=>setDraft({...draft,questions_json:e.target.value})} placeholder={'Optional question JSON; leave blank for a ready five-question bilingual sample. Example: [{"question_en":"...","question_hi":"...","answer_key":"A","options_en":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}]}]'}/>}
      <div className="flex gap-2 sm:col-span-2 lg:col-span-4">{(mode==="admin"||(editing?canEdit:canCreate))&&<button type="submit" disabled={save.isPending||!draft.name.trim()} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{draft.node_type==="folder"||draft.node_type==="subfolder"||draft.node_type==="subject"?<FolderPlus className="size-4"/>:<FilePlus2 className="size-4"/>}{save.isPending?"Saving…":editing?"Save changes":"Add to Creator Hub"}</button>}{editing&&<button type="button" onClick={()=>{setEditing("");setDraft({name:"",parent_id:"",subject:"",node_type:"folder",asset_url:"",icon_url:"",photo_url:"",price_type:"free",price_inr:"0",questions_json:""})}} className="rounded-xl border px-4 py-2.5 text-sm font-semibold">Cancel edit</button>}</div>
    </form>}
    <div className="mt-5 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
      {query.isLoading&&<p className="p-4 text-sm text-slate-500">Loading creator content…</p>}
      {ordered.map(({node,depth})=><div key={node.id} className="flex min-w-0 items-center gap-2 p-3" style={{paddingLeft:`${12+Math.min(depth,6)*14}px`}}>
        <span className="size-2 shrink-0 rounded-full bg-indigo-400"/>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{node.name||node.title}</p><p className="truncate text-[10px] text-slate-500">{node.node_type} · {node.subject||"General"} · {node.price_type==="paid"?`₹${node.price_inr||0}`:"Free"}{node.asset_url?` · ${node.asset_url}`:""}</p></div>
        {(mode==="admin"||canEdit)&&<button type="button" onClick={()=>beginEdit(node)} aria-label={`Edit ${node.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Pencil className="size-4"/></button>}
        {(mode==="admin"||canDelete)&&<button type="button" onClick={()=>{if(window.confirm(`Delete ${node.name} and its nested folders?`))remove.mutate(node.id)}} aria-label={`Delete ${node.name}`} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 className="size-4"/></button>}
      </div>)}
      {!query.isLoading&&!ordered.length&&<p className="p-4 text-sm text-slate-500">No creator items yet.</p>}
    </div>
  </section>;
}
