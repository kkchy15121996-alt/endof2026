import { useEffect, useMemo, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Highlight from "@tiptap/extension-highlight";
import { ArrowDown, ArrowUp, Eye, EyeOff, ExternalLink, Plus, Rocket, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link as RouterLink } from "react-router-dom";
import { apiGet, apiPut } from "@/lib/api";

type BlockType = "hero" | "rich-text" | "batches" | "products" | "videos" | "social";
type PageBlock = { id: string; type: BlockType; title: string; content: string; visible: boolean; cta_label: string; cta_url: string; image_url: string };
type Layout = { blocks: PageBlock[] };
type PartnerRef = { id: string; teacher_name: string; brand_name: string; slug?: string };
const blockTypes: { type: BlockType; label: string }[] = [
  { type: "hero", label: "Hero announcement" },
  { type: "rich-text", label: "Rich text / story" },
  { type: "batches", label: "Join / Batch explorer" },
  { type: "products", label: "Featured offers & products" },
  { type: "videos", label: "Videos & CBT tests" },
  { type: "social", label: "Social links bar" },
];
const emptyLayout: Layout = { blocks: [] };
const input = "h-10 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100";
const safeHtml = (html: string) => {
  if (typeof DOMParser === "undefined") return "";
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const allowed = new Set(["P", "BR", "H1", "H2", "H3", "STRONG", "B", "EM", "I", "UL", "OL", "LI", "BLOCKQUOTE", "A", "IMG", "MARK", "CODE", "PRE"]);
  const visit = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (!allowed.has(child.tagName)) { child.remove(); continue; }
      for (const attribute of Array.from(child.attributes)) {
        if (child.tagName === "A" && attribute.name === "href" && child.getAttribute("href")?.startsWith("https://")) continue;
        if (child.tagName === "IMG" && attribute.name === "src" && child.getAttribute("src")?.startsWith("https://")) continue;
        if ((child.tagName === "A" && attribute.name === "target") || (child.tagName === "IMG" && ["alt", "width", "height"].includes(attribute.name))) continue;
        child.removeAttribute(attribute.name);
      }
      if (child.tagName === "A") { child.setAttribute("rel", "noopener noreferrer"); child.setAttribute("target", "_blank"); }
      visit(child);
    }
  };
  visit(parsed.body);
  return parsed.body.innerHTML;
};

