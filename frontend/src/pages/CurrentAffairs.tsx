import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { youtubeEmbed } from "@/components/Media";
import type { NewsQuizOut } from "@/lib/types";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { CalendarDays, ChevronDown, Flame, Loader2, Newspaper, PlayCircle, Search, Trophy, X } from "lucide-react";
import { apiGet } from "@/lib/api";
import { useLang, withLang } from "@/lib/lang";
import type { CurrentAffair, SectionCount } from "@/lib/types";
import { PageLoader } from "@/components/AppShell";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { usePublicSiteSettings } from "@/hooks/useSite";

export const SECTION_COLOR: Record<string, string> = {
  National: "#E11D48", International: "#0284C7", Economy: "#059669", "Polity & Governance": "#7C3AED",
  Environment: "#16A34A", "Science & Tech": "#0891B2", "Sports & Awards": "#EA580C", Editorial: "#334155",
};
const SECTION_HI: Record<string, string> = {
  National: "राष्ट्रीय", International: "अंतरराष्ट्रीय", Economy: "अर्थव्यवस्था", "Polity & Governance": "राजव्यवस्था एवं शासन",
  Environment: "पर्यावरण", "Science & Tech": "विज्ञान एवं तकनीक", "Sports & Awards": "खेल एवं पुरस्कार", Editorial: "संपादकीय",
};
export const sectionLabel = (s: string, lang: string) => (lang === "hi" ? SECTION_HI[s] ?? s : s);

const GS = ["GS-1", "GS-2", "GS-3", "GS-4", "Prelims Pointer"];
const PRIORITY = [["must_read", "🔥 Must Read"], ["important", "Important"], ["useful", "Useful"], ["low", "Low Priority"]];
const DATES: [number | null, string][] = [[0, "Today"], [2, "Last 3 days"], [6, "This week"], [29, "This month"], [null, "All dates"]];

export function heroImage(ca: CurrentAffair): string | null {
  const img = ca.media?.find((m) => m.kind === "image")?.url;
  if (img) return img;
  const yt = ca.media?.map((m) => youtubeEmbed(m.url)).find(Boolean);
  return yt ? `https://img.youtube.com/vi/${yt.split("/").pop()}/hqdefault.jpg` : null;
}

export function LiveDot({ label = "LIVE", className = "" }: { label?: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-white", className)} data-testid="live-badge">
      <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-90" /><span className="relative inline-flex size-2 rounded-full bg-white" /></span>
      {label}
    </span>
  );
}

function Thumb({ ca, className, playVideo = false }: { ca: CurrentAffair; className?: string; playVideo?: boolean }) {
  const img = heroImage(ca);
  const color = SECTION_COLOR[ca.section] ?? "#0284C7";
  const video = ca.media?.find((m) => m.kind === "video");
  if (playVideo && video && !youtubeEmbed(video.url)) {
    return <video src={video.url} autoPlay muted loop playsInline className={cn("w-full object-cover", className)} data-testid="lead-video" />;
  }
  return img ? (
    <div className="relative">
      <img src={img} alt={ca.title} className={cn("w-full object-cover", className)} loading="lazy" />
      {video && <PlayCircle className="absolute left-1/2 top-1/2 size-12 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow-lg" />}
    </div>
  ) : video ? (
    <div className={cn("flex w-full items-center justify-center bg-slate-900", className)}><PlayCircle className="size-12 text-white/80" /></div>
  ) : (
    <div className={cn("flex w-full items-end p-4", className)} style={{ background: `linear-gradient(135deg, ${color}22, ${color}55)` }}>
      <Newspaper className="size-8" style={{ color }} />
    </div>
  );
}

function Meta({ ca, lang }: { ca: CurrentAffair; lang: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider">
      <span style={{ color: SECTION_COLOR[ca.section] }}>{sectionLabel(ca.section, lang)}</span>
      <span className="text-slate-300">•</span>
      <span className="flex items-center gap-1 text-slate-400"><CalendarDays className="size-3" />{ca.date}</span>
      {ca.is_live ? <LiveDot /> : ca.priority === "must_read" && <span className="rounded bg-rose-600 px-1.5 py-0.5 text-white">Must Read</span>}
      {ca.read && <span className="text-emerald-600">✓</span>}
    </div>
  );
}

function StoryCard({ ca, lang, i }: { ca: CurrentAffair; lang: string; i: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
      <Link to={`/current-affairs/${ca.id}`} data-testid={`ca-card-${ca.id}`}
        className="group block overflow-hidden rounded-xl border border-slate-200 bg-white transition-shadow hover:shadow-lg">
        <Thumb ca={ca} className="h-40 transition-transform duration-500 group-hover:scale-[1.03]" />
        <div className="p-4">
          <Meta ca={ca} lang={lang} />
          <h3 className="mt-2 font-heading text-lg leading-snug text-slate-900 group-hover:text-sky-700">{ca.title}</h3>
          <p className="mt-1 line-clamp-2 text-sm text-slate-500">{ca.summary}</p>
        </div>
      </Link>
    </motion.div>
  );
}

