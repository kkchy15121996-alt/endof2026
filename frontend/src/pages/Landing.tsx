import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  BookOpenCheck, BrainCircuit, CalendarCheck, ChevronRight, Newspaper, PenLine, PlayCircle, Target,
} from "lucide-react";
import { apiGet } from "@/lib/api";
import type { SiteSettings } from "@/lib/types";
import { DEFAULT_TEST_UI_CONFIG } from "@/lib/testUi";
import { Logo, SiteFooter } from "@/components/AppShell";
import { BlockView } from "@/pages/Courses";
import { useMe } from "@/hooks/useMe";
import TestSeries from "@/pages/TestSeries";
import { youtubeEmbed } from "@/components/Media";

const HERO_FALLBACK = "https://static.prod-images.emergentagent.com/jobs/d1128a5a-f4ac-4494-87e8-e80fb4828f04/images/030f90262fcf101a80293d8b071277b83a95da2918683465ce91ecfd287b64b9.jpeg";
const DEFAULTS: SiteSettings = {
  hero_title: "Your Journey to LBSNAA Starts Today",
  hero_subtitle: "Your personal AI mentor for UPSC — daily current affairs, 15+ years of PYQ patterns, AI-evaluated mains answers and a mentor that never sleeps.",
  hero_image_url: HERO_FALLBACK, hero_badge: "6 Lakh+ MCQs practised last month", cta_label: "Get Started Free",
  announcement: "", banners: [], stats: [], testimonials: [],
  brand_name: "KalamRobot", brand_tag: "", logo_url: "",
  brand_header_config: {
    title_text: "", punchline_text: "", monogram: "K", logo_image_url: "", favicon_url: "",
    animation_style: "rotating-cube", animation_speed: 1, text_hover_animation: "cursor-spotlight",
    logo_gradient_1: "#0EA5E9", logo_gradient_2: "#8B5CF6", title_color: "#0F172A", punchline_color: "#D97706", spotlight_color: "#22D3EE",
  },
  test_ui_config: DEFAULT_TEST_UI_CONFIG,
  primary_color: "#0284C7", accent_color: "#059669", heading_font: "Lora Variable",
  footer_text: "", explore_label: "", explore_link: "/", products: [], blocks: [],
  hero_video_url: "", hero_style: "spotlight", exam_chips: [], contact_phone: "", contact_whatsapp: "", contact_email: "",
  app_links: [], nav_items: [], mentor_name: "Kalam Sir", header_cta_label: "Explore Courses", header_cta_link: "/courses", header_ticker: "",
  secondary_gradient_color: "#8B5CF6", navbar_background: "#FFFFFF", card_background: "#FFFFFF",
  live_badge_color: "#E11D48", new_badge_text: "NEW", new_badge_visible: true, new_badge_color: "#F59E0B",
  hero_banners: [], countdown: { enabled: false, title: "", target: "", banner_color: "#DC2626" }, ticker_items: [], promo_blocks: [],
  login_slider: { enabled: true, autoplay: true, interval_seconds: 5, gradient_from: "#0F172A", gradient_to: "#0369A1", overlay_color: "#0F172A", welcome_title: "Begin your ascent.", welcome_subtitle: "Streaks, targets and pattern intelligence — saved to your account.", slides: [] },
  footer_config: { watermark_text: "KALAMROBOT", glow_color_1: "#38BDF8", glow_color_2: "#A855F7", watermark_color: "#E2E8F0", watermark_glow_color: "#38BDF8", depth_color: "#64748B", grid_color: "#FFFFFF", background_color: "#0B1220", text_color: "#E2E8F0", spotlight_enabled: true, logo_url: "", brand_title: "KalamRobot", subtitle: "Government Exam Intelligence", address: "", phone: "", support_email: "", copyright_text: "All rights reserved.", columns: [], socials: [], highlights: [] },
  exam_notifications_hero: { title: "Exam Notifications", subtitle: "Jobs, admit cards, results and answer keys – updated daily.", watermark_text: "EXAM NOTIFICATIONS", primary_color: "#BE123C", secondary_color: "#0F172A", text_color: "#FFFFFF", spotlight_color: "#FB7185", media_type: "gradient", media_url: "", animation_style: "spotlight", cursor_glow_enabled: true },
};

