import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Archive, Check, Copy, Eye, Flag, Pencil, Plus, RefreshCw, RotateCcw, Send, Star, Trash2, X, XCircle } from "lucide-react";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import type { Board, BoardPost, KV, NotifCategory, NotifLink, NotifOverview, NotifSettings, NotifSource, SyncLog, VacancyRow } from "@/lib/types";
import { errDetail } from "@/lib/checkout";
import { STATUSES, StatusChip } from "@/pages/Desk";
import RichText from "@/components/RichText";
import { UploadButton } from "@/components/Media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const card = "rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm";
const LINK_TYPES = ["Apply Online", "Download Official Notification", "Official Website", "Download Admit Card", "Check Result", "Download Answer Key",
  "Download Syllabus", "Download Exam Date", "Download Merit List", "Download Application Form", "Other Important Links"];
const DOC_KINDS = ["Official Notification", "Admit Card", "Syllabus", "Other"];
const STATES = ["all", "draft", "published", "scheduled", "pending", "rejected", "archived", "trash"];
type Post = BoardPost;

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => ["admin-notif", "notifications", "desk", "notification", "boards"].includes(String(q.queryKey[0])) });
}

const Lbl = ({ t, children }: { t: string; children: React.ReactNode }) => (
  <label className="block space-y-1"><span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t}</span>{children}</label>
);

function KVEditor({ rows, onChange, testid }: { rows: KV[]; onChange: (r: KV[]) => void; testid: string }) {
  return (
    <div className="space-y-2" data-testid={testid}>
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          <Input placeholder="Label" value={r.label} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
          <Input placeholder="Value" value={r.value} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
          <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="text-rose-500"><X className="size-4" /></button>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...rows, { label: "", value: "" }])}><Plus className="size-4" /> Row</Button>
    </div>
  );
}

