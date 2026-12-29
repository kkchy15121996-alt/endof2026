import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, ExternalLink, FileText, Search, Star } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { BoardPage, BoardPost, KV, NotifCategory, NotifDetail, NotifPage, NotifSettings } from "@/lib/types";
import { PageLoader } from "@/components/AppShell";
import { MediaView } from "@/components/Media";
import { LiveDot } from "@/pages/CurrentAffairs";
import { FollowButton } from "@/pages/Alerts";
import { useAlertPrefs } from "@/hooks/useAccess";
import { useSite } from "@/hooks/useSite";
import { EligibilityMatchBadge, getExamTargetMatch, isCurrentExamNotification, isProfileEligible, NotificationEligibilityCard, useProfileAndRules } from "@/components/ExamEligibility";

const NA = "Not Available";
export const STATUSES = ["Upcoming", "Application Open", "Closing Soon", "Application Closed", "Admit Card Released", "Examination Completed", "Result Declared"];
const STATUS_STYLE: Record<string, string> = {
  "Application Open": "bg-emerald-100 text-emerald-800", "Closing Soon": "bg-orange-100 text-orange-800 animate-pulse", Upcoming: "bg-sky-100 text-sky-800",
  "Application Closed": "bg-slate-200 text-slate-700", "Admit Card Released": "bg-violet-100 text-violet-800", "Examination Completed": "bg-slate-100 text-slate-600",
  "Result Declared": "bg-amber-100 text-amber-800", Archived: "bg-slate-100 text-slate-500",
};
const fmt = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : d || NA);

