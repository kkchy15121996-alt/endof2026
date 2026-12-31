import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, CirclePlay } from "lucide-react";
import { apiGet } from "@/lib/api";

type Enrollment = {
  id: string;
  batch_id: string;
  title: string;
  teacher_name: string;
  description: string;
  category: string;
  cover_image_url: string;
  lessons: { title: string; url: string }[];
  modules: { title: string }[];
  paid_at?: string;
};
const youtubeId = (value: string) => {
  try {
    const url = new URL(value);
    const parts = url.pathname.split("/").filter(Boolean);
    const id = url.searchParams.get("v") || (["embed", "shorts", "live"].includes(parts[0] || "") ? parts[1] : url.hostname === "youtu.be" ? parts[0] : "");
    return /^[\w-]{11}$/.test(id || "") ? id || "" : "";
  } catch { return ""; }
};

export default function MyEnrolledBatches() {
  const [playing, setPlaying] = useState("");
  const query = useQuery({
    queryKey: ["batches", "my-enrollments"],
    queryFn: () => apiGet<{ enrollments: Enrollment[] }>("/batches/enrollments/me"),
    staleTime: 15000,
  });
  const enrollments = query.data?.enrollments ?? [];
  return <section className="overflow-hidden rounded-3xl border border-indigo-100 bg-white shadow-sm" data-testid="dashboard-enrolled-batches">
    <div className="flex items-center justify-between gap-3 border-b border-indigo-50 p-4 sm:p-5"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-2xl bg-indigo-50 text-indigo-700"><BookOpen className="size-5"/></span><div><h2 className="font-heading text-lg font-black">My Enrolled Batches</h2><p className="text-xs text-slate-500">Your teacher courses, lessons and module notes.</p></div></div><span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">{enrollments.length} active</span></div>
    {query.isError && <p role="alert" className="p-4 text-sm text-rose-700">Your enrolled batches could not be loaded.</p>}
    <div className="divide-y divide-slate-100">{enrollments.map((enrollment) => <article key={enrollment.id} className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-3">{enrollment.cover_image_url && <img src={enrollment.cover_image_url} alt="" loading="lazy" decoding="async" className="size-16 rounded-xl object-cover"/>}<div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-widest text-indigo-700">{enrollment.category} · {enrollment.teacher_name}</p><h3 className="mt-1 font-heading text-base font-bold">{enrollment.title}</h3><p className="mt-1 line-clamp-2 text-xs text-slate-500">{enrollment.description}</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-bold text-emerald-700">Enrolled</span></div>
      {enrollment.modules?.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{enrollment.modules.map((module, index) => <span key={`${module.title}-${index}`} className="rounded-full bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{module.title}</span>)}</div>}
      {enrollment.lessons?.length > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{enrollment.lessons.map((lesson, index) => {
        const id = youtubeId(lesson.url);
        const lessonKey = `${enrollment.id}:${index}`;
        return id ? <div key={lessonKey} className="overflow-hidden rounded-xl border border-slate-100 bg-slate-50">
          {playing === lessonKey ? <div className="relative aspect-video"><iframe title={lesson.title} src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`} allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" className="absolute inset-0 h-full w-full border-0"/></div> : <button type="button" onClick={() => setPlaying(lessonKey)} className="flex w-full items-center gap-3 p-3 text-left"><span className="grid size-9 place-items-center rounded-lg bg-rose-50 text-rose-600"><CirclePlay className="size-5"/></span><span className="min-w-0 flex-1 truncate text-xs font-bold">{lesson.title}</span><span className="text-[10px] font-bold text-indigo-700">Play</span></button>}
        </div> : <a key={lessonKey} href={lesson.url} target="_blank" rel="noreferrer" className="rounded-xl border border-slate-100 p-3 text-xs font-semibold text-indigo-700">{lesson.title} ↗</a>;
      })}</div>}
    </article>)}
    {!enrollments.length && !query.isLoading && !query.isError && <p className="p-7 text-center text-sm text-slate-500">No course enrollments yet. Visit a teacher channel and choose Join / Batch to get started.</p>}
    {query.isLoading && <div className="animate-pulse p-7 text-center text-sm text-slate-400">Loading your course library…</div>}
    </div>
  </section>;
}
