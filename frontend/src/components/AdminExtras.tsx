import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Plus, Radio, Trash2, X } from "lucide-react";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import type { Block, CurrentAffair, SiteSettings } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UploadButton } from "@/components/Media";
import type { Field } from "@/components/CrudSection";
import { useMe } from "@/hooks/useMe";

const card = "rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]";
const FONTS = ["Lora Variable", "Playfair Display Variable", "Outfit Variable", "Sora Variable", "DM Sans Variable"];
const BLOCK_TYPES = ["text", "image", "video", "audio", "features", "cta", "courses"];

export const BOARD_FIELDS: Field[] = [
  { key: "name", label: "Desk name (shown in menu & header)", type: "text", required: true },
  { key: "slug", label: "URL slug (e.g. exam-notifications)", type: "text", required: true },
  { key: "tagline", label: "Tagline", type: "text" },
  { key: "color", label: "Theme colour (hex)", type: "text" },
  { key: "categories", label: "Category boxes (one per line)", type: "lines" },
  { key: "show_in_nav", label: "Show in top menu", type: "bool" },
];
export const COURSE_FIELDS: Field[] = [
  { key: "title", label: "Title", type: "text", required: true },
  { key: "subtitle", label: "Subtitle", type: "text" },
  { key: "exam", label: "Exam (UPSC, SSC, Banking…)", type: "text" },
  { key: "kind", label: "Type", type: "select", choices: ["course", "subscription"] },
  { key: "period", label: "Billing period label (e.g. /month)", type: "text" },
  { key: "price", label: "Price (₹)", type: "number" },
  { key: "mrp", label: "MRP / strike-through price (₹)", type: "number" },
  { key: "badge", label: "Badge (e.g. Bestseller)", type: "text" },
  { key: "features", label: "Features (one per line)", type: "lines" },
  { key: "thumbnail_url", label: "Thumbnail", type: "file" },
  { key: "video_url", label: "Demo video (YouTube link)", type: "file" },
  { key: "ships_kit", label: "Ships a printed kit (checkout asks for a delivery address)", type: "bool" },
  { key: "kit_title", label: "Kit name (e.g. printed notes kit)", type: "text" },
  { key: "published", label: "Published", type: "bool" },
];
export function postFields(boardChoices: string[]): Field[] {
  return [
    { key: "board_id", label: "Desk (board id)", type: "select", choices: boardChoices },
    { key: "category", label: "Category (must match a box name)", type: "text", required: true },
    { key: "title", label: "Title", type: "text", required: true },
    { key: "org", label: "Organisation", type: "text" },
    { key: "post_date", label: "Post date", type: "text" },
    { key: "last_date", label: "Last date", type: "text" },
    { key: "qualification", label: "Minimum qualification", type: "text" },
    { key: "min_age", label: "Minimum age", type: "text" },
    { key: "max_age", label: "Maximum age", type: "text" },
    { key: "age_relaxation", label: "Age relaxation details", type: "text" },
    { key: "age_cutoff_date", label: "Official age cutoff date (YYYY-MM-DD)", type: "text" },
    { key: "link", label: "Official link", type: "text" },
    { key: "body", label: "Details", type: "textarea" },
    { key: "media", label: "Images / video / PDF", type: "media" },
    { key: "is_new", label: "Blinking NEW tag", type: "bool" },
    { key: "is_live", label: "LIVE tag", type: "bool" },
  ];
}

function Color({ label, value, onChange, testid }: { label: string; value: string; onChange: (v: string) => void; testid: string }) {
  return (
    <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
      <input type="color" data-testid={testid} value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff"} onChange={(e) => onChange(e.target.value)} className="h-9 w-12 cursor-pointer rounded border border-slate-200" />
      <Input className="h-9 w-28 font-mono text-xs" value={value} onChange={(e) => onChange(e.target.value)} /> {label}
    </label>
  );
}