function newBlock(type: BlockType): PageBlock {
  return {
    id: globalThis.crypto?.randomUUID?.() || `block-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    type,
    title: type === "hero" ? "New course announcement" : blockTypes.find((item) => item.type === type)?.label || "New section",
    content: type === "rich-text" ? "<p>Start writing your story, course guide, or announcement here.</p>" : "",
    visible: true,
    cta_label: type === "hero" ? "Explore courses" : "",
    cta_url: "",
    image_url: "",
  };
}

function externalLinks(content: string) {
  return content.split(/\r?\n/).flatMap((line) => {
    const [label, value] = line.split("|");
    const href = (value ?? label).trim();
    try {
      const url = new URL(href);
      return url.protocol === "https:" ? [{ label: (value ? label : url.hostname).trim() || url.hostname, href: url.href }] : [];
    } catch {
      return [];
    }
  });
}

function RichEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Link.configure({ openOnClick: false, protocols: ["https"] }),
      Image.configure({ allowBase64: false }),
      Highlight,
    ],
    content: value,
    onUpdate: ({ editor: current }) => onChange(current.getHTML()),
  });
  useEffect(() => {
    if (editor && editor.getHTML() !== value) editor.commands.setContent(value || "<p></p>", { emitUpdate: false });
  }, [editor, value]);
  if (!editor) return <div className="min-h-28 animate-pulse rounded-xl bg-slate-100"/>;
  const controls = [
    ["Bold", () => editor.chain().focus().toggleBold().run()],
    ["Italic", () => editor.chain().focus().toggleItalic().run()],
    ["Heading", () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
    ["Bullets", () => editor.chain().focus().toggleBulletList().run()],
    ["Highlight", () => editor.chain().focus().toggleHighlight().run()],
    ["Link", () => { const url = window.prompt("Paste an HTTPS link"); if (url?.startsWith("https://")) editor.chain().focus().setLink({ href: url }).run(); }],
    ["Image URL", () => { const url = window.prompt("Paste an external HTTPS image URL"); if (url?.startsWith("https://")) editor.chain().focus().setImage({ src: url }).run(); }],
  ];
  return <div className="overflow-hidden rounded-xl border border-slate-200">
    <div className="flex flex-wrap gap-1 border-b bg-slate-50 p-2">{controls.map(([label, action]) => <button key={String(label)} type="button" onClick={action as () => void} className="rounded-lg border bg-white px-2 py-1 text-[11px] font-bold hover:bg-indigo-50">{String(label)}</button>)}</div>
    <EditorContent editor={editor} className="prose prose-sm min-h-36 max-w-none p-3 focus:outline-none [&_.tiptap]:min-h-28 [&_.tiptap]:outline-none"/>
  </div>;
}

export default function PartnerPageBuilder({ mode }: { mode: "partner" | "admin" }) {
  const admin = mode === "admin";
  const [selectedPartner, setSelectedPartner] = useState("");
  const [layout, setLayout] = useState<Layout>(emptyLayout);
  const partners = useQuery({
    queryKey: ["admin", "partner-page-layouts"],
    queryFn: () => apiGet<{ partners: PartnerRef[] }>("/admin/partner-page-layouts"),
    enabled: admin,
  });
  const partnerList = partners.data?.partners ?? [];
  useEffect(() => {
    if (admin && !selectedPartner && partnerList.length) setSelectedPartner(partnerList[0].id);
  }, [admin, selectedPartner, partnerList]);
  const partnerProfile = useQuery({
    queryKey: ["partner", "profile", "page-builder"],
    queryFn: () => apiGet<{ creator_slug: string }>("/partner/profile"),
    enabled: !admin,
  });
  const layoutQuery = useQuery({
    queryKey: ["partner-page-layout", mode, selectedPartner],
    queryFn: () => apiGet<Layout>(admin ? `/admin/partner-page-layouts/${encodeURIComponent(selectedPartner)}` : "/partner/page-layout"),
    enabled: !admin || !!selectedPartner,
  });
  useEffect(() => { if (layoutQuery.data) setLayout({ blocks: layoutQuery.data.blocks ?? [] }); }, [layoutQuery.data]);
  const save = useMutation({
    mutationFn: () => apiPut(admin ? `/admin/partner-page-layouts/${encodeURIComponent(selectedPartner)}` : "/partner/page-layout", layout),
    onSuccess: () => toast.success("Storefront changes published"),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not publish storefront"),
  });
  const publicPath = useMemo(() => {
    if (admin) {
      const selected = partnerList.find((item) => item.id === selectedPartner);
      return selected?.slug ? `/teacher/${selected.slug}` : "";
    }
    return partnerProfile.data?.creator_slug ? `/teacher/${partnerProfile.data.creator_slug}` : "";
  }, [admin, partnerList, selectedPartner, partnerProfile.data?.creator_slug]);
  const edit = (id: string, patch: Partial<PageBlock>) => setLayout((current) => ({ blocks: current.blocks.map((block) => block.id === id ? { ...block, ...patch } : block) }));
  const move = (index: number, direction: -1 | 1) => setLayout((current) => {
    const target = index + direction;
    if (target < 0 || target >= current.blocks.length) return current;
    const blocks = [...current.blocks];
    [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
    return { blocks };
  });

  return <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm" data-testid="partner-page-builder">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-widest text-indigo-700">Visual storefront studio</p><h2 className="font-heading text-2xl font-black">Customize My Storefront / Channel Page</h2><p className="mt-1 text-sm text-slate-500">Build and reorder page sections. Changes publish to your public Creator Hub; media stays on its original HTTPS host.</p></div>
      <div className="flex gap-2">{publicPath && <RouterLink to={publicPath} target="_blank" className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold"><ExternalLink className="size-4"/>Preview live page</RouterLink>}<button type="button" disabled={save.isPending || (admin && !selectedPartner)} onClick={() => save.mutate()} className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Rocket className="size-4"/>{save.isPending ? "Publishing…" : "Publish changes"}</button></div>
    </div>
    {admin && <label className="block max-w-xl text-xs font-semibold">Partner / Creator<select className={`${input} mt-1`} value={selectedPartner} onChange={(event) => setSelectedPartner(event.target.value)}><option value="">Choose a partner</option>{partnerList.map((partner) => <option key={partner.id} value={partner.id}>{partner.teacher_name} · {partner.brand_name}</option>)}</select></label>}
    <div className="flex flex-wrap gap-2">{blockTypes.map((item) => <button key={item.type} type="button" onClick={() => setLayout((current) => ({ blocks: [...current.blocks, newBlock(item.type)] }))} className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800"><Plus className="size-3.5"/>{item.label}</button>)}</div>
    {layoutQuery.isError && <p role="alert" className="text-sm text-rose-700">Could not load this page layout.</p>}
    <div className="space-y-3">{layout.blocks.map((block, index) => <article key={block.id} className={`rounded-2xl border p-4 ${block.visible ? "border-slate-200 bg-white" : "border-dashed border-slate-300 bg-slate-50 opacity-70"}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2"><span className="mr-auto rounded-full bg-slate-100 px-3 py-1 text-xs font-bold">{blockTypes.find((item) => item.type === block.type)?.label}</span><button type="button" disabled={index === 0} onClick={() => move(index, -1)} aria-label="Move block up" className="rounded-lg border p-2 disabled:opacity-30"><ArrowUp className="size-4"/></button><button type="button" disabled={index === layout.blocks.length - 1} onClick={() => move(index, 1)} aria-label="Move block down" className="rounded-lg border p-2 disabled:opacity-30"><ArrowDown className="size-4"/></button><button type="button" onClick={() => edit(block.id, { visible: !block.visible })} aria-label={block.visible ? "Hide block" : "Show block"} className="rounded-lg border p-2">{block.visible ? <Eye className="size-4"/> : <EyeOff className="size-4"/>}</button><button type="button" onClick={() => setLayout((current) => ({ blocks: current.blocks.filter((item) => item.id !== block.id) }))} aria-label="Delete block" className="rounded-lg border p-2 text-rose-700"><Trash2 className="size-4"/></button></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Section title<input className={`${input} mt-1`} value={block.title} onChange={(event) => edit(block.id, { title: event.target.value })}/></label>{(block.type === "hero" || block.type === "products" || block.type === "videos") && <label className="text-xs font-semibold">External image URL<input className={`${input} mt-1`} value={block.image_url} onChange={(event) => edit(block.id, { image_url: event.target.value })} placeholder="https://…"/></label>}</div>
      {block.type === "rich-text" ? <div className="mt-3"><RichEditor value={block.content} onChange={(content) => edit(block.id, { content })}/></div> : <label className="mt-3 block text-xs font-semibold">Section description / content<textarea className="mt-1 min-h-24 w-full rounded-xl border border-slate-200 p-3 text-sm" value={block.content} onChange={(event) => edit(block.id, { content: event.target.value })} placeholder={["social", "videos"].includes(block.type) ? "One link per line: Label|https://…" : "Add a short description for visitors…"}/></label>}
      {(block.type === "hero" || block.type === "products" || block.type === "social") && <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">CTA label<input className={`${input} mt-1`} value={block.cta_label} onChange={(event) => edit(block.id, { cta_label: event.target.value })}/></label><label className="text-xs font-semibold">CTA HTTPS URL<input className={`${input} mt-1`} value={block.cta_url} onChange={(event) => edit(block.id, { cta_url: event.target.value })} placeholder="https://…"/></label></div>}
      {block.type === "rich-text" && <div className="prose prose-sm mt-3 max-w-none rounded-xl bg-slate-50 p-3" dangerouslySetInnerHTML={{ __html: safeHtml(block.content) }}/>}
    </article>)}</div>
    {!layout.blocks.length && <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Add the blocks you want on your public course storefront.</div>}
  </section>;
}