const FEATURES = [
  { icon: CalendarCheck, title: "Daily Targets & Streaks", body: "Read the day's current affairs, attempt 10 PYQs, write one answer. The streak keeps you honest.", to: "/dashboard" },
  { icon: PenLine, title: "60-Second Mains Evaluation", body: "A 7-point rubric x-ray of every answer with an upgrade plan ranked by impact.", to: "/mains-evaluator" },
  { icon: BrainCircuit, title: "AI Examiner", body: "Frame fresh UPSC-style MCQs from any topic — with the trap engineered and explained.", to: "/ai-examiner" },
  { icon: Newspaper, title: "Priority Current Affairs", body: "News filtered by UPSC yield, with images, video and a linked MCQ.", to: "/current-affairs" },
  { icon: BookOpenCheck, title: "PYQ Practice Arena", body: "15+ years of PYQs with examiner's lens and how other aspirants answered.", to: "/pyq-practice" },
  { icon: Target, title: "Timed Test Series", body: "Sectionals and full mocks with negative marking and a live question palette.", to: "/test-series" },
  { icon: PlayCircle, title: "Video Lectures & Notes", body: "Curated lectures, audio and PDF notes organised by subject.", to: "/study-material" },
];

const reveal = { initial: { opacity: 0, y: 28 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-80px" }, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const } };

function BannerCarousel({ banners }: { banners: SiteSettings["banners"] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (banners.length < 2) return;
    const id = setInterval(() => setI((x) => (x + 1) % banners.length), 5000);
    return () => clearInterval(id);
  }, [banners.length]);
  if (banners.length === 0) return null;
  const b = banners[i % banners.length];
  return (
    <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-8" data-testid="landing-banners">
      <motion.div key={i} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5 }}
        className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-sky-700 to-sky-500 text-white shadow-xl">
        {b.image_url && <img src={b.image_url} alt={b.title} className="absolute inset-0 h-full w-full object-cover opacity-40" />}
        <div className="relative flex flex-col gap-3 p-10 sm:p-14">
          <h3 className="font-heading text-3xl sm:text-4xl" data-testid="landing-banner-title">{b.title}</h3>
          {b.subtitle && <p className="max-w-xl text-sky-50">{b.subtitle}</p>}
          {b.link && <Link to={b.link} className="mt-2 inline-flex w-fit items-center gap-1 rounded-full bg-white px-5 py-2 text-sm font-semibold text-sky-700">Explore <ChevronRight className="size-4" /></Link>}
        </div>
        {banners.length > 1 && (
          <div className="absolute bottom-4 right-6 flex gap-1.5">
            {banners.map((_, j) => <button key={j} aria-label={`banner ${j + 1}`} onClick={() => setI(j)} className={`h-2 rounded-full transition-all ${j === i ? "w-6 bg-white" : "w-2 bg-white/50"}`} />)}
          </div>
        )}
      </motion.div>
    </section>
  );
}