export function StatusChip({ status }: { status: string }) {
  if (!status || status === NA) return null;
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLE[status] ?? "bg-slate-100 text-slate-600"}`} data-testid="notif-status">{status}</span>;
}

export function NotifCard({ p, slug, followed = false }: { p: BoardPost; slug: string; followed?: boolean }) {
  return (
    <article className={`group flex flex-col rounded-2xl border bg-white p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg ${p.important ? "border-rose-300" : "border-slate-200"}`} data-testid={`notif-card-${p.id}`}>
      <div className="flex items-start gap-3">
        {p.logo_url && <img src={p.logo_url} alt={p.org} className="size-11 shrink-0 rounded-lg border object-contain" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {followed && <Star className="size-3.5 fill-amber-400 text-amber-500" />}{p.org || NA} · {p.category}
            {p.featured && <span className="rounded bg-amber-400 px-1 text-[9px] text-slate-900">FEATURED</span>}
            {p.is_new && <span className="animate-pulse rounded bg-rose-600 px-1 text-[9px] text-white">NEW</span>}
            <EligibilityMatchBadge post={p} />
          </div>
          <h3 className="mt-1 font-heading text-lg font-bold leading-snug text-slate-900 group-hover:text-sky-700">{p.title}</h3>
        </div>
      </div>
      {p.short_description && <p className="mt-2 line-clamp-2 text-sm text-slate-600">{p.short_description}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
        <span>Notified: <b className="text-slate-700">{fmt(p.release_date || p.post_date)}</b></span>
        <span>Last date: <b className="text-rose-600">{fmt(p.last_date)}</b></span>
        <StatusChip status={p.status} />
      </div>
      <Link to={`/desk/${slug}/${p.slug || p.id}`} data-testid={`notif-view-${p.id}`} className="mt-4 w-fit rounded-full bg-sky-600 px-4 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700">View Details</Link>
    </article>
  );
}

export function Desk() {
  const { slug = "" } = useParams<{ slug: string }>();
  const { data: site } = useSite();
  const heroRef = useRef<HTMLDivElement>(null);
  const [heroSpot, setHeroSpot] = useState({ x: 50, y: 50 });
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [f, setF] = useState({ category: "", year: "", status: "", sort: "newest" });
  const [recommended, setRecommended] = useState(false);
  useEffect(() => { const id = setTimeout(() => setDebounced(q), 300); return () => clearTimeout(id); }, [q]);
  const { data, isLoading, isError } = useQuery({ queryKey: ["desk", slug], queryFn: () => apiGet<BoardPage>(`/boards/${slug}`), refetchInterval: 60_000 });
  const { data: cats } = useQuery({ queryKey: ["notif-categories"], queryFn: () => apiGet<NotifCategory[]>("/notif-categories") });
  const { data: settings } = useQuery({ queryKey: ["notif-settings"], queryFn: () => apiGet<NotifSettings>("/notif-settings") });
  const { data: prefs } = useAlertPrefs();
  const { user, profile, rules } = useProfileAndRules();
  const followed = new Set(prefs?.exams ?? []);
  const params = new URLSearchParams({ board: slug, sort: f.sort, ...(debounced && { q: debounced }), ...(f.category && { category: f.category }), ...(f.year && { year: f.year }), ...(f.status && { status: f.status }) });
  params.set("size", "50");
  const list = useInfiniteQuery({
    queryKey: ["notifications", params.toString()], initialPageParam: 1,
    queryFn: ({ pageParam }) => apiGet<NotifPage>(`/notifications?${params.toString()}&page=${pageParam}`),
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
  });
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  useEffect(() => {
    if (recommended && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [recommended, hasNextPage, isFetchingNextPage, fetchNextPage]);
  if (isLoading) return <PageLoader label="Opening the desk" />;
  if (isError || !data) return <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500" data-testid="desk-error">Desk not found.</p>;
  const { board } = data;
  const hidden = new Set(settings?.hidden_categories ?? []);
  const boxes = (board.categories.length ? board.categories : (cats ?? []).map((c) => c.name)).filter((c) => !hidden.has(c));
  const byFollow = (a: BoardPost, b: BoardPost) => Number(followed.has(b.org)) - Number(followed.has(a.org));
  const live = data.posts.filter((p) => p.is_live || p.is_new || p.important).slice(0, 8);
  const featured = data.posts.filter((p) => p.featured);
  const filtering = !!(debounced || f.category || f.year || f.status || f.sort !== "newest" || recommended);
  const results = list.data?.pages.flatMap((pg) => pg.items) ?? [];
  const recommendedResults = results.filter((post) => isCurrentExamNotification(post)
    && Boolean(profile.data?.dob)
    && getExamTargetMatch(post, profile.data?.target_exams ?? [])
    && profile.data !== undefined
    && isProfileEligible(post, profile.data, rules.data));
  const years = Array.from({ length: 4 }, (_, i) => String(new Date().getFullYear() + 1 - i));
  const sel = "h-10 rounded-full border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-500";
  const examHero = slug === "exam-notifications" ? site?.exam_notifications_hero : null;
  const onHeroMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!examHero?.cursor_glow_enabled || !heroRef.current) return;
    const rect = heroRef.current.getBoundingClientRect();
    setHeroSpot({ x: ((event.clientX - rect.left) / rect.width) * 100, y: ((event.clientY - rect.top) / rect.height) * 100 });
  };

  return (
    <div className="space-y-8" data-testid="desk-page">
      <div ref={heroRef} onMouseMove={onHeroMove} className="relative isolate overflow-hidden rounded-3xl shadow-xl" style={examHero ? { background: `linear-gradient(120deg, ${examHero.primary_color}, ${examHero.secondary_color})`, color: examHero.text_color } : { background: `linear-gradient(120deg, ${board.color}, #0f172a)`, color: "#fff" }}>
        {examHero?.cursor_glow_enabled && <div className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(circle 240px at ${heroSpot.x}% ${heroSpot.y}%, ${examHero.spotlight_color}88, transparent 68%)`, mixBlendMode: "screen" }} />}
        {examHero?.media_type === "image" && examHero.media_url && <img src={examHero.media_url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />}
        {examHero?.media_type === "video" && examHero.media_url && <video src={examHero.media_url} autoPlay muted loop className="absolute inset-0 h-full w-full object-cover opacity-25" />}
        {examHero && <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
          <span className="whitespace-nowrap font-heading text-[10vw] font-black tracking-tight opacity-10" style={{ color: "transparent", WebkitTextStroke: `1px ${examHero.text_color}`, textShadow: `0 0 45px ${examHero.spotlight_color}`, backgroundImage: `radial-gradient(circle 170px at ${heroSpot.x}% ${heroSpot.y}%, ${examHero.spotlight_color}, transparent 68%)`, WebkitBackgroundClip: "text", backgroundClip: "text" }}>{examHero.watermark_text}</span>
        </div>}
        <div className="relative z-10 px-6 py-10 text-center">
          <h1 className="font-heading text-4xl font-bold sm:text-5xl" data-testid="desk-title">{examHero?.title || board.name}</h1>
          <p className="mx-auto mt-2 max-w-2xl opacity-85">{examHero?.subtitle || settings?.section_description || board.tagline}</p>
        </div>
        {live.length > 0 && (
          <div className="flex items-center gap-3 overflow-hidden bg-black/30 py-2 text-sm">
            <LiveDot className="ml-4 shrink-0" />
            <div className="relative flex-1 overflow-hidden"><div className="flex w-max animate-[ticker_40s_linear_infinite] gap-10 whitespace-nowrap">
              {[...live, ...live].map((p, i) => <Link key={i} to={`/desk/${board.slug}/${p.slug || p.id}`} className="hover:text-amber-200">▸ {p.title}</Link>)}
            </div></div>
          </div>
        )}
      </div>

      {settings?.show_search !== false && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" data-testid="desk-filters">
          <div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-3 size-4 text-slate-400" />
            <input data-testid="desk-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search exam, department, organisation, keyword…" className={`${sel} w-full pl-9`} /></div>
          <select data-testid="desk-filter-category" className={sel} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">All categories</option>{boxes.map((c) => <option key={c}>{c}</option>)}</select>
          <select data-testid="desk-filter-year" className={sel} value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })}><option value="">Any year</option>{years.map((y) => <option key={y}>{y}</option>)}</select>
          <select data-testid="desk-filter-status" className={sel} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Any status</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          <select data-testid="desk-sort" className={sel} value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })}>
            <option value="newest">Newest</option><option value="oldest">Oldest</option><option value="deadline">Upcoming deadlines</option><option value="updated">Recently updated</option></select>
        </div>
      )}
      {slug === "exam-notifications" && <div className="flex flex-wrap items-center gap-2" data-testid="recommended-exam-filter">
        <button type="button" aria-pressed={!recommended} onClick={() => setRecommended(false)} className={`rounded-full border px-4 py-2 text-sm font-semibold ${!recommended ? "border-sky-700 bg-sky-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}>All notifications</button>
        <button type="button" aria-pressed={recommended} onClick={() => { setRecommended(true); setQ(""); setF({ category: "", year: "", status: "", sort: "newest" }); }} disabled={!user} className={`rounded-full border px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${recommended ? "border-emerald-700 bg-emerald-700 text-white" : "border-emerald-300 bg-white text-emerald-800"}`}>Recommended For You (Eligible Exams)</button>
        {!user && <Link to="/login" className="text-xs font-semibold text-sky-700 underline">Sign in to personalize</Link>}
        {user && (!profile.data?.dob || !profile.data.target_exams.length) && <Link to="/dashboard" className="text-xs font-semibold text-sky-700 underline">Complete your exam profile in Dashboard</Link>}
        {recommended && list.isFetchingNextPage && <span className="text-xs text-slate-500">Checking all notifications…</span>}
      </div>}

      {!filtering && settings?.show_featured !== false && featured.length > 0 && (
        <section data-testid="desk-featured"><h2 className="mb-3 font-heading text-2xl font-bold">Important announcements</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">{featured.slice(0, 6).map((p) => <NotifCard key={p.id} p={p} slug={board.slug} followed={followed.has(p.org)} />)}</div></section>

      

      )}

      {!filtering && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {boxes.map((cat) => {
            const items = data.posts.filter((p) => p.category === cat || p.categories.includes(cat)).sort(byFollow).slice(0, 8);
            return (
              <section key={cat} className="overflow-hidden rounded-xl border-2 bg-white" style={{ borderColor: board.color }} data-testid={`desk-box-${cat.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
                <h2 className="py-2.5 text-center text-lg font-bold text-white" style={{ background: board.color }}>{cat}</h2>
                <ul className="divide-y divide-slate-100">
                  {items.length === 0 && <li className="px-4 py-3 text-sm text-slate-400">Nothing here yet.</li>}
                  {items.map((p) => (
                    <li key={p.id}><Link to={`/desk/${board.slug}/${p.slug || p.id}`} data-testid={`desk-post-${p.id}`} className={`flex items-start gap-2 px-4 py-2.5 text-sm font-medium text-blue-800 hover:bg-slate-50 hover:underline ${followed.has(p.org) ? "bg-amber-50/70" : ""}`}>
                      <span className="mt-0.5 text-slate-400">»</span>
                      <span className="flex-1">{p.title}{/^\d{4}/.test(p.last_date) && <span className="ml-1 text-xs text-rose-600">(Last date: {fmt(p.last_date)})</span>}</span>
                      {followed.has(p.org) && <Star className="mt-0.5 size-3.5 shrink-0 fill-amber-400 text-amber-500" />}
                      {p.is_live ? <LiveDot /> : p.is_new && <span className="animate-pulse rounded bg-rose-600 px-1.5 text-[10px] font-black text-white">NEW</span>}
                    </Link></li>
                  ))}
                </ul>
                <button onClick={() => setF({ ...f, category: cat })} className="w-full border-t py-2 text-xs font-bold text-slate-500 hover:bg-slate-50" data-testid={`desk-box-more-${cat.toLowerCase().replace(/[^a-z]+/g, "-")}`}>View all →</button>
              </section>
            );
          })}
        </div>
      )}

      <section data-testid="desk-results">
        <div className="mb-3 flex items-end justify-between"><h2 className="font-heading text-2xl font-bold">{recommended ? "Eligible recommendations" : filtering ? "Search results" : "Latest notifications"}</h2>
          <span className="text-sm text-slate-500" data-testid="desk-results-count">{recommended ? recommendedResults.length : list.data?.pages[0]?.total ?? 0} found</span></div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">{(recommended ? recommendedResults : results).map((p) => <NotifCard key={p.id} p={p} slug={board.slug} followed={followed.has(p.org)} />)}</div>
        {list.data && (recommended ? recommendedResults : results).length === 0 && <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-slate-500">{recommended ? "No currently eligible notifications match your target exams. Update your profile or check back later." : "No notifications match these filters."}</p>}
        {list.hasNextPage && !recommended && <button data-testid="desk-load-more" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage} className="mx-auto mt-6 block rounded-full border border-slate-300 bg-white px-6 py-2 text-sm font-semibold hover:border-sky-400">{list.isFetchingNextPage ? "Loading…" : "Load more"}</button>}
      </section>
    </div>
  );
}

function Table({ title, rows, testid }: { title: string; rows: KV[]; testid: string }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid={testid}>
      <h2 className="bg-rose-700 px-4 py-2 text-center text-sm font-bold uppercase tracking-wider text-white">{title}</h2>
      <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
        {rows.map((r, i) => <tr key={i}><td className="w-1/2 px-4 py-2 font-medium text-slate-600">{r.label}</td><td className="px-4 py-2 font-semibold text-slate-900">{r.value || NA}</td></tr>)}
      </tbody></table>
    </section>
  );
}

export function DeskPost() {
  const { slug, postId } = useParams<{ slug: string; postId: string }>();
  const { data, isLoading, isError } = useQuery({ queryKey: ["notification", postId], queryFn: () => apiGet<NotifDetail>(`/notifications/${postId}`) });
  useEffect(() => {
    if (!data) return;
    const p = data.post;
    document.title = p.meta_title || p.title;
    const set = (name: string, content: string) => { let el = document.querySelector(`meta[name="${name}"]`); if (!el) { el = document.createElement("meta"); el.setAttribute("name", name); document.head.appendChild(el); } el.setAttribute("content", content); };
    set("description", p.meta_description || p.short_description || p.title);
    if (p.seo_keywords) set("keywords", p.seo_keywords);
    let link = document.querySelector('link[rel="canonical"]');
    if (p.canonical_url) { if (!link) { link = document.createElement("link"); link.setAttribute("rel", "canonical"); document.head.appendChild(link); } link.setAttribute("href", p.canonical_url); }
  }, [data]);
  if (isLoading) return <PageLoader />;
  if (isError || !data) return <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500" data-testid="desk-post-missing">Notification not found.</p>;
  const p = data.post;
  const dates: KV[] = [
    { label: "Notification release", value: fmt(p.release_date || p.post_date) }, { label: "Application starts", value: fmt(p.application_start) },
    { label: "Last date to apply", value: fmt(p.last_date) }, { label: "Fee payment last date", value: fmt(p.fee_last_date) },
    { label: "Admit card", value: fmt(p.admit_card_date) },
    { label: "Examination date", value: fmt(p.exam_date) }, { label: "Result", value: fmt(p.result_date) },
  ];
  const age: KV[] = [{ label: "Minimum age", value: p.min_age }, { label: "Maximum age", value: p.max_age }, { label: "Age relaxation", value: p.age_relaxation },
    ...p.age_limit.filter((a) => !/minimum|maximum|relaxation/i.test(a.label))];
  return (
    <article className="mx-auto max-w-4xl space-y-5" data-testid="desk-post-page">
      <Link to={`/desk/${slug}`} className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> Back</Link>
      <header className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-4">
          {p.logo_url && <img src={p.logo_url} alt={p.org} className="size-16 rounded-xl border object-contain" />}
          <div>
            <p className="flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-[0.2em] text-rose-700">{p.is_live && <LiveDot />}{p.category} <StatusChip status={p.status} /></p>
            <h1 className="mt-1 font-heading text-3xl font-bold leading-tight text-slate-900 sm:text-4xl" data-testid="desk-post-title">{p.title}</h1>
            <p className="mt-1 text-sm text-slate-600" data-testid="desk-post-org">{p.org || NA}{p.department && ` · ${p.department}`}</p>
          </div>
        </div>
        {p.org && <FollowButton exam={p.org} />}
        {p.image_url && <img src={p.image_url} alt={p.image_alt || p.title} className="w-full rounded-xl object-cover" data-testid="desk-post-image" />}
        <p className="text-[15px] leading-7 text-slate-700" data-testid="desk-post-overview">{p.short_description || NA}</p>
        <div className="flex flex-wrap gap-4 text-sm"><span className="flex items-center gap-1"><CalendarDays className="size-4 text-slate-400" /> Total vacancies: <b>{p.total_posts || NA}</b></span></div>
      </header>
      <NotificationEligibilityCard post={p} />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Table title="Important dates" rows={dates} testid="table-important-dates" />
        <div className="space-y-5">
          <Table title="Application fee" rows={p.fees.length ? p.fees : [{ label: "Fee", value: NA }]} testid="table-fees" />
          <Table title="Age limit" rows={age} testid="table-age" />
        </div>
      </div>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid="table-vacancies">
        <h2 className="bg-rose-700 px-4 py-2 text-center text-sm font-bold uppercase tracking-wider text-white">Vacancy details{p.total_posts && ` — ${p.total_posts} posts`}</h2>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-rose-50 text-left text-xs uppercase tracking-wider text-rose-900"><tr><th className="px-4 py-2">Post name</th><th className="px-4 py-2">Total</th><th className="px-4 py-2">Eligibility</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {(p.vacancies.length ? p.vacancies : p.post_names.map((n) => ({ post: n, total: "", eligibility: "" }))).map((v, i) => <tr key={i}><td className="px-4 py-2 font-semibold">{v.post}</td><td className="px-4 py-2">{v.total || NA}</td><td className="px-4 py-2">{v.eligibility || NA}</td></tr>)}
            {!p.vacancies.length && !p.post_names.length && <tr><td colSpan={3} className="px-4 py-3 text-slate-500">{NA}</td></tr>}
          </tbody></table></div>
      </section>
    </article>
  );
}
