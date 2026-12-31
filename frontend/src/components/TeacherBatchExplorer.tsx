import { useState } from "react";
import { ChevronDown, ChevronRight, GraduationCap } from "lucide-react";

export type TeacherBatch = {
  id: string;
  title: string;
  description?: string;
  cover_image_url?: string;
  mrp: number;
  offer_price: number;
  category: string;
  sub_category: string;
  valid_till?: string;
  modules?: { title: string }[];
  lessons?: { title: string; url: string }[];
  coin_discount_allowed: boolean;
};

export default function TeacherBatchExplorer({ batches, onEnroll }: { batches: TeacherBatch[]; onEnroll: (batch: TeacherBatch) => void }) {
  const [openFolders, setOpenFolders] = useState<Set<string>>(() => new Set());
  const [openBatch, setOpenBatch] = useState("");
  const groups = new Map<string, Map<string, TeacherBatch[]>>();
  for (const batch of batches) {
    const category = batch.category || "General";
    const subCategory = batch.sub_category || "Other courses";
    if (!groups.has(category)) groups.set(category, new Map());
    const subgroups = groups.get(category)!;
    if (!subgroups.has(subCategory)) subgroups.set(subCategory, []);
    subgroups.get(subCategory)!.push(batch);
  }
  const toggle = (id: string) => setOpenFolders((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  return <section id="teacher-batch-explorer" className="space-y-3 rounded-3xl border border-white/45 bg-white/80 p-4 shadow-xl backdrop-blur-xl sm:p-5" data-testid="teacher-batch-explorer">
    <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-widest text-indigo-700">Teacher course marketplace</p><h2 className="font-heading text-2xl font-black text-slate-900">Join / Batch</h2><p className="mt-1 text-sm text-slate-600">Browse Category → Sub-category → Batch. Lessons remain hosted by the teacher.</p></div><span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800">{batches.length} approved courses</span></div>
    {[...groups.entries()].map(([category, subcategories]) => {
      const categoryKey = `category:${category}`;
      return <article key={category} className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
        <button type="button" onClick={() => toggle(categoryKey)} aria-expanded={openFolders.has(categoryKey)} className="flex w-full items-center gap-2 p-4 text-left font-bold text-slate-900">
          {openFolders.has(categoryKey) ? <ChevronDown className="size-4"/> : <ChevronRight className="size-4"/>}<span className="min-w-0 flex-1">{category}</span><span className="text-xs text-slate-500">{[...subcategories.values()].reduce((count, list) => count + list.length, 0)} courses</span>
        </button>
        {openFolders.has(categoryKey) && <div className="space-y-2 border-t p-3">{[...subcategories.entries()].map(([subcategory, items]) => {
          const subcategoryKey = `subcategory:${category}:${subcategory}`;
          return <div key={subcategoryKey} className="rounded-xl border border-slate-200 bg-slate-50">
            <button type="button" onClick={() => toggle(subcategoryKey)} aria-expanded={openFolders.has(subcategoryKey)} className="flex w-full items-center gap-2 p-3 text-left text-sm font-semibold">
              {openFolders.has(subcategoryKey) ? <ChevronDown className="size-4"/> : <ChevronRight className="size-4"/>}<span className="flex-1">{subcategory}</span><span className="text-xs text-slate-500">{items.length}</span>
            </button>
            {openFolders.has(subcategoryKey) && <div className="space-y-2 border-t p-3">{items.map((batch) => <article key={batch.id} className="overflow-hidden rounded-xl border bg-white">
              {batch.cover_image_url && <img src={batch.cover_image_url} alt="" loading="lazy" decoding="async" className="h-32 w-full object-cover"/>}
              <button type="button" onClick={() => setOpenBatch((current) => current === batch.id ? "" : batch.id)} aria-expanded={openBatch === batch.id} className="flex w-full min-w-0 items-center gap-3 p-3 text-left">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><GraduationCap className="size-5"/></span><span className="min-w-0 flex-1"><span className="block font-bold text-slate-900">{batch.title}</span><span className="mt-1 block text-xs text-slate-500">{batch.mrp > batch.offer_price && <s className="mr-2">₹{batch.mrp}</s>}<b className="text-indigo-700">₹{batch.offer_price}</b>{batch.valid_till && <span> · Valid until {batch.valid_till}</span>}</span></span><ChevronDown className={`size-4 transition-transform ${openBatch === batch.id ? "rotate-180" : ""}`}/>
              </button>
              {openBatch === batch.id && <div className="border-t p-3"><p className="whitespace-pre-wrap text-sm text-slate-600">{batch.description || "Teacher-led course with structured modules and linked lessons."}</p>
                {!!batch.modules?.length && <div className="mt-3"><h3 className="text-xs font-bold uppercase text-slate-500">Course modules</h3><ul className="mt-1 list-inside list-disc text-sm text-slate-700">{batch.modules.map((module, index) => <li key={`${module.title}-${index}`}>{module.title}</li>)}</ul></div>}
                {!!batch.lessons?.length && <div className="mt-3"><h3 className="text-xs font-bold uppercase text-slate-500">YouTube lessons</h3><div className="mt-1 flex flex-wrap gap-2">{batch.lessons.map((lesson, index) => <a key={`${lesson.url}-${index}`} href={lesson.url} target="_blank" rel="noreferrer" className="rounded-full border px-3 py-1.5 text-xs font-semibold text-indigo-700">{lesson.title} ↗</a>)}</div></div>}
                <button type="button" onClick={() => onEnroll(batch)} className="mt-4 rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white">Enroll Now · ₹{batch.offer_price}</button>
              </div>}
            </article>)}</div>}
          </div>;
        })}</div>}
      </article>;
    })}
    {!batches.length && <p className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-8 text-center text-sm text-slate-500">No approved batches are published for this teacher yet.</p>}
  </section>;
}