export function BrandThemeEditor({ s, set }: { s: SiteSettings; set: <K extends keyof SiteSettings>(k: K, v: SiteSettings[K]) => void }) {
  return (
    <div className={card + " space-y-4"} data-testid="brand-theme-editor">
      <h3 className="font-heading text-xl">Site Theme</h3>
      <div className="flex flex-wrap gap-4">
        <Color testid="primary-color-input" label="Primary" value={s.primary_color} onChange={(v) => set("primary_color", v)} />
        <Color testid="accent-color-input" label="Accent" value={s.accent_color} onChange={(v) => set("accent_color", v)} />
        <select data-testid="heading-font-select" value={s.heading_font} onChange={(e) => set("heading_font", e.target.value)} className="h-9 rounded-lg border border-slate-200 px-2 text-sm">
          {FONTS.map((f) => <option key={f} value={f}>{f.replace(" Variable", "")}</option>)}
        </select>
      </div>
      <h4 className="pt-2 text-sm font-bold text-slate-700">Footer</h4>
      <Input placeholder="Footer text" value={s.footer_text} onChange={(e) => set("footer_text", e.target.value)} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Input data-testid="explore-label-input" placeholder="Button label (Explore more features)" value={s.explore_label} onChange={(e) => set("explore_label", e.target.value)} />
        <Input placeholder="Button link" value={s.explore_link} onChange={(e) => set("explore_link", e.target.value)} />
      </div>
      <div className="space-y-2" data-testid="products-editor">
        <div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-600">Our Products links</span>
          <Button size="sm" variant="outline" data-testid="add-product" onClick={() => set("products", [...s.products, { name: "New product", url: "https://" }])}><Plus className="size-4" /> Product</Button></div>
        {s.products.map((p, i) => (
          <div key={i} className="flex gap-2">
            <Input data-testid={`product-name-${i}`} value={p.name} onChange={(e) => set("products", s.products.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <Input data-testid={`product-url-${i}`} value={p.url} onChange={(e) => set("products", s.products.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
            <button onClick={() => set("products", s.products.filter((_, j) => j !== i))} className="text-rose-500"><X className="size-4" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

const newBlock = (type: string): Block => ({
  id: crypto.randomUUID(), type, title: "New section", subtitle: "", body: "", media_url: "", button_label: "", button_link: "",
  bg_color: type === "cta" ? "#0B1F3A" : "#FFFFFF", text_color: type === "cta" ? "#FFFFFF" : "#0F172A", items: [], limit: 6, visible: true, animation: "fade-up",
});

export function BlocksEditor({ blocks, onChange }: { blocks: Block[]; onChange: (b: Block[]) => void }) {
  const [addType, setAddType] = useState("text");
  const upd = (i: number, patch: Partial<Block>) => onChange(blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const move = (i: number, d: number) => { const n = [...blocks]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); onChange(n); };
  return (
    <div className={card + " space-y-4"} data-testid="blocks-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-heading text-xl">Page sections (landing page builder)</h3>
        <div className="flex gap-2">
          <select data-testid="block-type-select" value={addType} onChange={(e) => setAddType(e.target.value)} className="h-9 rounded-lg border border-slate-200 px-2 text-sm">{BLOCK_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <Button size="sm" data-testid="add-block" onClick={() => onChange([...blocks, newBlock(addType)])}><Plus className="size-4" /> Add section</Button>
        </div>
      </div>
      {blocks.map((b, i) => (
        <div key={b.id} className="space-y-2 rounded-xl border-l-4 border-slate-200 p-4" style={{ borderLeftColor: b.bg_color === "#FFFFFF" ? "#CBD5E1" : b.bg_color, background: b.visible ? "#fff" : "#F8FAFC" }} data-testid={`block-editor-${i}`}>
          <div className="flex items-center gap-2">
            <span className="rounded bg-sky-50 px-2 py-0.5 text-xs font-bold uppercase text-sky-700">{b.type}</span>
            <Input className="h-8 flex-1" value={b.title} onChange={(e) => upd(i, { title: e.target.value })} />
            <button title="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="p-1 text-slate-500 disabled:opacity-30"><ArrowUp className="size-4" /></button>
            <button title="Move down" disabled={i === blocks.length - 1} onClick={() => move(i, 1)} className="p-1 text-slate-500 disabled:opacity-30"><ArrowDown className="size-4" /></button>
            <button title="Show / hide" data-testid={`block-visible-${i}`} onClick={() => upd(i, { visible: !b.visible })} className="p-1 text-slate-500">{b.visible ? <Eye className="size-4" /> : <EyeOff className="size-4" />}</button>
            <button title="Delete" onClick={() => onChange(blocks.filter((_, j) => j !== i))} className="p-1 text-rose-500"><Trash2 className="size-4" /></button>
          </div>
          <Input className="h-8" placeholder="Small heading / eyebrow" value={b.subtitle} onChange={(e) => upd(i, { subtitle: e.target.value })} />
          <Textarea placeholder="Text" value={b.body} onChange={(e) => upd(i, { body: e.target.value })} />
          {["image", "video", "audio"].includes(b.type) && (
            <div className="flex gap-2"><Input className="h-8" placeholder="Media URL or YouTube link" value={b.media_url} onChange={(e) => upd(i, { media_url: e.target.value })} />
              <UploadButton label="Upload" onUploaded={(f) => upd(i, { media_url: f.url })} /></div>
          )}
          <div className="flex flex-wrap gap-3">
            <Color testid={`block-bg-${i}`} label="Background" value={b.bg_color} onChange={(v) => upd(i, { bg_color: v })} />
            <Color testid={`block-text-${i}`} label="Text" value={b.text_color} onChange={(v) => upd(i, { text_color: v })} />
            <Input className="h-9 w-40" placeholder="Button label" value={b.button_label} onChange={(e) => upd(i, { button_label: e.target.value })} />
            <Input className="h-9 w-40" placeholder="Button link" value={b.button_link} onChange={(e) => upd(i, { button_link: e.target.value })} />
          </div>
          {b.type === "features" && (
            <div className="space-y-2">
              {b.items.map((it, k) => (
                <div key={k} className="grid grid-cols-12 gap-2">
                  <Input className="col-span-3 h-8" placeholder="Title" value={it.title} onChange={(e) => upd(i, { items: b.items.map((x, j) => (j === k ? { ...x, title: e.target.value } : x)) })} />
                  <Input className="col-span-5 h-8" placeholder="Text" value={it.body} onChange={(e) => upd(i, { items: b.items.map((x, j) => (j === k ? { ...x, body: e.target.value } : x)) })} />
                  <Input className="col-span-3 h-8" placeholder="Link" value={it.link} onChange={(e) => upd(i, { items: b.items.map((x, j) => (j === k ? { ...x, link: e.target.value } : x)) })} />
                  <button className="col-span-1 text-rose-500" onClick={() => upd(i, { items: b.items.filter((_, j) => j !== k) })}><X className="size-4" /></button>
                </div>
              ))}
              <Button size="sm" variant="outline" onClick={() => upd(i, { items: [...b.items, { title: "Card", body: "", image_url: "", link: "", tag: "" }] })}><Plus className="size-4" /> Card</Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function LiveUpdatesButton({ id }: { id: string }) {
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  const canEdit = me?.role === "admin" || Boolean(access?.permissions?.["current-affairs"]?.can_edit);
  const canDelete = me?.role === "admin" || Boolean(access?.permissions?.["current-affairs"]?.can_delete);
  const canUpload = me?.role === "admin" || Boolean(access?.permissions?.media?.can_create);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [media, setMedia] = useState("");
  const [story, setStory] = useState<CurrentAffair | null>(null);
  const load = async () => setStory((await apiGet<{ affair: CurrentAffair }>(`/current-affairs/${id}`)).affair);
  const post = useMutation({
    mutationFn: () => apiPost(`/admin/current-affairs/${id}/updates`, { text, media_url: media }),
    onSuccess: async () => { toast.success("Live update posted"); setText(""); setMedia(""); await load(); qc.invalidateQueries(); },
    onError: () => toast.error("Could not post update"),
  });
  const del = useMutation({ mutationFn: (i: number) => apiDelete(`/admin/current-affairs/${id}/updates/${i}`), onSuccess: load });
  if (!canEdit) return null;
  return (
    <>
      <button data-testid={`admin-live-updates-${id}`} onClick={() => { setOpen(true); void load(); }} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"><Radio className="size-3.5" /> Live</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="live-updates-dialog">
          <DialogHeader><DialogTitle className="font-heading">Live updates — {story?.title}</DialogTitle></DialogHeader>
          <Textarea data-testid="live-update-text" placeholder="What just happened? (posted with the current time; story is marked LIVE)" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex items-center gap-2">
            {canUpload && <UploadButton accept="image/*" label={media ? "Image attached" : "Attach image"} onUploaded={(f) => setMedia(f.url)} />}
            <Button data-testid="live-update-post" className="ml-auto rounded-full bg-rose-600 hover:bg-rose-700" disabled={!text.trim() || post.isPending} onClick={() => post.mutate()}>Post update</Button>
          </div>
          <ol className="space-y-2">
            {story?.updates.map((u, i) => (
              <li key={i} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-sm">
                <span className="font-mono text-xs text-rose-600">{new Date(`${u.time}${u.time.endsWith("Z") ? "" : "Z"}`).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
                <span className="flex-1">{u.text}</span>
                {canDelete && <button onClick={() => del.mutate(i)} className="text-rose-500"><Trash2 className="size-4" /></button>}
              </li>
            ))}
          </ol>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DuplicateBoardButton({ id }: { id: string }) {
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  const qc = useQueryClient();
  const dup = useMutation({
    mutationFn: () => apiPost(`/admin/boards/${id}/duplicate?with_posts=false`),
    onSuccess: () => { toast.success("Desk duplicated — edit its name & slug"); qc.invalidateQueries(); },
    onError: () => toast.error("Could not duplicate"),
  });
  if (me?.role === "manager" && !access?.permissions?.["exam-notifications"]?.can_create) return null;
  return <button data-testid={`admin-duplicate-${id}`} onClick={() => dup.mutate()} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50"><Copy className="size-3.5" /> Duplicate</button>;
}