function Countdown({ target }: { target: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const delta = Math.max(0, (new Date(target).getTime() || 0) - now);
  const days = Math.floor(delta / 86400000);
  const hours = Math.floor((delta % 86400000) / 3600000);
  const minutes = Math.floor((delta % 3600000) / 60000);
  const seconds = Math.floor((delta % 60000) / 1000);
  return <div className="mt-4 grid grid-cols-4 gap-2 text-center">{[
    ["Days", days], ["Hours", hours], ["Min", minutes], ["Sec", seconds],
  ].map(([label, value]) => <div key={String(label)} className="rounded-xl bg-black/20 p-2 backdrop-blur"><b className="block font-mono text-xl">{value}</b><span className="text-[9px] font-bold uppercase">{label}</span></div>)}</div>;
}

export default function Landing() {
  const { data } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site"), retry: false });
  const { data: me } = useMe();
  const [hubTab,setHubTab]=useState("Exam Notifications");
  const currentAffairs=useQuery({queryKey:["hub","current-affairs"],queryFn:()=>apiGet<{id:string;title:string;summary:string;date:string;section:string}[]>("/current-affairs"),staleTime:60_000});
  const officialAlerts=useQuery({queryKey:["hub","official-alerts"],queryFn:()=>apiGet<{id:string;title:string;conducting_body:string;synced_at:string;official_notice_url:string}[]>("/official-alerts"),staleTime:60_000});
  const reels=useQuery({queryKey:["hub","reels"],queryFn:()=>apiGet<{id:string;title:string;summary:string;thumbnail_url:string;category:string;media_type:string;video_url:string;teacher_name:string;linked_cbt_test_id?:string;quiz_verification_status?:string;quiz_questions?:unknown[]}[]>("/reels"),staleTime:60_000});
  const homeYoutubeReelIndex=reels.data?.findIndex((reel)=>reel.media_type==="youtube_short"&&Boolean(youtubeEmbed(reel.video_url)))??-1;
  const site = { ...DEFAULTS, ...(data ?? {}) };
  const activeHeroBanner = site.hero_banners?.find((b) => b.enabled);
  return (
    <div className="min-h-svh overflow-x-hidden bg-[#F8FAFC] text-slate-900">
      {site.announcement && <div className="bg-emerald-600 px-4 py-2 text-center text-sm font-medium text-white" data-testid="landing-announcement">{site.announcement}</div>}
      <header className="sticky top-0 z-50 border-b border-slate-200/80 px-3 backdrop-blur-xl sm:px-6" style={{ background: `${site.navbar_background || "#FFFFFF"}E8` }}>
        <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between gap-3">
          <Logo />
          <nav className="hidden items-center gap-1 rounded-full border border-white/70 bg-white/70 p-1 shadow-lg backdrop-blur-xl lg:flex">
            <Link to="/current-affairs" className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-sky-50" data-testid="landing-nav-ca">
              Current Affairs <span className="relative rounded-full bg-rose-600 px-1.5 py-0.5 text-[8px] font-black text-white"><span className="absolute inset-0 animate-ping rounded-full bg-rose-300 opacity-60" />LIVE</span>
            </Link>
            <Link to="/desk/exam-notifications" className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-sky-50">
              Exam Notifications {site.new_badge_visible && <span style={{ background: site.new_badge_color }} className="rounded px-1.5 py-0.5 text-[8px] font-black text-white">{site.new_badge_text || "NEW"}</span>}
            </Link>
            <Link to="/test-series" className="rounded-full px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-sky-50">Test Series</Link>
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-full px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-sky-50">Exam Help ▾</summary>
              <div className="absolute left-0 mt-2 w-56 rounded-2xl border border-white/70 bg-white/95 p-2 shadow-2xl backdrop-blur-xl">
                <Link to="/pyq-practice" className="block rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-sky-50">Mains PYQ Practice</Link>
                <Link to="/ai-examiner" className="block rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-sky-50">AI Examiner</Link>
                <Link to="/ai-mentor" className="block rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-sky-50">AI Mentor</Link>
                <Link to="/study-material" className="block rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-sky-50">Study Material</Link>
              </div>
            </details>
            {me && <>
              <Link to="/dashboard" className="rounded-full px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-sky-50">Dashboard</Link>
              <Link to="/analytics" className="rounded-full px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-sky-50">Analytics</Link>
              <Link to="/alerts" className="rounded-full px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-sky-50">Exam Alerts</Link>
            </>}
          </nav>
          <div className="flex items-center gap-2">
            {me ? <Link to="/dashboard" className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Dashboard</Link> : <Link to="/login" data-testid="landing-nav-login" className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Login</Link>}
          </div>
        </div>
      </header>

      {(site.ticker_items?.length > 0 || site.header_ticker) && (
        <div className="overflow-hidden bg-slate-950 py-2 text-xs font-bold text-white" data-testid="portal-ticker">
          <div className="flex w-max animate-[ticker_35s_linear_infinite] gap-12 whitespace-nowrap">
            {(site.ticker_items?.filter((i) => i.enabled).length ? site.ticker_items.filter((i) => i.enabled) : [{ id: "fallback", text: site.header_ticker, link: "", enabled: true }]).map((item) => (
              item.link ? <a key={item.id} href={item.link} className="hover:text-sky-300">{item.text}</a> : <span key={item.id}>{item.text}</span>
            ))}
          </div>
        </div>
      )}
      <section className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8" data-testid="homepage-command-hub">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex gap-2 overflow-x-auto border-b border-slate-200 p-3">
            {["Exam Notifications","Exams","Current Affairs","Exam Help","Reels"].map((tab)=><button key={tab} onClick={()=>setHubTab(tab)} className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-bold ${hubTab===tab?"bg-indigo-600 text-white":"bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{tab}</button>)}
          </div>
          <div className="p-4 sm:p-6">
            {hubTab==="Exams"&&<div className="-mx-4 sm:-mx-6"><TestSeries /></div>}
            {hubTab==="Exam Notifications"&&<div className="grid gap-3 md:grid-cols-2">{(officialAlerts.data??[]).slice(0,8).map((alert)=><a key={alert.id} href={alert.official_notice_url||"/desk/exam-notifications"} target={alert.official_notice_url?"_blank":undefined} rel="noreferrer" className="rounded-2xl border border-slate-200 p-4 hover:border-indigo-400"><p className="text-xs font-black text-emerald-700">OFFICIAL · {alert.conducting_body}</p><h3 className="mt-2 font-heading text-lg">{alert.title}</h3><p className="mt-2 text-xs text-slate-500">{alert.synced_at?new Date(alert.synced_at).toLocaleString("en-IN"):"Live official feed"}</p></a>)}{!officialAlerts.data?.length&&<p className="rounded-2xl bg-slate-50 p-6 text-sm text-slate-500">Official notifications will appear here as soon as the live feed syncs.</p>}</div>}
            {hubTab==="Current Affairs"&&<div className="grid gap-3 md:grid-cols-2">{(currentAffairs.data??[]).slice(0,8).map((item)=><Link key={item.id} to={`/current-affairs/${item.id}`} className="rounded-2xl border border-slate-200 p-4 hover:border-indigo-400"><p className="text-xs font-black text-indigo-700">{item.section} · {item.date}</p><h3 className="mt-2 font-heading text-lg">{item.title}</h3><p className="mt-2 line-clamp-2 text-sm text-slate-600">{item.summary}</p><span className="mt-3 inline-block rounded-full bg-indigo-600 px-3 py-1 text-xs font-bold text-white">Read + 5-Q AI News Quiz →</span></Link>)}{!currentAffairs.data?.length&&<p className="rounded-2xl bg-slate-50 p-6 text-sm text-slate-500">Current affairs will appear here when the live desk syncs.</p>}</div>}
            {hubTab==="Exam Help"&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[{title:"Syllabus & Strategy",to:"/study-material"},{title:"Cutoffs & Eligibility",to:"/alerts"},{title:"PYQ Practice",to:"/pyq-practice"},{title:"AI Examiner & Mentor",to:"/ai-examiner"}].map((item)=><Link key={item.title} to={item.to} className="rounded-2xl border border-slate-200 p-5 hover:border-indigo-400"><h3 className="font-heading text-lg">{item.title}</h3><p className="mt-2 text-sm text-slate-600">Open the focused study tool directly.</p><span className="mt-4 inline-block text-sm font-bold text-indigo-700">Open Tool →</span></Link>)}</div>}
            {hubTab==="Reels"&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(reels.data??[]).slice(0,6).map((reel)=><Link key={reel.id} to="/reels" className="group overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 text-white"><div className="aspect-[9/16] max-h-72 overflow-hidden"><img src={reel.thumbnail_url} alt="" className="h-full w-full object-cover opacity-80 transition-transform group-hover:scale-105"/></div><div className="p-3"><p className="text-xs font-black text-sky-300">{reel.category}</p><h3 className="mt-1 font-heading text-lg">{reel.title}</h3></div></Link>)}<Link to="/reels" className="grid min-h-40 place-items-center rounded-2xl bg-indigo-600 p-6 text-center font-heading text-xl font-bold text-white">Launch Fullscreen Reels →</Link></div>}
          </div>
        </div>
      </section>
      <section className="relative isolate overflow-hidden bg-slate-950 text-white" data-testid="portal-home">
        <div className="absolute inset-0 opacity-70" style={{ background: `radial-gradient(circle at 20% 20%, ${site.primary_color}, transparent 35%), radial-gradient(circle at 80% 30%, ${site.secondary_gradient_color}, transparent 38%), linear-gradient(135deg,#020617,#0f172a)` }} />
        {site.hero_banners?.filter((b) => b.enabled).slice(0, 1).map((banner) => (
          <div key={banner.id} className="absolute inset-0">
            {banner.media_type === "video" && banner.media_url ? <video src={banner.media_url} autoPlay muted loop className="h-full w-full object-cover opacity-20" /> : banner.media_url ? <img src={banner.media_url} alt="" className="h-full w-full object-cover opacity-20" /> : null}
          </div>
        ))}
        <div className="relative mx-auto grid max-w-7xl gap-8 px-4 py-16 sm:px-8 lg:grid-cols-[1.15fr_.85fr] lg:py-24">
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col justify-center">
            <span className="w-fit rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold backdrop-blur">Government Exam Portal</span>
            <h1 className="mt-5 max-w-3xl font-heading text-5xl font-bold leading-[1.05] sm:text-6xl" data-testid="hero-title">{activeHeroBanner?.headline || "Prepare. Track. Get Exam Ready."}</h1>
            <p className="mt-5 max-w-2xl text-lg text-slate-200">{activeHeroBanner?.subtext || "Live current affairs, exam notifications, test series and focused help — in one vibrant portal."}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/current-affairs" className="rounded-2xl bg-rose-600 px-6 py-3 font-bold shadow-[0_14px_35px_-12px_rgba(225,29,72,.9)] transition-transform hover:-translate-y-1">Explore Current Affairs</Link>
              <Link to="/desk/exam-notifications" className="rounded-2xl border border-white/30 bg-white/10 px-6 py-3 font-bold backdrop-blur transition-transform hover:-translate-y-1">Exam Notifications</Link>
              {activeHeroBanner?.cta_text && <Link to={activeHeroBanner.cta_link || "/"} className="rounded-2xl bg-white px-6 py-3 font-bold text-slate-900">{activeHeroBanner.cta_text}</Link>}
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4 [perspective:1000px]">
            {site.countdown?.enabled && <div style={{ background: site.countdown.banner_color }} className="rounded-3xl p-5 shadow-[0_22px_55px_-25px_rgba(0,0,0,.8)]">
              <p className="text-xs font-black uppercase tracking-[0.18em]">Live Countdown</p><p className="mt-1 font-heading text-2xl font-bold">{site.countdown.title}</p>
              <Countdown target={site.countdown.target} />
            </div>}
            <Link to="/desk/exam-notifications" className="group rounded-3xl border border-white/20 bg-white/10 p-5 backdrop-blur-xl transition-transform duration-300 hover:-translate-y-2 hover:rotate-1">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-amber-300">Latest updates</p><p className="mt-2 font-heading text-2xl font-bold">Exam Notifications</p>
              <p className="mt-2 text-sm text-slate-300">Jobs, admit cards, results and admissions in one desk.</p>
            </Link>
          </motion.div>
        </div>
      </section>
      {site.promo_blocks?.filter((b) => b.enabled).map((block) => (
        <section key={block.id} className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl">
            {block.media_url && <img src={block.media_url} alt={block.title} className="h-64 w-full object-cover" />}
            {block.link ? <a href={block.link} className="block p-5 font-heading text-2xl font-bold">{block.title}</a> : <h2 className="p-5 font-heading text-2xl font-bold">{block.title}</h2>}
          </div>
        </section>
      ))}

      <BannerCarousel banners={site.banners} />
      {site.blocks.map((b) => <BlockView key={b.id} b={b} />)}

      {site.stats.length > 0 && (
        <section className="mx-auto mt-16 grid max-w-7xl grid-cols-2 gap-6 px-4 text-center sm:px-8 lg:grid-cols-4" data-testid="landing-stats">
          {site.stats.map((s, i) => (
            <motion.div key={i} {...reveal} transition={{ ...reveal.transition, delay: i * 0.08 }} className="rounded-2xl border border-slate-200 bg-white py-8">
              <p className="font-mono text-3xl font-bold text-sky-700">{s.value}</p><p className="mt-1 text-sm text-slate-500">{s.label}</p>
            </motion.div>
          ))}
        </section>
      )}

      <section id="features" className="mx-auto max-w-7xl px-4 py-24 sm:px-8">
        <motion.div {...reveal}>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">100% Prelims & Mains prep with daily guidance</p>
          <h2 className="mt-3 max-w-2xl font-heading text-4xl tracking-tight sm:text-5xl">Habit discipline meets pattern intelligence.</h2>
        </motion.div>
        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body, to }, i) => (
            <motion.div key={title} {...reveal} transition={{ ...reveal.transition, delay: (i % 3) * 0.1 }} className={i === 0 ? "lg:col-span-2" : ""}>
              <Link to={to} data-testid={`feature-${to.slice(1)}`}
                className="group block h-full rounded-3xl border border-slate-200/90 bg-white p-7 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_16px_40px_-16px_rgba(2,132,199,0.35)]">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-700 transition-transform duration-300 group-hover:rotate-6 group-hover:scale-110"><Icon className="size-6" /></span>
                <h3 className="mt-5 font-heading text-2xl">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
              </Link>
            </motion.div>
          ))}
        </div>
      </section>

      {site.testimonials.length > 0 && (
        <section className="bg-white py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-8">
            <motion.h2 {...reveal} className="text-center font-heading text-4xl tracking-tight">Aspirants who stopped guessing.</motion.h2>
            <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
              {site.testimonials.map((t, i) => (
                <motion.figure key={i} {...reveal} transition={{ ...reveal.transition, delay: i * 0.1 }} className="rounded-3xl border border-slate-200 bg-[#F8FAFC] p-7" data-testid={`testimonial-${i}`}>
                  <blockquote className="text-slate-700">“{t.quote}”</blockquote>
                  <figcaption className="mt-5 flex items-center gap-3">
                    <span className="flex size-10 items-center justify-center rounded-full bg-sky-100 font-heading text-sky-700">{t.name[0]}</span>
                    <span><span className="block text-sm font-semibold">{t.name}</span><span className="block text-xs text-emerald-700">{t.air}</span></span>
                  </figcaption>
                </motion.figure>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="bg-slate-950 px-4 py-14 text-white">
        <div className="mx-auto max-w-7xl">
          <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[0.18em] text-sky-300">Exam News & Teacher Reels</p><h2 className="mt-2 font-heading text-3xl font-black">Night & Quick Revision</h2></div><Link to="/reels" className="rounded-full bg-indigo-600 px-5 py-2 text-sm font-bold">Watch Fullscreen Reels →</Link></div>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">{(reels.data??[]).slice(0,6).map((reel,index)=>{const embed=reel.media_type==="youtube_short"?youtubeEmbed(reel.video_url):null;return <div key={reel.id} className="relative aspect-[9/16] overflow-hidden rounded-2xl border border-white/10 bg-slate-800"><Link to="/reels" className="group absolute inset-0">{embed&&index===homeYoutubeReelIndex?<iframe src={`${embed}?autoplay=1&mute=1&loop=1&playlist=${embed.split("/").pop()}&controls=0&modestbranding=1&rel=0&playsinline=1`} title={reel.title} className="pointer-events-none h-full w-full border-0" allow="autoplay; encrypted-media"/>:<img src={reel.thumbnail_url||(embed?`https://img.youtube.com/vi/${embed.split("/").pop()}/hqdefault.jpg`:"")} alt="" loading="lazy" className="h-full w-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-105"/>}<span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black p-3"><span className="block text-[10px] text-sky-200">{reel.teacher_name||reel.category}</span><span className="line-clamp-2 text-sm font-bold">{reel.title}</span></span></Link>{reel.linked_cbt_test_id&&<Link to={`/test-series/${reel.linked_cbt_test_id}`} className="absolute right-2 top-2 z-10 rounded-full border border-white/30 bg-black/65 px-2 py-1 text-[9px] font-bold text-white">{reel.quiz_verification_status==="partner_verified"||reel.quiz_verification_status==="admin_verified"?"Teacher Verified ✓":"AI Practice Quiz"} · Start</Link>}</div>})}<Link to="/reels" className="grid min-h-40 place-items-center rounded-2xl bg-indigo-600 p-6 text-center font-heading text-xl font-bold text-white">Launch Fullscreen Reels →</Link></div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-gradient-to-br from-sky-700 to-slate-900 py-24 text-center text-white">
        <motion.div {...reveal} className="relative mx-auto max-w-3xl px-4">
          <h2 className="font-heading text-4xl sm:text-5xl">Sheelam Param Bhushanam.</h2>
          <p className="mt-4 text-sky-100">Character is the highest ornament. Start building it — one target at a time.</p>
          <Link to="/login" data-testid="footer-cta" className="mt-8 inline-block rounded-full bg-emerald-500 px-8 py-3 font-semibold text-white transition-transform hover:-translate-y-0.5 hover:bg-emerald-600">{site.cta_label}</Link>
        </motion.div>
      </section>

      <SiteFooter />
    </div>
  );
}