export function PublicPartnerBlocks({ layout }: { layout?: Layout }) {
  const blocks = (layout?.blocks ?? []).filter((block) => block.visible);
  if (!blocks.length) return null;
  return <section className="space-y-4" data-testid="public-partner-page-blocks">{blocks.map((block) => <article key={block.id} className="overflow-hidden rounded-3xl border border-white/50 bg-white/75 p-5 shadow-lg backdrop-blur-xl">
    {block.image_url.startsWith("https://") && <img src={block.image_url} alt="" loading="lazy" decoding="async" className="mb-4 max-h-64 w-full rounded-2xl object-cover"/>}
    <h2 className="font-heading text-xl font-black text-slate-900">{block.title}</h2>
    {block.type === "rich-text" ? <div className="prose prose-sm mt-2 max-w-none" dangerouslySetInnerHTML={{ __html: safeHtml(block.content) }}/> : <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{block.content}</p>}
    {block.type === "batches" && <p className="mt-2 text-xs font-semibold text-indigo-700">Open the Join / Batch button above to browse approved categories and courses.</p>}
    {block.type === "social" && <div className="mt-3 flex flex-wrap gap-2">{externalLinks(block.content).map((link) => <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="rounded-full border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800">{link.label} ↗</a>)}</div>}
    {block.type === "videos" && <div className="mt-3 flex flex-wrap gap-2">{externalLinks(block.content).map((link) => <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="rounded-full border border-rose-100 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">{link.label} ↗</a>)}</div>}
    {block.cta_label && block.cta_url.startsWith("https://") && <a href={block.cta_url} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex rounded-full bg-indigo-600 px-4 py-2 text-xs font-bold text-white">{block.cta_label}</a>}
    {block.type === "products" && !block.cta_url && <RouterLink to="/offers" className="mt-4 inline-flex rounded-full bg-indigo-600 px-4 py-2 text-xs font-bold text-white">Browse marketplace offers ↗</RouterLink>}
  </article>)}</section>;
}
