import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Link } from "react-router-dom";
import { FileText, Headphones, Image as ImageIcon, Lock, PlayCircle, BookOpen } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { Material } from "@/lib/types";
import { PageLoader } from "@/components/AppShell";
import { MediaView } from "@/components/Media";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const KINDS = [
  { v: "", l: "All", icon: BookOpen }, { v: "video", l: "Video Lectures", icon: PlayCircle },
  { v: "audio", l: "Audio", icon: Headphones }, { v: "pdf", l: "PDF Notes", icon: FileText },
  { v: "image", l: "Infographics", icon: ImageIcon }, { v: "article", l: "Articles", icon: BookOpen },
];

export default function StudyMaterial() {
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState<Material | null>(null);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["materials", kind],
    queryFn: () => apiGet<Material[]>(kind ? `/materials?kind=${kind}` : "/materials"),
  });

  return (
    <div className="space-y-6" data-testid="study-material-page">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Study Material</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight text-slate-900">Lectures, notes & infographics.</h1>
      </div>
      <div className="flex flex-wrap gap-2">
        {KINDS.map(({ v, l, icon: Icon }) => (
          <button key={l} data-testid={`material-filter-${v || "all"}`} onClick={() => setKind(v)}
            className={cn("flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
              kind === v ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-sky-300")}>
            <Icon className="size-4" /> {l}
          </button>
        ))}
      </div>
      {isLoading && <PageLoader label="Loading material" />}
      {isError && <p className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">Material could not load — refresh in a moment.</p>}
      {data?.length === 0 && <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500" data-testid="materials-empty">No material here yet — the admin adds lectures and notes from the control panel.</p>}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map((m, i) => (
          <motion.button key={m.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
            data-testid={`material-card-${m.id}`} onClick={() => setOpen(m)}
            className="group overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-left shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-[0_8px_24px_-8px_rgba(15,23,42,0.12)]">
            <div className="relative flex aspect-video items-center justify-center bg-gradient-to-br from-sky-100 to-emerald-50">
              {m.thumbnail_url ? <img src={m.thumbnail_url} alt={m.title} className="h-full w-full object-cover" loading="lazy" />
                : m.kind === "image" && m.url ? <img src={m.url} alt={m.title} className="h-full w-full object-cover" loading="lazy" />
                : (() => { const K = KINDS.find((k) => k.v === m.kind)?.icon ?? PlayCircle; return <K className="size-12 text-sky-400 transition-transform group-hover:scale-110" />; })()}
              <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2 py-0.5 text-xs font-semibold text-sky-800">{m.kind}</span>
              {m.locked && <span className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-slate-900" data-testid={`material-locked-${m.id}`}><Lock className="size-3" /> Premium</span>}
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-400">{m.subject}</p>
              <h2 className="mt-1 font-heading text-lg leading-snug text-slate-900">{m.title}</h2>
              <p className="mt-1 line-clamp-2 text-sm text-slate-500">{m.description}</p>
            </div>
          </motion.button>
        ))}
      </div>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" data-testid="material-viewer">
          <DialogHeader><DialogTitle className="font-heading">{open?.title}</DialogTitle></DialogHeader>
          {open && (
            <div className="space-y-4">
              {open.locked && <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900" data-testid="material-locked-notice">This lesson is part of a paid course. <Link to="/courses" className="font-bold underline">Unlock it</Link> to watch or read.</div>}
              {open.url && open.kind !== "article" && <MediaView item={{ kind: open.kind, url: open.url, caption: "" }} />}
              {open.description && <p className="text-sm text-slate-600">{open.description}</p>}
              {open.body && <div className="space-y-3 text-[15px] leading-relaxed text-slate-700">{open.body.split("\n\n").map((p, i) => <p key={i}>{p}</p>)}</div>}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