function Drop({ label, active, items, testid }: { label: string; active: boolean; items: { label: string; onClick: () => void; testid: string }[]; testid: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger data-testid={testid}
        className={cn("flex items-center gap-1 whitespace-nowrap px-3 py-3 text-sm font-semibold outline-none transition-colors hover:bg-white/10", active ? "text-amber-300" : "text-white")}>
        {label} <ChevronDown className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        {items.map((it) => <DropdownMenuItem key={it.testid} data-testid={it.testid} onClick={it.onClick}>{it.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function CurrentAffairs() {
  const lang = useLang();
  const { data: publicSettings } = usePublicSiteSettings();
  const [section, setSection] = useState<string | null>(null);
  const [gs, setGs] = useState<string | null>(null);
  const [priority, setPriority] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [q, setQ] = useState("");

  const params = new URLSearchParams();
  if (section) params.set("section", section);
  if (gs) params.set("gs", gs);
  if (priority) params.set("priority", priority);
  if (days !== null) params.set("days", String(days));
  if (q.trim().length > 1) params.set("q", q.trim());
  const filtered = params.toString().length > 0;

  const list = useQuery({
    queryKey: ["current-affairs", params.toString(), lang],
    queryFn: () => apiGet<CurrentAffair[]>(withLang(`/current-affairs${filtered ? `?${params}` : ""}`, lang)),
    refetchInterval: 30_000,
  });
  const quiz = useQuery({ queryKey: ["news-quiz", "today"], queryFn: () => apiGet<NewsQuizOut>("/news-quiz/today"), staleTime: 300_000, retry: 1 });
  // Live desk: announce stories that arrive while the page is open.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!list.data || filtered) return;
    if (known.current) {
      const fresh = list.data.filter((d) => !known.current!.has(d.id));
      fresh.forEach((d) => toast(`🔴 New: ${d.title}`, { action: { label: "Read", onClick: () => window.location.assign(`/current-affairs/${d.id}`) } }));
    }
    known.current = new Set(list.data.map((d) => d.id));
  }, [list.data, filtered]);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 15_000); return () => clearInterval(id); }, []);
  const ago = list.dataUpdatedAt ? Math.max(0, Math.round((Date.now() - list.dataUpdatedAt) / 1000)) : 0;
  const sections = useQuery({ queryKey: ["current-affairs", "sections"], queryFn: () => apiGet<SectionCount[]>("/current-affairs/sections") });
  const breaking = useQuery({
    queryKey: ["current-affairs", "breaking", lang],
    queryFn: () => apiGet<CurrentAffair[]>(withLang("/current-affairs?priority=must_read&limit=8", lang)),
    refetchInterval: 30_000,
  });

  const data = list.data ?? [];
  const lead = useMemo(() => data.find((d) => d.priority === "must_read") ?? data[0], [data]);
  const top = data.filter((d) => d.id !== lead?.id).slice(0, 5);
  const bySection = useMemo(() => {
    const m: Record<string, CurrentAffair[]> = {};
    for (const d of data) (m[d.section] ??= []).push(d);
    return m;
  }, [data]);
  const clear = () => { setSection(null); setGs(null); setPriority(null); setDays(null); setQ(""); };
  const today = new Date().toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="-mt-8 space-y-6" data-testid="current-affairs-page">
      {/* Breaking ticker */}
      {(publicSettings?.news_desk_ticker_text || breaking.data?.length) && (
        <div className="-mx-4 flex items-stretch overflow-hidden bg-slate-950 text-white sm:-mx-8" data-testid="ca-breaking-ticker">
          <span className="z-10 flex shrink-0 items-center gap-1.5 bg-rose-600 px-4 py-2 text-xs font-black uppercase tracking-widest">
            <span className="size-2 animate-pulse rounded-full bg-white" /> {lang === "hi" ? "ब्रेकिंग" : "Breaking"}
          </span>
          <div className="relative flex-1 overflow-hidden py-2">
            <div className="flex w-max animate-[ticker_40s_linear_infinite] gap-10 whitespace-nowrap text-sm hover:[animation-play-state:paused]">
              {publicSettings?.news_desk_ticker_text&&<Link to="/current-affairs" className="text-amber-300">▸ {publicSettings.news_desk_ticker_text}</Link>}
              {[...(breaking.data ?? []), ...(breaking.data ?? [])].map((b, i) => (
                <Link key={i} to={`/current-affairs/${b.id}`} className="hover:text-amber-300">▸ {b.title}</Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Masthead */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b-4 border-double border-slate-900 pb-4 pt-2">
        <div>
          <p className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
            {today} <LiveDot label={lang === "hi" ? "लाइव" : "LIVE"} />
            <span className="normal-case tracking-normal text-slate-400" data-testid="ca-updated-ago">{list.isFetching ? "updating…" : `updated ${ago < 60 ? `${ago}s` : `${Math.round(ago / 60)}m`} ago`}</span>
          </p>
          <h1 className="font-heading text-5xl font-bold tracking-tight text-slate-900">{publicSettings?.news_desk_title?.trim() || (lang === "hi" ? "कपा न्यूज़ डेस्क" : "Kapa News Desk")}</h1>
          <p className="text-sm text-slate-500">{publicSettings?.news_desk_subtitle?.trim() || (lang === "hi" ? "UPSC के नज़रिए से आज की हर ज़रूरी ख़बर" : "Every story that matters — read through the UPSC lens.")}</p>
        </div>
        {publicSettings?.news_desk_hero_image_url&&<img src={publicSettings.news_desk_hero_image_url} alt="" className="h-20 w-40 rounded-xl border object-cover"/>}
        <div className="relative">
          <Search className="absolute left-3 top-2.5 size-4 text-slate-400" />
          <input data-testid="ca-search-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={lang === "hi" ? "ख़बरें खोजें…" : "Search news…"}
            className="h-9 w-64 rounded-full border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-sky-500" />
        </div>
      </div>

      {/* Section bar */}
      <nav className="sticky top-16 z-40 -mx-4 flex items-center overflow-x-auto bg-[#0B1F3A] px-2 shadow-md sm:-mx-8 sm:px-6" data-testid="ca-section-bar">
        <button data-testid="ca-section-all" onClick={clear}
          className={cn("whitespace-nowrap px-3 py-3 text-sm font-bold uppercase tracking-wide", !filtered ? "bg-rose-600 text-white" : "text-white hover:bg-white/10")}>
          {lang === "hi" ? "होम" : "Home"}
        </button>
        {sections.data?.map((s) => (
          <button key={s.section} data-testid={`ca-section-${s.section.toLowerCase().replace(/[^a-z]+/g, "-")}`} onClick={() => setSection(section === s.section ? null : s.section)}
            className={cn("relative whitespace-nowrap px-3 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10", section === s.section && "bg-white/15")}>
            {sectionLabel(s.section, lang)} <span className="ml-0.5 text-[10px] text-white/50">{s.count}</span>
            {section === s.section && <span className="absolute inset-x-2 bottom-0 h-1 rounded-t" style={{ background: SECTION_COLOR[s.section] }} />}
          </button>
        ))}
        <span className="mx-1 h-6 w-px shrink-0 bg-white/20" />
        <Drop testid="ca-dropdown-gs" label={gs ?? "GS Papers"} active={!!gs}
          items={[...GS.map((g) => ({ label: g, onClick: () => setGs(g), testid: `ca-gs-${g.toLowerCase().replace(/\s+/g, "-")}` })), { label: "All papers", onClick: () => setGs(null), testid: "ca-gs-all" }]} />
        <Drop testid="ca-dropdown-priority" label={PRIORITY.find((p) => p[0] === priority)?.[1] ?? "Priority"} active={!!priority}
          items={[...PRIORITY.map(([v, l]) => ({ label: l, onClick: () => setPriority(v), testid: `ca-priority-${v}` })), { label: "Any priority", onClick: () => setPriority(null), testid: "ca-priority-all" }]} />
        <Drop testid="ca-dropdown-date" label={DATES.find((d) => d[0] === days)?.[1] ?? "Date"} active={days !== null}
          items={DATES.map(([v, l]) => ({ label: l, onClick: () => setDays(v), testid: `ca-date-${v ?? "all"}` }))} />
      </nav>

      {list.isLoading && <PageLoader label="Fetching the day's news" />}
      {list.isError && <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500" data-testid="ca-error">The news desk could not load — refresh in a moment.</p>}

      {filtered && list.data && (
        <section className="space-y-4" data-testid="ca-filtered-results">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-slate-700">{data.length} {lang === "hi" ? "ख़बरें" : "stories"}</span>
            {[section && sectionLabel(section, lang), gs, priority && PRIORITY.find((p) => p[0] === priority)?.[1], days !== null && DATES.find((d) => d[0] === days)?.[1], q.trim().length > 1 && `“${q}”`]
              .filter(Boolean).map((c) => <span key={String(c)} className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">{c}</span>)}
            <button data-testid="ca-clear-filters" onClick={clear} className="flex items-center gap-1 text-xs font-semibold text-rose-600"><X className="size-3.5" /> Clear</button>
          </div>
          {data.length === 0 ? <p className="rounded-xl border border-dashed bg-white p-10 text-center text-sm text-slate-500">No stories match these filters.</p> : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{data.map((ca, i) => <StoryCard key={ca.id} ca={ca} lang={lang} i={i} />)}</div>
          )}
        </section>
      )}

      {!filtered && lead && (
        <>
          {/* Lead + top stories */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Link to={`/current-affairs/${lead.id}`} data-testid="ca-lead-story" className="group relative overflow-hidden rounded-2xl bg-slate-900 lg:col-span-8">
              <Thumb ca={lead} playVideo className="h-[420px] opacity-90 transition-transform duration-700 group-hover:scale-[1.03]" />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
                <span className="flex items-center gap-2">{lead.is_live && <LiveDot />}<span className="rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-white" style={{ background: SECTION_COLOR[lead.section] }}>{sectionLabel(lead.section, lang)}</span></span>
                <h2 className="mt-3 font-heading text-3xl font-bold leading-tight text-white sm:text-4xl">{lead.title}</h2>
                <p className="mt-2 line-clamp-2 max-w-2xl text-slate-200">{lead.summary}</p>
              </div>
            </Link>
            <aside className="rounded-2xl border border-slate-200 bg-white lg:col-span-4" data-testid="ca-top-stories">
              <h3 className="flex items-center gap-2 border-b border-slate-200 px-5 py-3 text-sm font-black uppercase tracking-widest text-rose-600"><Flame className="size-4" /> {lang === "hi" ? "मुख्य ख़बरें" : "Top Stories"}</h3>
              <ol className="divide-y divide-slate-100">
                {top.map((ca, i) => (
                  <li key={ca.id}>
                    <Link to={`/current-affairs/${ca.id}`} data-testid={`ca-top-${ca.id}`} className="flex gap-3 px-5 py-3 transition-colors hover:bg-slate-50">
                      <span className="font-heading text-3xl font-bold text-slate-200">{i + 1}</span>
                      <span><Meta ca={ca} lang={lang} /><span className="mt-1 block text-sm font-semibold leading-snug text-slate-800">{ca.title}</span></span>
                    </Link>
                  </li>
                ))}
              </ol>
            </aside>
          </section>

          {/* Daily News Quiz */}
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-600 p-6 text-white shadow-lg" data-testid="news-quiz-banner">
            <div className="flex items-center gap-4">
              <Trophy className="size-10 shrink-0" />
              <div>
                <p className="text-xs font-black uppercase tracking-[0.2em] text-white/80">{lang === "hi" ? "दैनिक न्यूज़ क्विज़" : "Daily News Quiz"} · {quiz.data?.date ?? ""}</p>
                <p className="font-heading text-2xl font-bold">{lang === "hi" ? "आज की ख़बरों पर 10 प्रश्न — लीडरबोर्ड पर अपनी रैंक देखें" : "10 questions on today's stories — climb the daily leaderboard"}</p>
              </div>
            </div>
            {quiz.data ? (
              <Link to={`/test-series/${quiz.data.test.id}`} data-testid="news-quiz-start" className="rounded-full bg-white px-6 py-2.5 text-sm font-bold text-rose-600 transition-transform hover:-translate-y-0.5">
                {lang === "hi" ? "क्विज़ शुरू करें" : "Take today's quiz"} →
              </Link>
            ) : quiz.isError ? (
              <span className="text-sm text-white/90">Quiz unavailable right now</span>
            ) : (
              <span className="flex items-center gap-2 text-sm font-semibold" data-testid="news-quiz-preparing"><Loader2 className="size-4 animate-spin" /> Preparing today's quiz…</span>
            )}
          </section>

          {/* Section blocks */}
          {sections.data?.filter((s) => bySection[s.section]?.length).map((s) => (
            <section key={s.section} className="space-y-4" data-testid={`ca-block-${s.section.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
              <div className="flex items-center justify-between border-b-2 pb-2" style={{ borderColor: SECTION_COLOR[s.section] }}>
                <h2 className="font-heading text-2xl font-bold" style={{ color: SECTION_COLOR[s.section] }}>{sectionLabel(s.section, lang)}</h2>
                <button onClick={() => setSection(s.section)} className="text-xs font-bold uppercase tracking-wider text-slate-500 hover:text-slate-900">{lang === "hi" ? "सभी देखें →" : "View all →"}</button>
              </div>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {bySection[s.section].slice(0, 3).map((ca, i) => <StoryCard key={ca.id} ca={ca} lang={lang} i={i} />)}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
