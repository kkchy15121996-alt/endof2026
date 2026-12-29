import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookOpen, CalendarDays } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { useLang, withLang } from "@/lib/lang";
import type { AttemptResult, CurrentAffair, CurrentAffairDetail } from "@/lib/types";
import { PageLoader } from "@/components/AppShell";
import Mcq from "@/components/Mcq";
import { useMe } from "@/hooks/useMe";
import { MediaView } from "@/components/Media";
import { LiveDot, SECTION_COLOR, sectionLabel } from "@/pages/CurrentAffairs";

export default function CaArticle() {
  const { caId } = useParams<{ caId: string }>();
  const lang = useLang();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const detail = useQuery({
    queryKey: ["current-affairs", "detail", caId, lang],
    queryFn: () => apiGet<CurrentAffairDetail>(withLang(`/current-affairs/${caId}`, lang)),
    refetchInterval: 30_000,
  });
  const section = detail.data?.affair.section;
  const related = useQuery({
    queryKey: ["current-affairs", "related", section, lang],
    queryFn: () => apiGet<CurrentAffair[]>(withLang(`/current-affairs?section=${encodeURIComponent(section ?? "")}&limit=6`, lang)),
    enabled: !!section,
  });
  const markRead = useMutation({
    mutationFn: () => apiPost(`/current-affairs/${caId}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dashboard"] }),
  });
  // Only signed-in readers get progress tracked; anonymous readers just read.
  useEffect(() => { if (caId && me) markRead.mutate(); }, [caId, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (detail.isLoading) return <PageLoader label="Opening the story" />;
  if (detail.isError || !detail.data) return <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500" data-testid="ca-article-error">Story not found. <Link to="/current-affairs" className="text-sky-700">Back to the news desk</Link></p>;

  const a = detail.data.affair;
  const color = SECTION_COLOR[a.section] ?? "#0284C7";
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12" data-testid="ca-article-page">
      <article className="lg:col-span-8">
        <Link to="/current-affairs" data-testid="ca-article-back" className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> News Desk</Link>
        <p className="mt-4 flex items-center gap-2 text-xs font-black uppercase tracking-[0.2em]" style={{ color }}>{a.is_live && <LiveDot label={lang === "hi" ? "लाइव अपडेट" : "Live updates"} />}{sectionLabel(a.section, lang)} · {a.category}</p>
        <h1 className="mt-2 font-heading text-4xl font-bold leading-tight text-slate-900 sm:text-5xl" data-testid="ca-article-title">{a.title}</h1>
        <p className="mt-4 border-l-4 pl-4 text-lg leading-relaxed text-slate-600" style={{ borderColor: color }}>{a.summary}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-y border-slate-200 py-3 text-xs text-slate-500">
          <span className="flex items-center gap-1"><CalendarDays className="size-3.5" /> {a.date}</span>
          <span>Source: {a.source}</span>
          {a.gs_tags.map((g) => <span key={g} className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">{g}</span>)}
        </div>
        {a.updates.length > 0 && (
          <section className="mt-6 rounded-2xl border-2 border-rose-200 bg-white p-5" data-testid="ca-live-timeline">
            <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.2em] text-rose-600"><LiveDot label={lang === "hi" ? "लाइव" : "Live"} /> {lang === "hi" ? "ताज़ा अपडेट" : "Live updates"}</p>
            <ol className="relative mt-4 space-y-5 border-l-2 border-rose-200 pl-6">
              {a.updates.map((u, i) => (
                <li key={i} className="relative" data-testid={`ca-live-update-${i}`}>
                  <span className={`absolute -left-[31px] top-1 size-3.5 rounded-full border-2 border-white ${i === 0 ? "animate-pulse bg-rose-600" : "bg-rose-300"}`} />
                  <time className="font-mono text-xs font-bold text-rose-600">{new Date(u.time.endsWith("Z") || u.time.includes("+") ? u.time : `${u.time}Z`).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} · {new Date(u.time.endsWith("Z") || u.time.includes("+") ? u.time : `${u.time}Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</time>
                  <p className="mt-1 text-[15px] leading-relaxed text-slate-800">{u.text}</p>
                  {u.media_url && <img src={u.media_url} alt="" className="mt-2 max-h-72 rounded-xl object-cover" />}
                </li>
              ))}
            </ol>
          </section>
        )}
        {a.media.length > 0 && (
          <div className="mt-6 space-y-4" data-testid="ca-article-media">{a.media.map((m, i) => <MediaView key={i} item={m} testid={`ca-media-item-${i}`} />)}</div>
        )}
        <div className="mt-6 space-y-5 text-[17px] leading-8 text-slate-800 first-letter:float-left first-letter:mr-2 first-letter:font-heading first-letter:text-6xl first-letter:font-bold first-letter:leading-[0.9]" data-testid="ca-article-body">
          {a.body.split("\n\n").map((p, i) => <p key={i}>{p}</p>)}
        </div>
        <div className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-emerald-700">{lang === "hi" ? "मुख्य परीक्षा हेतु प्रमुख बिंदु" : "Mains-ready key points"}</p>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-slate-800">{a.key_points.map((k, i) => <li key={i}>{k}</li>)}</ul>
        </div>
        {detail.data.questions.map((q) => (
          <div key={q.id} className="mt-8 rounded-2xl border border-slate-200 bg-white p-6" data-testid={`ca-mcq-${q.id}`}>
            <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-[0.18em] text-sky-700"><BookOpen className="size-4" /> {lang === "hi" ? "इस ख़बर पर प्रश्न" : "Test yourself on this story"}</p>
            <p className="mt-3 whitespace-pre-line text-[15px] font-medium leading-relaxed text-slate-900">{q.question_text}</p>
            <Mcq question={q} testIdPrefix={`ca-mcq-${q.id}`} checkFn={(selected) => apiPost<AttemptResult>(withLang(`/questions/${q.id}/attempt`, lang), { selected })} />
          </div>
        ))}
      </article>
      <aside className="lg:col-span-4">
        <div className="sticky top-24 rounded-2xl border border-slate-200 bg-white" data-testid="ca-related">
          <h3 className="border-b-2 px-5 py-3 text-sm font-black uppercase tracking-widest" style={{ borderColor: color, color }}>{lang === "hi" ? "इसी खंड से और" : `More from ${a.section}`}</h3>
          <ul className="divide-y divide-slate-100">
            {related.data?.filter((r) => r.id !== a.id).map((r) => (
              <li key={r.id}><Link to={`/current-affairs/${r.id}`} data-testid={`ca-related-${r.id}`} className="block px-5 py-3 text-sm font-semibold leading-snug text-slate-800 hover:bg-slate-50 hover:text-sky-700">{r.title}<span className="mt-0.5 block text-xs font-normal text-slate-400">{r.date}</span></Link></li>
            ))}
            {related.isLoading && <li className="px-5 py-4 text-sm text-slate-400">{lang === "hi" ? "लोड हो रहा है…" : "Loading…"}</li>}
            {related.data && related.data.filter((r) => r.id !== a.id).length === 0 && <li className="px-5 py-4 text-sm text-slate-400">No other stories in this section yet.</li>}
          </ul>
        </div>
      </aside>
    </div>
  );
}