function LinksEditor({ links, onChange }: { links: NotifLink[]; onChange: (l: NotifLink[]) => void }) {
  const sorted = [...links].sort((a, b) => a.order - b.order);
  const commit = (l: NotifLink[]) => onChange(l.map((x, i) => ({ ...x, order: i })));
  const upd = (i: number, patch: Partial<NotifLink>) => commit(sorted.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) => { const n = [...sorted]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); commit(n); };
  return (
    <div className="space-y-3" data-testid="links-editor">
      {sorted.map((l, i) => (
        <div key={l.id} className={`space-y-2 rounded-xl border p-3 ${l.active && l.visible ? "border-slate-200" : "border-dashed border-slate-300 bg-slate-50 opacity-80"}`} data-testid={`link-row-${i}`}>
          <div className="flex flex-wrap gap-2">
            <select value={l.type} onChange={(e) => upd(i, { type: e.target.value })} className="h-9 rounded-lg border border-slate-200 px-2 text-sm">{LINK_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
            <Input data-testid={`link-title-${i}`} className="min-w-[160px] flex-1" placeholder="Button title" value={l.title} onChange={(e) => upd(i, { title: e.target.value })} />
            <input type="color" title="Button colour" value={/^#[0-9a-f]{6}$/i.test(l.color) ? l.color : "#0284c7"} onChange={(e) => upd(i, { color: e.target.value })} className="h-9 w-10 rounded border" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input data-testid={`link-url-${i}`} className="min-w-[200px] flex-1" placeholder="https://… (or upload a PDF)" value={l.url} onChange={(e) => upd(i, { url: e.target.value })} />
            <UploadButton accept="application/pdf,image/*" label="Upload / replace" onUploaded={(f) => upd(i, { url: f.url })} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-600">
            <label className="flex items-center gap-1"><input type="checkbox" checked={l.active} onChange={(e) => upd(i, { active: e.target.checked })} /> Active</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={l.visible} onChange={(e) => upd(i, { visible: e.target.checked })} /> Visible</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={l.new_tab} onChange={(e) => upd(i, { new_tab: e.target.checked })} /> New tab</label>
            <span className="ml-auto flex gap-1">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30" data-testid={`link-up-${i}`}><ArrowUp className="size-4" /></button>
              <button type="button" disabled={i === sorted.length - 1} onClick={() => move(i, 1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><ArrowDown className="size-4" /></button>
              <button type="button" onClick={() => commit(sorted.filter((_, j) => j !== i))} className="rounded p-1 text-rose-500 hover:bg-rose-50" data-testid={`link-delete-${i}`}><Trash2 className="size-4" /></button>
            </span>
          </div>
        </div>
      ))}
      <Button type="button" size="sm" data-testid="link-add" onClick={() => commit([...sorted, { id: crypto.randomUUID(), type: "Apply Online", title: "Apply Online", url: "", color: "#0284C7", active: true, visible: true, new_tab: true, order: sorted.length }])}><Plus className="size-4" /> Add link</Button>
    </div>
  );
}

const blank = (boardId: string, cat: string): Post => ({
  id: "", board_id: boardId, category: cat, title: "", org: "", post_date: "", last_date: "", link: "", body: "", media: [], is_new: true, is_live: false, created_at: "",
  total_posts: "", total_vacancies: "", important_dates: [], fees: [], age_limit: [], vacancies: [], important_links: [], category_vacancies: [], application_fee: [], custom_sections: [], admin_edited: false, slug: "", categories: [], department: "", short_description: "", description_html: "",
  image_url: "", image_alt: "", logo_url: "", state: "draft", publish_at: null, featured: false, important: false, status_override: "", release_date: "", application_start: "",
  fee_last_date: "", correction_window: "", admit_card_date: "", exam_date: "", result_date: "", answer_key_date: "", post_names: [], qualification: "", min_age: "", max_age: "",
  age_relaxation: "", age_cutoff_date: "", selection_process: "", exam_pattern: "", syllabus: "", how_to_apply: "", instructions: "", links: [], documents: [], meta_title: "", meta_description: "",
  seo_keywords: "", canonical_url: "", source_id: "", source_key: "", source_data: {}, sync_enabled: true, protected_fields: [], edited_fields: [], status: "", updated_at: "",
});

function Editor({ post, onClose, boards, cats }: { post: Post; onClose: () => void; boards: Board[]; cats: string[] }) {
  const [p, setP] = useState<Post>(post);
  const invalidate = useInvalidate();
  const set = <K extends keyof Post>(k: K, v: Post[K]) => setP((x) => ({ ...x, [k]: v }));
  const save = useMutation({
    mutationFn: (state: string) => { const body = { ...p, state, admin_edited: true, application_fee: p.fees, total_vacancies: p.total_vacancies || p.total_posts }; return p.id ? apiPut<Post>(`/admin/notifications/${p.id}`, body) : apiPost<Post>("/admin/notifications", body); },
    onSuccess: (d) => { toast.success(d.state === "published" ? "Published — live on the site" : "Saved"); void invalidate(); onClose(); },
    onError: (e) => toast.error(errDetail(e, "Save failed")),
  });
  const txt = (k: keyof Post, label: string, type = "text") => (
    <Lbl t={label}><Input data-testid={`nf-${String(k)}`} type={type} value={String(p[k] ?? "")} onChange={(e) => set(k, e.target.value as never)} /></Lbl>
  );
  const area = (k: keyof Post, label: string) => (
    <Lbl t={label}><Textarea data-testid={`nf-${String(k)}`} className="min-h-[90px]" value={String(p[k] ?? "")} onChange={(e) => set(k, e.target.value as never)} /></Lbl>
  );
  const img = (k: "image_url" | "logo_url", label: string) => (
    <Lbl t={label}><div className="flex flex-wrap items-center gap-2">
      <Input data-testid={`nf-${k}`} className="flex-1" placeholder="Image URL or upload" value={p[k]} onChange={(e) => set(k, e.target.value)} />
      <UploadButton accept="image/*" label={p[k] ? "Replace" : "Upload"} onUploaded={(f) => set(k, f.url)} />
      {p[k] && <><img src={p[k]} alt="" className="h-12 rounded border object-contain" /><button type="button" className="text-xs text-rose-600" onClick={() => set(k, "")}>Remove</button></>}
    </div></Lbl>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94vh] w-[96vw] overflow-y-auto sm:max-w-4xl" data-testid="notif-editor">
        <DialogHeader><DialogTitle className="font-heading">{p.id ? "Edit notification" : "New notification"}</DialogTitle></DialogHeader>
        <Tabs defaultValue="basic">
          <TabsList className="flex h-auto flex-wrap justify-start gap-1">{["basic", "dates", "recruitment", "content", "links", "media", "seo", "sync"].map((t) => <TabsTrigger key={t} value={t} data-testid={`nf-tab-${t}`} className="capitalize">{t}</TabsTrigger>)}</TabsList>
          <TabsContent value="basic" className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="md:col-span-2">{txt("title", "Examination title *")}</div>
            {txt("org", "Organisation (also the exam students follow)")}{txt("department", "Department")}
            <Lbl t="Primary category"><select data-testid="nf-category" value={p.category} onChange={(e) => set("category", e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 px-2 text-sm">{cats.map((c) => <option key={c}>{c}</option>)}</select></Lbl>
            <Lbl t="Desk"><select value={p.board_id} onChange={(e) => set("board_id", e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 px-2 text-sm">{boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Lbl>
            <div className="md:col-span-2"><Lbl t="Also show in categories"><div className="flex flex-wrap gap-1.5">{cats.filter((c) => c !== p.category).map((c) => (
              <button type="button" key={c} onClick={() => set("categories", p.categories.includes(c) ? p.categories.filter((x) => x !== c) : [...p.categories, c])}
                className={`rounded-full border px-2.5 py-1 text-xs ${p.categories.includes(c) ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200"}`}>{c}</button>))}</div></Lbl></div>
            <div className="md:col-span-2">{area("short_description", "Short description")}</div>
            {txt("slug", "Custom URL slug (auto if blank)")}{txt("total_vacancies", "Total vacancies")}
            <Lbl t="Status override (blank = automatic)"><select data-testid="nf-status_override" value={p.status_override} onChange={(e) => set("status_override", e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 px-2 text-sm"><option value="">Automatic from dates</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></Lbl>
            <div className="flex flex-wrap items-end gap-4 text-sm">
              {(["featured", "important", "is_new", "is_live"] as const).map((k) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" data-testid={`nf-${k}`} checked={p[k]} onChange={(e) => set(k, e.target.checked)} />{({ featured: "Featured", important: "Important", is_new: "NEW tag", is_live: "LIVE tag" })[k]}</label>)}
            </div>
          </TabsContent>
          <TabsContent value="dates" className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {txt("release_date", "Notification release", "date")}{txt("application_start", "Application start", "date")}{txt("last_date", "Application closing", "date")}
            {txt("fee_last_date", "Fee payment last date", "date")}{txt("correction_window", "Correction window (text)")}{txt("admit_card_date", "Admit card release", "date")}
            {txt("exam_date", "Examination date", "date")}{txt("answer_key_date", "Answer key date", "date")}{txt("result_date", "Result date", "date")}
            <div className="md:col-span-3"><Lbl t="Extra date rows"><KVEditor testid="nf-extra-dates" rows={p.important_dates} onChange={(r) => set("important_dates", r)} /></Lbl></div>
          </TabsContent>
          <TabsContent value="recruitment" className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {txt("min_age", "Minimum age")}{txt("max_age", "Maximum age")}{txt("age_relaxation", "Age relaxation")}{txt("age_cutoff_date", "Official age cutoff date", "date")}
            <div className="md:col-span-3"><Lbl t="Application fees"><KVEditor testid="nf-fees" rows={p.fees} onChange={(r) => set("fees", r)} /></Lbl></div>
            <div className="space-y-2 md:col-span-3" data-testid="nf-vacancies"><span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Vacancy / post-wise details</span>
              {p.vacancies.map((v, i) => (<div key={i} className="flex gap-2">{(["post", "total", "eligibility"] as (keyof VacancyRow)[]).map((k) => <Input key={k} placeholder={k} value={v[k]} onChange={(e) => set("vacancies", p.vacancies.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />)}
                <button type="button" title="Move up" disabled={i === 0} onClick={() => set("vacancies", p.vacancies.map((x,j) => j === i-1 ? p.vacancies[i] : j === i ? p.vacancies[i-1] : x))}>↑</button>
                <button type="button" title="Move down" disabled={i === p.vacancies.length-1} onClick={() => set("vacancies", p.vacancies.map((x,j) => j === i+1 ? p.vacancies[i] : j === i ? p.vacancies[i+1] : x))}>↓</button>
                <button type="button" className="text-rose-500" onClick={() => set("vacancies", p.vacancies.filter((_, j) => j !== i))}><X className="size-4" /></button></div>))}
              <Button type="button" size="sm" variant="outline" onClick={() => set("vacancies", [...p.vacancies, { post: "", total: "", eligibility: "" }])}><Plus className="size-4" /> Post</Button></div>
            <div className="space-y-2 md:col-span-3" data-testid="nf-category-vacancies">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Category-wise vacancy details</span>
              {p.category_vacancies.map((r, i) => (
                <div key={i} className="grid grid-cols-2 gap-2 md:grid-cols-9">
                  {(["post_name", "ur", "ews", "obc", "sc", "st", "pwd", "total"] as const).map((k) => (
                    <Input key={k} placeholder={k} value={r[k]} onChange={(e) => set("category_vacancies", p.category_vacancies.map((x, j) => j === i ? { ...x, [k]: e.target.value } : x))} />
                  ))}
                  <button type="button" title="Move up" disabled={i === 0} onClick={() => set("category_vacancies", p.category_vacancies.map((x,j) => j === i-1 ? p.category_vacancies[i] : j === i ? p.category_vacancies[i-1] : x))}>↑</button>
                  <button type="button" title="Move down" disabled={i === p.category_vacancies.length-1} onClick={() => set("category_vacancies", p.category_vacancies.map((x,j) => j === i+1 ? p.category_vacancies[i] : j === i ? p.category_vacancies[i+1] : x))}>↓</button>
                  <button type="button" className="text-rose-500" onClick={() => set("category_vacancies", p.category_vacancies.filter((_, j) => j !== i))}><Trash2 className="mx-auto size-4" /></button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => set("category_vacancies", [...p.category_vacancies, { post_name: "", ur: "", ews: "", obc: "", sc: "", st: "", pwd: "", total: "" }])}><Plus className="size-4" /> Add category row</Button>
            </div>
            <div className="md:col-span-3"><Lbl t="Post names (one per line)"><Textarea value={p.post_names.join("\n")} onChange={(e) => set("post_names", e.target.value.split("\n").map((s) => s.trim()).filter(Boolean))} /></Lbl></div>
            <div className="md:col-span-3">{area("qualification", "Educational qualification")}</div>
            <div className="md:col-span-3">{area("selection_process", "Selection process")}</div>
          </TabsContent>
          <TabsContent value="content" className="mt-4 space-y-3">
            <Lbl t="Complete description (rich text)"><RichText testid="nf-description" value={p.description_html} onChange={(h) => set("description_html", h)} /></Lbl>
            {area("exam_pattern", "Exam pattern")}{area("syllabus", "Syllabus")}{area("how_to_apply", "How to apply")}{area("instructions", "Important instructions")}
          </TabsContent>
          <TabsContent value="links" className="mt-4 space-y-4">
            <LinksEditor links={p.links} onChange={(l) => set("links", l)} />
            <div className="space-y-2" data-testid="nf-important-links">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Structured Important Links</span>
              {p.important_links.map((l, i) => (
                <div key={i} className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_2fr_1fr_auto]">
                  <Input placeholder="Link title" value={l.label} onChange={(e) => set("important_links", p.important_links.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
                  <Input placeholder="https://..." value={l.url} onChange={(e) => set("important_links", p.important_links.map((x, j) => j === i ? { ...x, url: e.target.value } : x))} />
                  <Input placeholder="Button label" value={l.button_text || "Click Here"} onChange={(e) => set("important_links", p.important_links.map((x, j) => j === i ? { ...x, button_text: e.target.value } : x))} />
                  <button type="button" title="Move up" disabled={i === 0} onClick={() => set("important_links", p.important_links.map((x,j) => j === i-1 ? p.important_links[i] : j === i ? p.important_links[i-1] : x))}>↑</button>
                  <button type="button" title="Move down" disabled={i === p.important_links.length-1} onClick={() => set("important_links", p.important_links.map((x,j) => j === i+1 ? p.important_links[i] : j === i ? p.important_links[i+1] : x))}>↓</button>
                  <button type="button" className="text-rose-500" onClick={() => set("important_links", p.important_links.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => set("important_links", [...p.important_links, { label: "", url: "", button_text: "Click Here" }])}><Plus className="size-4" /> Add important link</Button>
            </div>
          </TabsContent>
          <TabsContent value="media" className="mt-4 space-y-3">
            {img("image_url", "Notification image")}{txt("image_alt", "Image alt text")}{img("logo_url", "Organisation logo")}
            <div className="space-y-2" data-testid="nf-custom-sections">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Custom sections / rich media blocks</span>
              {p.custom_sections.map((s, i) => (
                <div key={s.id || i} className="grid grid-cols-1 gap-2 rounded-lg border p-3 md:grid-cols-4">
                  <Input placeholder="Section title" value={s.title} onChange={(e) => set("custom_sections", p.custom_sections.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} />
                  <select value={s.type} onChange={(e) => set("custom_sections", p.custom_sections.map((x, j) => j === i ? { ...x, type: e.target.value as "table" | "text" | "image" | "video" } : x))} className="h-9 rounded-lg border px-2 text-sm">
                    {["text", "table", "image", "video"].map((type) => <option key={type}>{type}</option>)}
                  </select>
                  <Input placeholder="Content / media URL" value={s.type === "image" || s.type === "video" ? s.media_url : s.content} onChange={(e) => set("custom_sections", p.custom_sections.map((x, j) => j === i ? { ...x, ...(s.type === "image" || s.type === "video" ? { media_url: e.target.value } : { content: e.target.value }) } : x))} />
                  <button type="button" className="text-rose-500" onClick={() => set("custom_sections", p.custom_sections.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => set("custom_sections", [...p.custom_sections, { id: crypto.randomUUID(), title: "", type: "text", content: "", media_url: "", rows: [] }])}><Plus className="size-4" /> Add custom block</Button>
            </div>
            <div className="space-y-2" data-testid="nf-documents"><span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">PDF documents</span>
              {p.documents.map((d, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
                  <select value={d.kind} onChange={(e) => set("documents", p.documents.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))} className="h-9 rounded-lg border px-2 text-sm">{DOC_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
                  <Input className="flex-1" placeholder="Title" value={d.title} onChange={(e) => set("documents", p.documents.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  <a href={d.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-semibold text-sky-700"><Eye className="size-3.5" /> Preview</a>
                  <UploadButton accept="application/pdf" label="Replace" onUploaded={(f) => set("documents", p.documents.map((x, j) => (j === i ? { ...x, url: f.url } : x)))} />
                  <button type="button" className="text-rose-500" onClick={() => set("documents", p.documents.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                </div>
              ))}
              <UploadButton testid="nf-doc-upload" accept="application/pdf" label="Upload PDF (notification / admit card / syllabus)" onUploaded={(f) => set("documents", [...p.documents, { kind: "Official Notification", title: f.original_filename, url: f.url }])} />
            </div>
          </TabsContent>
          <TabsContent value="seo" className="mt-4 grid grid-cols-1 gap-3">{txt("meta_title", "Meta title")}{area("meta_description", "Meta description")}{txt("seo_keywords", "SEO keywords (comma separated)")}{txt("canonical_url", "Canonical URL")}</TabsContent>
          <TabsContent value="sync" className="mt-4 space-y-3 text-sm">
            {!p.source_key ? <p className="text-slate-500">Created manually — automatic sync never touches it.</p> : (<>
              <label className="flex items-center gap-2"><input type="checkbox" data-testid="nf-sync-enabled" checked={p.sync_enabled} onChange={(e) => set("sync_enabled", e.target.checked)} /> Automatic synchronisation enabled</label>
              <p className="text-xs text-slate-500">Manually edited (auto-protected): <b>{p.edited_fields.join(", ") || "none"}</b></p>
              <Lbl t="Protected from automatic updates"><div className="flex flex-wrap gap-3">{["title", "short_description", "release_date"].map((f) => (
                <label key={f} className="flex items-center gap-1"><input type="checkbox" checked={p.protected_fields.includes(f)} onChange={(e) => set("protected_fields", e.target.checked ? [...p.protected_fields, f] : p.protected_fields.filter((x) => x !== f))} />{f}</label>))}</div></Lbl>
              <Lbl t="Original source data"><pre className="max-h-40 overflow-auto rounded-lg bg-slate-50 p-3 text-xs">{JSON.stringify(p.source_data, null, 2)}</pre></Lbl>
            </>)}
          </TabsContent>
        </Tabs>
        <div className="sticky bottom-0 mt-4 flex flex-wrap items-center gap-2 border-t bg-white pt-3">
          <Lbl t="Schedule publication (optional)"><Input type="datetime-local" data-testid="nf-publish-at" value={p.publish_at ? p.publish_at.slice(0, 16) : ""} onChange={(e) => set("publish_at", e.target.value ? new Date(e.target.value).toISOString() : null)} /></Lbl>
          <span className="flex-1" />
          <Button variant="outline" data-testid="nf-save-draft" disabled={!p.title || save.isPending} onClick={() => save.mutate("draft")}>Save draft</Button>
          <Button data-testid="nf-publish" disabled={!p.title || save.isPending} className="bg-emerald-600 hover:bg-emerald-700" onClick={() => save.mutate("published")}><Send className="size-4" /> {p.publish_at ? "Schedule" : "Save & publish"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NotificationsList({ boards, cats, openNew, state, setState }: { boards: Board[]; cats: string[]; openNew: number; state: string; setState: (s: string) => void }) {
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Post | null>(null);
  const invalidate = useInvalidate();
  const board = boards.find((b) => b.slug === "exam-notifications") ?? boards[0];
  useEffect(() => { if (openNew && board) setEditing(blank(board.id, cats[0] ?? "Important Updates")); }, [openNew]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useQuery({ queryKey: ["admin-notif", "list", state, q], queryFn: () => apiGet<Post[]>(`/admin/notifications?${new URLSearchParams({ ...(state !== "all" && { state }), ...(q && { q }) })}`) });
  const act = useMutation({ mutationFn: ({ id, action }: { id: string; action: string }) => apiPost<Post>(`/admin/notifications/${id}/action`, { action }), onSuccess: (_, v) => { toast.success(`Done: ${v.action}`); void invalidate(); }, onError: (e) => toast.error(errDetail(e)) });
  const dup = useMutation({ mutationFn: (id: string) => apiPost<Post>(`/admin/notifications/${id}/duplicate`), onSuccess: (d) => { toast.success("Duplicated as draft"); void invalidate(); setEditing(d); } });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/admin/notifications/${id}`), onSuccess: () => { toast.success("Deleted permanently"); void invalidate(); }, onError: (e) => toast.error(errDetail(e)) });
  const ib = (title: string, onClick: () => void, Icon: typeof Star, cls = "text-slate-500 hover:bg-slate-100", tid = "") => <button title={title} data-testid={tid} onClick={onClick} className={`rounded-lg p-1.5 ${cls}`}><Icon className="size-4" /></button>;
  return (
    <div className="space-y-4" data-testid="notif-list">
      <div className="flex flex-wrap items-center gap-2">
        {STATES.map((s) => <button key={s} data-testid={`notif-state-${s}`} onClick={() => setState(s)} className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${state === s ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{s}</button>)}
        <Input data-testid="notif-admin-search" className="ml-auto w-56" placeholder="Search title…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button data-testid="notif-add" className="rounded-full bg-sky-600" onClick={() => board && setEditing(blank(board.id, cats[0] ?? "Important Updates"))}><Plus className="size-4" /> New</Button>
      </div>
      <div className="divide-y overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {list.data?.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-3" data-testid={`notif-row-${p.id}`}>
            <div className="min-w-[200px] flex-1">
              <p className="text-sm font-semibold text-slate-800">{p.featured && <Star className="mr-1 inline size-3.5 fill-amber-400 text-amber-500" />}{p.important && <Flag className="mr-1 inline size-3.5 text-rose-500" />}{p.title}</p>
              <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500"><span className="rounded bg-slate-100 px-1.5 font-bold uppercase">{p.state}</span>{p.publish_at && new Date(p.publish_at) > new Date() && <span className="text-violet-600">scheduled {new Date(p.publish_at).toLocaleString("en-IN")}</span>}{p.org} · {p.category}<StatusChip status={p.status} />{p.source_key && <span className="text-sky-600">imported</span>}</p>
            </div>
            {ib("Edit", () => setEditing(p), Pencil, "text-slate-500 hover:bg-sky-50", `notif-edit-${p.id}`)}
            {ib("Duplicate", () => dup.mutate(p.id), Copy, "text-slate-500 hover:bg-slate-100", `notif-dup-${p.id}`)}
            {p.state === "pending" && <>{ib("Approve", () => act.mutate({ id: p.id, action: "approve" }), Check, "text-emerald-600 hover:bg-emerald-50", `notif-approve-${p.id}`)}{ib("Reject", () => act.mutate({ id: p.id, action: "reject" }), XCircle, "text-rose-600 hover:bg-rose-50", `notif-reject-${p.id}`)}</>}
            {["draft", "rejected"].includes(p.state) && ib("Publish", () => act.mutate({ id: p.id, action: "publish" }), Send, "text-emerald-600 hover:bg-emerald-50", `notif-publish-${p.id}`)}
            {p.state === "published" && ib("Unpublish", () => act.mutate({ id: p.id, action: "unpublish" }), Eye, "text-amber-600 hover:bg-amber-50", `notif-unpublish-${p.id}`)}
            {ib(p.featured ? "Unfeature" : "Feature", () => act.mutate({ id: p.id, action: p.featured ? "unfeature" : "feature" }), Star, p.featured ? "text-amber-500" : "text-slate-400 hover:bg-slate-100", `notif-feature-${p.id}`)}
            {ib(p.important ? "Not important" : "Mark important", () => act.mutate({ id: p.id, action: p.important ? "unimportant" : "important" }), Flag, p.important ? "text-rose-500" : "text-slate-400 hover:bg-slate-100", `notif-important-${p.id}`)}
            {["archived", "trash"].includes(p.state) ? ib("Restore", () => act.mutate({ id: p.id, action: "restore" }), RotateCcw, "text-sky-600 hover:bg-sky-50", `notif-restore-${p.id}`)
              : ib("Archive", () => act.mutate({ id: p.id, action: "archive" }), Archive, "text-slate-500 hover:bg-slate-100", `notif-archive-${p.id}`)}
            {p.state === "trash" ? ib("Delete permanently", () => window.confirm("Delete permanently? This cannot be undone.") && del.mutate(p.id), Trash2, "text-rose-600 hover:bg-rose-50", `notif-delete-${p.id}`)
              : ib("Move to trash", () => act.mutate({ id: p.id, action: "trash" }), Trash2, "text-slate-400 hover:bg-rose-50 hover:text-rose-600", `notif-trash-${p.id}`)}
          </div>
        ))}
        {list.data?.length === 0 && <p className="p-6 text-center text-sm text-slate-400">Nothing in this view.</p>}
      </div>
      {editing && <Editor key={editing.id || "new"} post={editing} boards={boards} cats={cats} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Categories() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-notif", "cats"], queryFn: () => apiGet<NotifCategory[]>("/admin/notif-categories") });
  const done = () => { void qc.invalidateQueries({ queryKey: ["admin-notif"] }); void qc.invalidateQueries({ queryKey: ["notif-categories"] }); };
  const save = useMutation({ mutationFn: (c: NotifCategory) => (c.id ? apiPut(`/admin/notif-categories/${c.id}`, c) : apiPost("/admin/notif-categories", c)), onSuccess: () => { toast.success("Category saved"); done(); }, onError: (e) => toast.error(errDetail(e)) });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/admin/notif-categories/${id}`), onSuccess: done, onError: (e) => toast.error(errDetail(e)) });
  const [rows, setRows] = useState<NotifCategory[]>([]);
  useEffect(() => { if (data) setRows(data); }, [data]);
  const upd = (i: number, patch: Partial<NotifCategory>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: number) => { const a = rows[i], b = rows[i + d]; if (!b) return; save.mutate({ ...a, order: b.order }); save.mutate({ ...b, order: a.order }); };
  return (
    <div className="space-y-2" data-testid="notif-categories">
      {rows.map((c, i) => (
        <div key={c.id || i} className={`${card} flex flex-wrap items-center gap-2 p-3`} data-testid={`cat-row-${i}`}>
          {c.icon_url && <img src={c.icon_url} alt="" className="size-8 rounded" />}
          <Input data-testid={`cat-name-${i}`} className="w-52" value={c.name} onChange={(e) => upd(i, { name: e.target.value })} />
          <Input className="min-w-[160px] flex-1" placeholder="Description" value={c.description} onChange={(e) => upd(i, { description: e.target.value })} />
          <UploadButton accept="image/*" label="Icon" onUploaded={(f) => upd(i, { icon_url: f.url })} />
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={c.enabled} onChange={(e) => upd(i, { enabled: e.target.checked })} /> Enabled</label>
          <button onClick={() => move(i, -1)} className="p-1"><ArrowUp className="size-4" /></button><button onClick={() => move(i, 1)} className="p-1"><ArrowDown className="size-4" /></button>
          <Button size="sm" data-testid={`cat-save-${i}`} onClick={() => save.mutate(c)}>Save</Button>
          {c.id && <button className="text-rose-500" data-testid={`cat-delete-${i}`} onClick={() => window.confirm(`Delete "${c.name}"?`) && del.mutate(c.id)}><Trash2 className="size-4" /></button>}
        </div>
      ))}
      <Button data-testid="cat-add" variant="outline" onClick={() => setRows([...rows, { id: "", name: "New category", slug: "", description: "", icon_url: "", order: rows.length, enabled: true, created_at: "" }])}><Plus className="size-4" /> Category</Button>
    </div>
  );
}

function Sources({ cats }: { cats: string[] }) {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const { data: sources } = useQuery({ queryKey: ["admin-notif", "sources"], queryFn: () => apiGet<NotifSource[]>("/admin/notif-sources") });
  const { data: logs } = useQuery({ queryKey: ["admin-notif", "logs"], queryFn: () => apiGet<SyncLog[]>("/admin/sync-logs") });
  const [n, setN] = useState({ name: "", url: "", default_category: cats[0] ?? "Important Updates", auto_publish: false });
  const [bulk, setBulk] = useState("");
  const done = () => { void qc.invalidateQueries({ queryKey: ["admin-notif"] }); void invalidate(); };
  const add = useMutation({ mutationFn: () => apiPost("/admin/notif-sources", n), onSuccess: () => { toast.success("Source added"); setN({ ...n, name: "", url: "" }); done(); }, onError: (e) => toast.error(errDetail(e)) });
  const sync = useMutation({ mutationFn: (id: string) => apiPost<SyncLog>(`/admin/notif-sources/${id}/sync`), onSuccess: (l) => { (l.ok ? toast.success : toast.error)(l.message); done(); } });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/admin/notif-sources/${id}`), onSuccess: done });
  const imp = useMutation({ mutationFn: () => apiPost<Record<string, number>>("/admin/notifications/bulk-import", { lines: bulk }), onSuccess: (c) => { toast.success(`${c.created} added to Pending Approvals, ${c.skipped} duplicates skipped`); setBulk(""); done(); } });
  return (
    <div className="space-y-5" data-testid="notif-sources">
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" data-testid="sync-limitation">
        <b>Heads-up:</b> sarkariresult.com offers no public API or RSS feed, and copying its pages would break its terms — so it is <b>not</b> fetched automatically.
        Add official or licensed RSS/Atom feeds below (checked every 30 minutes, with retries and duplicate protection), or paste notices with Manual import.
      </div>
      <div className={`${card} grid grid-cols-1 gap-2 md:grid-cols-5`}>
        <Input data-testid="source-name" placeholder="Source name (e.g. Employment News)" value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} />
        <Input data-testid="source-url" className="md:col-span-2" placeholder="https://… RSS / Atom feed URL" value={n.url} onChange={(e) => setN({ ...n, url: e.target.value })} />
        <select value={n.default_category} onChange={(e) => setN({ ...n, default_category: e.target.value })} className="h-9 rounded-lg border px-2 text-sm">{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <div className="flex items-center gap-2"><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={n.auto_publish} onChange={(e) => setN({ ...n, auto_publish: e.target.checked })} /> Auto-publish</label>
          <Button size="sm" data-testid="source-add" disabled={!n.name || !n.url} onClick={() => add.mutate()}>Add</Button></div>
      </div>
      {sources?.map((s) => (
        <div key={s.id} className={`${card} flex flex-wrap items-center gap-3 p-3`} data-testid={`source-row-${s.id}`}>
          <div className="flex-1"><p className="text-sm font-semibold">{s.name} <span className={`ml-2 rounded px-1.5 text-[10px] font-bold ${s.last_status === "failed" ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"}`}>{s.last_status || "never run"}</span></p>
            <p className="truncate text-xs text-slate-500">{s.url} · {s.auto_publish ? "auto-publish" : "needs approval"}{s.last_run && ` · last run ${new Date(s.last_run).toLocaleString("en-IN")}`}{s.last_error && ` · ${s.last_error}`}</p></div>
          <Button size="sm" variant="outline" data-testid={`source-sync-${s.id}`} disabled={sync.isPending} onClick={() => sync.mutate(s.id)}><RefreshCw className={`size-4 ${sync.isPending ? "animate-spin" : ""}`} /> Sync now</Button>
          <button className="text-rose-500" onClick={() => window.confirm("Remove this source?") && del.mutate(s.id)}><Trash2 className="size-4" /></button>
        </div>
      ))}
      <div className={`${card} space-y-2`}>
        <h3 className="font-heading text-lg font-bold">Manual import</h3>
        <p className="text-xs text-slate-500">One per line: <code>Title | https://official-link | Organisation</code>. Items go to Pending Approvals; duplicates are skipped.</p>
        <Textarea data-testid="bulk-import-text" className="min-h-[90px] font-mono text-xs" value={bulk} onChange={(e) => setBulk(e.target.value)} />
        <Button size="sm" data-testid="bulk-import-submit" disabled={!bulk.trim() || imp.isPending} onClick={() => imp.mutate()}>Import</Button>
      </div>
      <div className={card} data-testid="sync-logs"><h3 className="font-heading text-lg font-bold">Synchronisation log</h3>
        <ul className="mt-2 divide-y text-sm">{logs?.map((l) => <li key={l.id} className="flex flex-wrap gap-3 py-2"><span className={l.ok ? "text-emerald-600" : "text-rose-600"}>{l.ok ? "✓" : "✗"}</span><span className="font-semibold">{l.source_name}</span><span className="text-slate-500">{new Date(l.at).toLocaleString("en-IN")}</span><span className="flex-1">{l.message}</span><span className="text-xs text-slate-400">{l.attempts} attempt(s)</span></li>)}
          {!logs?.length && <li className="py-3 text-slate-400">No sync runs yet.</li>}</ul></div>
    </div>
  );
}

function Settings({ cats }: { cats: string[] }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["notif-settings"], queryFn: () => apiGet<NotifSettings>("/notif-settings") });
  const [s, setS] = useState<NotifSettings | null>(null);
  useEffect(() => { if (data && !s) setS(data); }, [data, s]);
  const save = useMutation({ mutationFn: (b: NotifSettings) => apiPut<NotifSettings>("/admin/notif-settings", b), onSuccess: () => { toast.success("Settings saved"); void qc.invalidateQueries({ queryKey: ["notif-settings"] }); } });
  if (!s) return null;
  const set = <K extends keyof NotifSettings>(k: K, v: NotifSettings[K]) => setS({ ...s, [k]: v });
  return (
    <div className={`${card} grid grid-cols-1 gap-3 md:grid-cols-2`} data-testid="notif-settings">
      <Lbl t="Homepage section heading"><Input data-testid="ns-heading" value={s.section_heading} onChange={(e) => set("section_heading", e.target.value)} /></Lbl>
      <Lbl t="Section description"><Input value={s.section_description} onChange={(e) => set("section_description", e.target.value)} /></Lbl>
      <Lbl t="Notifications on homepage"><Input type="number" value={s.home_count} onChange={(e) => set("home_count", Number(e.target.value))} /></Lbl>
      <Lbl t="Page size (Load more)"><Input type="number" value={s.page_size} onChange={(e) => set("page_size", Number(e.target.value))} /></Lbl>
      <Lbl t="Sync interval (minutes)"><Input type="number" value={s.sync_interval_mins} onChange={(e) => set("sync_interval_mins", Number(e.target.value))} /></Lbl>
      <Lbl t="Default meta title"><Input value={s.default_meta_title} onChange={(e) => set("default_meta_title", e.target.value)} /></Lbl>
      <div className="flex flex-wrap gap-4 text-sm md:col-span-2">
        {(["show_search", "show_featured", "card_show_description", "require_approval"] as const).map((k) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={s[k]} onChange={(e) => set(k, e.target.checked)} />{({ show_search: "Show search & filters", show_featured: "Show featured strip", card_show_description: "Show description on cards", require_approval: "Imported items need admin approval" })[k]}</label>)}
      </div>
      <Lbl t="Hidden categories (public)"><div className="flex flex-wrap gap-1.5">{cats.map((c) => <button key={c} type="button" onClick={() => set("hidden_categories", s.hidden_categories.includes(c) ? s.hidden_categories.filter((x) => x !== c) : [...s.hidden_categories, c])} className={`rounded-full border px-2.5 py-1 text-xs ${s.hidden_categories.includes(c) ? "border-rose-400 bg-rose-50 text-rose-700 line-through" : "border-slate-200"}`}>{c}</button>)}</div></Lbl>
      <Button data-testid="ns-save" className="md:col-span-2" onClick={() => save.mutate(s)}>Save settings</Button>
    </div>
  );
}

export default function NotifAdmin() {
  const [tab, setTab] = useState("overview");
  const [state, setState] = useState("all");
  const [openNew, setOpenNew] = useState(0);
  const { data: ov } = useQuery({ queryKey: ["admin-notif", "overview"], queryFn: () => apiGet<NotifOverview>("/admin/notifications-overview") });
  const { data: boards } = useQuery({ queryKey: ["boards"], queryFn: () => apiGet<Board[]>("/boards") });
  const { data: catRows } = useQuery({ queryKey: ["admin-notif", "cats"], queryFn: () => apiGet<NotifCategory[]>("/admin/notif-categories") });
  const cats = (catRows ?? []).map((c) => c.name);
  const go = (t: string, st?: string) => { setTab(t); if (st) setState(st); };
  return (
    <Tabs value={tab} onValueChange={setTab} data-testid="notif-admin">
      <TabsList className="flex h-auto flex-wrap justify-start gap-1">{[["overview", "Overview"], ["list", "Notifications"], ["categories", "Categories"], ["sources", "Sources & Sync"], ["settings", "Settings"]].map(([v, l]) => <TabsTrigger key={v} value={v} data-testid={`notif-tab-${v}`}>{l}</TabsTrigger>)}</TabsList>
      <TabsContent value="overview" className="mt-4 space-y-4">
        {ov && <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{([["Total", ov.total, "all"], ["Published", ov.published, "published"], ["Drafts", ov.drafts, "draft"], ["Pending approvals", ov.pending, "pending"], ["Archived", ov.archived, "archived"], ["Scheduled", ov.scheduled, "scheduled"], ["Categories", ov.categories, ""], ["Sources", ov.sources, ""], ["Failed syncs", ov.failed_syncs, ""]] as [string, number, string][]).map(([l, v, st]) => (
          <button key={l} onClick={() => (st ? go("list", st) : go(l === "Categories" ? "categories" : "sources"))} className={`${card} text-left transition-shadow hover:shadow-md`} data-testid={`notif-stat-${l.toLowerCase().replace(/\s+/g, "-")}`}><p className="font-mono text-3xl font-bold text-sky-700">{v}</p><p className="text-xs text-slate-500">{l}</p></button>))}</div>}
        <div className="flex flex-wrap gap-2" data-testid="notif-quick-actions">
          <Button data-testid="qa-add" onClick={() => { go("list"); setOpenNew((x) => x + 1); }}><Plus className="size-4" /> Add notification</Button>
          <Button variant="outline" onClick={() => go("list", "all")}>Manage notifications</Button>
          <Button variant="outline" data-testid="qa-pending" onClick={() => go("list", "pending")}>Pending approvals ({ov?.pending ?? 0})</Button>
          <Button variant="outline" onClick={() => go("categories")}>Manage categories</Button>
          <Button variant="outline" onClick={() => go("list", "published")}>Manage important links</Button>
          <Button variant="outline" onClick={() => go("sources")}>Synchronise sources / logs</Button>
        </div>
        {ov && <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className={card}><h3 className="font-heading font-bold">Upcoming examinations</h3><ul className="mt-2 space-y-1 text-sm">{ov.upcoming_exams.map((p) => <li key={p.id}>{p.exam_date} — {p.title}</li>)}{!ov.upcoming_exams.length && <li className="text-slate-400">None with an exam date yet</li>}</ul></div>
          <div className={card}><h3 className="font-heading font-bold">Recently updated</h3><ul className="mt-2 space-y-1 text-sm">{ov.recently_updated.map((p) => <li key={p.id} className="truncate">{p.title}</li>)}</ul></div>
          <div className={card} data-testid="notif-last-sync"><h3 className="font-heading font-bold">Latest synchronisation</h3><p className="mt-2 text-sm">{ov.last_sync ? `${ov.last_sync.ok ? "✓" : "✗"} ${ov.last_sync.source_name}: ${ov.last_sync.message}` : "No source configured / never run"}</p></div>
        </div>}
      </TabsContent>
      <TabsContent value="list" className="mt-4">{boards && <NotificationsList boards={boards} cats={cats} openNew={openNew} state={state} setState={setState} />}</TabsContent>
      <TabsContent value="categories" className="mt-4"><Categories /></TabsContent>
      <TabsContent value="sources" className="mt-4"><Sources cats={cats} /></TabsContent>
      <TabsContent value="settings" className="mt-4"><Settings cats={cats} /></TabsContent>
    </Tabs>
  );
}
