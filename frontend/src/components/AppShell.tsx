import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight, BarChart3, Bell, BellRing, BookOpen, BrainCircuit, ChevronDown, ChevronRight, FileText, GraduationCap, KeyRound, Layers, LayoutDashboard, LogOut, Menu, Palette, ShieldCheck,
  MessageCircle, Newspaper, PenLine, Settings, Target, Zap, ClipboardList, Bot, Megaphone,
  Package, ShoppingBag, Sparkles, SquarePlay, Coins, Printer, Gift, Image as ImageIcon, IdCard, Share2, Store, Smartphone,
} from "lucide-react";
import { Facebook, Instagram, Send, Youtube } from "lucide-react";
import { useMe } from "@/hooks/useMe";
import { canAccessAdmin, isControlPanelUser } from "@/lib/persistedUser";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import { usePublicSiteSettings, useSite } from "@/hooks/useSite";
import { useAlertFeed } from "@/hooks/useAccess";
import { apiGet, apiPost } from "@/lib/api";
import type { Board, BrandHeaderConfig, NavItem, SiteSettings } from "@/lib/types";
import { endSession } from "@/lib/session";
import { beginSession } from "@/lib/session";
import { DEMO_ROLES, type DemoRole } from "@/lib/demoRoles";
import type { AuthResponse } from "@/lib/types";
import { applyAppearanceTheme, APPEARANCE_THEMES, getAppearanceTheme, getEnabledAppearanceThemes } from "@/lib/appearanceThemes";
import type { AppearanceTheme } from "@/lib/appearanceThemes";
import { InstallAppButton } from "@/components/InstallAppButton";
import { isUiControlEnabled, uiControlLabel } from "@/lib/siteControls";
import { DEFAULT_FOOTER_ECOSYSTEM_BADGES, mergeFooterEcosystemBadges, type FooterBadge, type FooterBadgeId } from "@/lib/footerBadges";
import { ecosystemReferralUrl } from "@/lib/ecosystem";
import type { PrintCatalog, PrintCategory, PrintService } from "@/lib/printCatalog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { toast } from "sonner";
import { resolveHelpRole } from "@/lib/helpRoles";

export function Accent({ text, className = "text-sky-500" }: { text: string; className?: string }) {
  return <>{text.split(/(\*[^*]+\*)/g).map((p, i) => (p.startsWith("*") && p.endsWith("*") && p.length > 2 ? <span key={i} className={className}>{p.slice(1, -1)}</span> : p))}</>;
}

export const DEFAULT_NAV: NavItem[] = [
  { label: "Current Affairs", to: "/current-affairs", group: "main", highlight: false, badge: "LIVE" },
  { label: "Tests / Exams", to: "/test-series", group: "main", highlight: false, badge: "" },
  { label: "Mains", to: "/mains-evaluator", group: "more", highlight: false, badge: "" },
  { label: "PYQ Practice", to: "/pyq-practice", group: "more", highlight: false, badge: "" },
  { label: "AI Examiner", to: "/ai-examiner", group: "more", highlight: false, badge: "" },
  { label: "AI Mentor", to: "/ai-mentor", group: "more", highlight: false, badge: "" },
  { label: "Material", to: "/study-material", group: "more", highlight: false, badge: "" },
];

const ICONS: [string, typeof Bell][] = [
  ["/dashboard", LayoutDashboard], ["/current-affairs", Newspaper], ["/desk", Megaphone], ["/test-series", Target],
  ["/courses", GraduationCap], ["/store", ShoppingBag], ["/orders", Package], ["/mains", PenLine], ["/pyq", ClipboardList], ["/ai-examiner", BrainCircuit],
  ["/ai-mentor", Bot], ["/study", BookOpen], ["/analytics", BarChart3], ["/alerts", Bell], ["/admin", Settings],
];
const iconFor = (to: string) => ICONS.find(([p]) => to.startsWith(p))?.[1] ?? Zap;
const slug = (to: string) => to.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home";
const examSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const FOOTER_PARTNER_HUB_HIGHLIGHT_EVENT = "kapaglobal:highlight-footer-partners";

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: "instant" });
}

function scrollToFooterPartnerHub() {
  const hub = document.getElementById("footer-partner-hub");
  if (!hub) return;
  hub.scrollIntoView({ behavior: "smooth", block: "center" });
  window.dispatchEvent(new Event(FOOTER_PARTNER_HUB_HIGHLIGHT_EVENT));
}

function FooterPartnerLinks({ controls, highlighted, helpRole }: { controls?: SiteSettings["ui_controls"]; highlighted: boolean; helpRole: string }) {
  const highlightClass = highlighted ? "ring-2 ring-amber-400 ring-offset-2 ring-offset-slate-950" : "";
  return <>
    {isUiControlEnabled(controls, "footer_brand_pitch") && <Link to="/partner?tab=pitch" onClick={scrollToTop} data-testid="footer-brand-pitch" className={`rounded-full font-bold text-amber-200 transition-shadow hover:text-white ${highlightClass}`}>{uiControlLabel(controls, "footer_brand_pitch")}</Link>}
    {isUiControlEnabled(controls, "footer_partner_login") && <Link to="/partner?tab=login" onClick={scrollToTop} data-testid="footer-partner-login" className={`rounded-full font-semibold text-sky-200 transition-shadow hover:text-white ${highlightClass}`}>{uiControlLabel(controls, "footer_partner_login")}</Link>}
    {isUiControlEnabled(controls, "footer_print_partner") && <Link to="/print-publish/partner" onClick={scrollToTop} data-testid="footer-print-partner" className={`rounded-full font-semibold text-violet-200 transition-shadow hover:text-white ${highlightClass}`}>{uiControlLabel(controls, "footer_print_partner")}</Link>}
    {isUiControlEnabled(controls, "footer_affiliate") && <Link to="/affiliate" onClick={scrollToTop} data-testid="footer-affiliate" className={`rounded-full font-semibold text-emerald-300 transition-shadow ${highlightClass}`}>{uiControlLabel(controls, "footer_affiliate")}</Link>}
    {isUiControlEnabled(controls, "footer_print_tracking") && <Link to="/print-publish/track" onClick={scrollToTop} data-testid="footer-print-tracking" className={`rounded-full font-semibold text-sky-200 transition-shadow hover:text-white ${highlightClass}`}>{uiControlLabel(controls, "footer_print_tracking")}</Link>}
    {isUiControlEnabled(controls, "footer_live_demo") && <Link to="/demo" onClick={scrollToTop} data-testid="footer-live-demo" className={`rounded-full font-semibold text-amber-200 transition-shadow hover:text-white ${highlightClass}`}>{uiControlLabel(controls, "footer_live_demo")}</Link>}
    {isUiControlEnabled(controls, "footer_help_support") && <Link to={`/help?role=${helpRole}`} onClick={scrollToTop} data-testid="footer-help-support" className={`rounded-full font-black text-cyan-200 transition-shadow hover:text-white ${highlightClass}`}>{uiControlLabel(controls, "footer_help_support")}</Link>}
    {isUiControlEnabled(controls, "footer_booksdom") && <Link to="/ecosystem/booksdom" onClick={scrollToTop} data-testid="footer-booksdom" className={`rounded-full bg-amber-300 px-3 py-1.5 font-black text-slate-950 shadow-md shadow-amber-300/20 transition hover:bg-amber-200 ${highlightClass}`}>{uiControlLabel(controls, "footer_booksdom")}</Link>}
    {isUiControlEnabled(controls, "footer_kapamart") && <Link to="/ecosystem/kapamart" onClick={scrollToTop} data-testid="footer-kapamart" className={`rounded-full bg-lime-300 px-3 py-1.5 font-black text-slate-950 shadow-md shadow-lime-300/20 transition hover:bg-lime-200 ${highlightClass}`}>{uiControlLabel(controls, "footer_kapamart")}</Link>}
  </>;
}

function BadgeLogo({ badge, id }: { badge: FooterBadge; id: FooterBadgeId }) {
  const [failed, setFailed] = useState(false);
  const Icon = id === "booksdom" ? BookOpen : id === "kapamart" ? Store : Smartphone;
  return (
    <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/15 bg-white p-2 shadow-lg shadow-black/20">
      {badge.logo_url && !failed
        ? <img src={badge.logo_url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-contain" />
        : <span className="grid size-full place-items-center rounded-xl text-slate-950" style={{ backgroundColor: `${badge.accent_color}30` }}><Icon className="size-7" style={{ color: badge.accent_color }} /></span>}
    </div>
  );
}

function shareKapaGlobal(url: string) {
  if (navigator.share) {
    void navigator.share({ title: "KapaGlobal App", text: "Learn, practice and earn KapaCoins with KapaGlobal.", url }).catch((error: unknown) => {
      if (error instanceof Error && error.name !== "AbortError") toast.error("Could not share the KapaGlobal link");
    });
    return;
  }
  if (!navigator.clipboard?.writeText) {
    toast.error("Sharing is not available in this browser");
    return;
  }
  void navigator.clipboard.writeText(url).then(
    () => toast.success("KapaGlobal link copied"),
    () => toast.error("Could not copy the KapaGlobal link"),
  );
}

function FooterEcosystemBadgeBar({ highlightClass, userId }: { highlightClass: string; userId?: string }) {
  const { data: settings } = usePublicSiteSettings();
  const config = mergeFooterEcosystemBadges(settings?.footer_ecosystem_badges ?? DEFAULT_FOOTER_ECOSYSTEM_BADGES);
  const badges = (Object.entries(config.badges) as [FooterBadgeId, FooterBadge][]).filter(([, badge]) => badge.enabled);
  if (!badges.length) return null;
  return (
    <section id="footer-partner-hub" data-testid="footer-ecosystem-showcase" className={`relative mx-auto w-full max-w-[1320px] rounded-[1.75rem] border border-white/10 bg-slate-950/75 p-4 text-white shadow-2xl shadow-black/20 backdrop-blur-xl transition-shadow sm:p-6 ${highlightClass}`}>
      {config.spotlight_enabled && config.spotlight_text.trim() && <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-300/20 bg-gradient-to-r from-amber-300/10 via-white/[0.04] to-sky-300/10 px-3 py-2.5 text-xs font-bold text-white/85"><Sparkles className="size-4 shrink-0 text-amber-300" /><span>{config.spotlight_text}</span></div>}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div><p className="text-[10px] font-black uppercase tracking-[.2em] text-sky-300">Official platforms & apps</p><h2 className="mt-1 font-heading text-lg font-black sm:text-xl">Explore Our Sister Platforms & Apps</h2></div>
        <span className="text-[10px] font-semibold text-white/45">Official links · secure external checkout</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {badges.map(([id, badge]) => {
          const isKapaGlobal = id === "kapaglobal";
          const destination = isKapaGlobal ? "https://kapaglobal.in/" : ecosystemReferralUrl(badge.destination_url, userId);
          const hubPath = id === "booksdom" ? "/ecosystem/booksdom" : id === "kapamart" ? "/ecosystem/kapamart" : "";
          return (
            <article key={id} className="rounded-2xl border bg-gradient-to-br from-white/[0.075] to-white/[0.025] p-4 shadow-lg shadow-black/10" style={{ borderColor: `${badge.accent_color}70`, boxShadow: `inset 0 1px 0 ${badge.accent_color}18, 0 16px 38px -28px ${badge.accent_color}aa` }}>
              <div className="flex items-start gap-3">
                <BadgeLogo badge={badge} id={id} />
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-black uppercase tracking-[.12em] text-white/55">{badge.eyebrow}</p>
                  <h3 className="mt-1 font-heading text-lg font-black leading-tight text-white">{badge.title}</h3>
                  <p className="mt-2 inline-flex max-w-full rounded-full px-2.5 py-1 text-[9px] font-black leading-snug text-slate-950" style={{ backgroundColor: badge.accent_color }}>{badge.offer}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {isKapaGlobal ? <>
                  <div className="flex-1"><InstallAppButton compact dark /></div>
                  <button type="button" onClick={() => shareKapaGlobal(badge.destination_url)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-white/20 px-3 text-[10px] font-black text-white transition hover:bg-white/10"><Share2 className="size-3.5" /> Share App</button>
                  <a href={badge.destination_url} target="_blank" rel="noopener noreferrer" className="w-full text-center text-[10px] font-bold text-white/55 hover:text-white">Open KapaGlobal ↗</a>
                </> : <>
                  <a href={destination} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-full px-3 text-[10px] font-black text-slate-950 transition hover:brightness-110" style={{ backgroundColor: badge.accent_color }}>{id === "booksdom" ? "Open Store ↗" : "Order Fast ↗"}</a>
                  <Link to={hubPath} onClick={scrollToTop} className="inline-flex min-h-9 flex-1 items-center justify-center rounded-full border border-white/20 px-3 text-center text-[10px] font-black text-white transition hover:bg-white/10">{badge.hub_label}</Link>
                </>}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

type OfferNavCategory = { id:string; name:string; parent_id:string };
type OfferNavItem = { id:string; title:string; brand_name?:string; category_id:string; coins_earned?:number; coins_required?:number };
type OfferBrandNav = { id:string; brand_name:string; slug:string; vertical:string; product_count:number };
type OfferProductNav = { id:string; title:string; category:string; subcategory:string; price_inr:number; discount_pct:number };
const PRINT_ICONS: Record<string, typeof Printer> = {
  FileText, BookOpen, GraduationCap, IdCard, Megaphone, Image: ImageIcon, Gift, Printer,
};
const printIcon = (name: string) => PRINT_ICONS[name] ?? Printer;
function PrintPublishMenu({ label, mobile = false, onNavigate = () => undefined }: { label: string; mobile?: boolean; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("");
  const { data, isError } = useQuery({ queryKey: ["print-publish", "catalog"], queryFn: () => apiGet<PrintCatalog>("/print/catalog"), staleTime: 60_000 });
  const categories = data?.categories ?? [];
  const selected = categories.find((category) => category.id === activeCategory) ?? categories[0];
  const serviceLink = (service: PrintService) => `/print-publish?service=${encodeURIComponent(service.slug)}`;
  const categoryButton = (category: PrintCategory) => {
    const Icon = printIcon(category.icon);
    return <button key={category.id} type="button" onMouseEnter={() => setActiveCategory(category.id)} onClick={() => setActiveCategory(category.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-xs font-bold ${selected?.id === category.id ? "bg-emerald-50 text-emerald-900" : "text-slate-700 hover:bg-slate-50"}`}>
    {category.thumbnail_url ? <img src={category.thumbnail_url} alt="" className="size-9 shrink-0 rounded-lg object-cover"/> : <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-800"><Icon className="size-4"/></span>}
    <span className="min-w-0 flex-1">{category.name}<span className="mt-0.5 block text-[10px] font-medium text-slate-500">{category.services.length} services</span></span><ChevronRight className="size-4 shrink-0"/>
  </button>;
  };
  const services = selected?.services ?? [];
  if (mobile) return <div className="contents">
    <button type="button" onClick={() => setOpen((value) => !value)} aria-label="Open Print & Publish menu" aria-expanded={open} data-testid="mobile-nav-print-publish" className="flex min-h-[88px] flex-col items-start justify-between rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-3 text-left text-xs font-bold text-emerald-900 shadow-sm">
      <span className="grid size-9 place-items-center rounded-xl bg-emerald-100"><Printer className="size-5"/></span><span className="flex w-full items-center justify-between">{label}<ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`}/></span>
    </button>
    {open && <div className="col-span-2 rounded-2xl border border-emerald-200 bg-white p-3">
      <div className="flex gap-2 overflow-x-auto pb-2">{categories.map((category) => <button key={category.id} type="button" onClick={() => setActiveCategory(category.id)} className={`shrink-0 rounded-full px-3 py-2 text-[10px] font-bold ${selected?.id === category.id ? "bg-emerald-700 text-white" : "bg-slate-100 text-slate-700"}`}>{category.name}</button>)}</div>
      {selected && <div className="grid gap-2 sm:grid-cols-2">{services.map((service) => { const Icon = printIcon(service.icon); return <Link key={service.id} to={serviceLink(service)} onClick={onNavigate} className="flex items-center gap-3 rounded-xl border p-2.5 hover:border-emerald-300 hover:bg-emerald-50/50">
        {service.thumbnail_url ? <img src={service.thumbnail_url} alt="" className="size-10 shrink-0 rounded-lg object-cover"/> : <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><Icon className="size-4"/></span>}
        <span className="min-w-0 flex-1"><span className="block text-xs font-bold text-slate-800">{service.name}</span><span className="text-[10px] text-slate-500">{service.tag || `From ₹${service.base_rate}/${service.rate_unit === "page" ? "page" : "item"}`}</span></span>
      </Link>; })}</div>}
      {isError && <p role="alert" className="mt-2 text-xs text-rose-700">Print catalog could not be loaded.</p>}
      <Link to="/print-publish" onClick={onNavigate} className="mt-3 flex items-center justify-between rounded-xl bg-slate-950 px-3 py-2.5 text-xs font-black text-white">Browse print & publish<ArrowUpRight className="size-4"/></Link>
    </div>}
  </div>;
  return <div className="order-7 relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <div className="flex items-center"><Link to="/print-publish" className="rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-emerald-50">{label}</Link><button type="button" onClick={() => setOpen((value) => !value)} aria-label="Open Print & Publish menu" aria-expanded={open} data-testid="nav-print-publish-dropdown" className="rounded-full p-2 text-slate-700 hover:bg-emerald-50"><ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`}/></button></div>
    {open && <div className="fixed left-1/2 top-16 z-[70] w-[940px] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_28px_80px_-24px_rgba(15,23,42,.45)]" data-testid="print-publish-mega-dropdown"><div className="grid min-h-64 grid-cols-[280px_1fr]">
      <div className="border-r border-slate-100 p-3"><p className="px-3 py-2 text-[10px] font-black uppercase tracking-[.18em] text-slate-400">Print categories</p>{categories.map(categoryButton)}</div>
      <div className="p-5"><div className="mb-4 flex items-center justify-between"><div><p className="text-[10px] font-black uppercase tracking-widest text-emerald-700">Services</p><h3 className="mt-1 font-heading text-xl font-black">{selected?.name ?? "Print & Publish"}</h3></div><Link to="/print-publish" onClick={() => setOpen(false)} className="text-xs font-black text-indigo-700">Live calculator →</Link></div>
        {services.length ? <div className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto">{services.map((service) => { const Icon = printIcon(service.icon); return <Link key={service.id} to={serviceLink(service)} onClick={() => setOpen(false)} className="group flex items-center gap-3 rounded-xl border border-slate-100 p-3 hover:border-emerald-300 hover:bg-emerald-50/50">
          {service.thumbnail_url ? <img src={service.thumbnail_url} alt="" className="size-10 shrink-0 rounded-lg object-cover"/> : <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><Icon className="size-4"/></span>}
          <span className="min-w-0 flex-1"><span className="block text-xs font-bold text-slate-800">{service.name}</span><span className="text-[10px] text-slate-500">{service.tag || `From ₹${service.base_rate}/${service.rate_unit === "page" ? "page" : "item"}`}</span></span><ChevronRight className="size-4 shrink-0 text-slate-400 group-hover:text-emerald-700"/>
        </Link>; })}</div> : <p className="rounded-xl bg-slate-50 p-5 text-xs text-slate-500">{isError ? "Print catalog could not be loaded." : "No active services in this category yet."}</p>}
      </div>
    </div></div>}
  </div>;
}

function OffersMenu({ mobile=false, onNavigate=()=>undefined, label="Best Deals" }: { mobile?:boolean; onNavigate?:()=>void; label?:string }) {
  const [open,setOpen]=useState(false);const [activeCategory,setActiveCategory]=useState("");const [activeSub,setActiveSub]=useState("");
  const {data}=useQuery({queryKey:["offers","catalog","navbar"],queryFn:()=>apiGet<{categories:OfferNavCategory[];offers:OfferNavItem[]}>("/offers/catalog"),staleTime:60_000});
  const {data:brands}=useQuery({queryKey:["affiliate","brands","navbar"],queryFn:()=>apiGet<OfferBrandNav[]>("/offers/brands"),staleTime:60_000});
  const firstBrand=brands?.[0];const store=useQuery({queryKey:["affiliate","navbar-store",firstBrand?.slug],queryFn:()=>apiGet<{products:OfferProductNav[]}>(`/offers/brands/${firstBrand?.slug}?limit=8`),enabled:!!firstBrand,staleTime:60_000});
  const categories=data?.categories.filter(c=>!c.parent_id)??[];const selectedCategory=activeCategory||categories[0]?.id||"";const children=data?.categories.filter(c=>c.parent_id===selectedCategory)??[];const selectedChild=activeSub||children[0]?.id||"";const offers=(data?.offers??[]).filter(o=>o.category_id===selectedChild).slice(0,5);
  const linkClass=mobile?"flex min-h-[88px] flex-col items-start justify-between rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-3 text-left text-xs font-bold text-amber-900 shadow-sm":"";
  return mobile?<div className="contents"><button type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open} data-testid="mobile-nav-offers" className={linkClass}><span className="grid size-9 place-items-center rounded-xl bg-amber-100 text-amber-700"><Coins className="size-5"/></span><span className="flex w-full items-center justify-between">{label} <ChevronDown className={`size-3.5 transition-transform ${open?"rotate-180":""}`}/></span></button>{open&&<div className="col-span-2 rounded-2xl border border-amber-200 bg-white p-3"><Link to="/offers" onClick={onNavigate} className="mb-2 flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs font-black text-amber-900">Browse all offers <ArrowUpRight className="size-4"/></Link>{(brands??[]).map(brand=><Link key={brand.id} to={`/offers/brand/${brand.slug}`} onClick={onNavigate} className="mr-1 inline-flex rounded-full border bg-white px-2.5 py-1.5 text-[10px] font-bold text-indigo-800">{brand.brand_name} · {brand.product_count} products</Link>)}<div className="grid gap-2 sm:grid-cols-3">{categories.map(c=><section key={c.id}><button onClick={()=>{setActiveCategory(c.id);setActiveSub("")}} className={`w-full rounded-lg px-2 py-2 text-left text-xs font-black ${c.id===selectedCategory?"bg-indigo-50 text-indigo-800":"text-slate-700"}`}>{c.name}</button>{c.id===selectedCategory&&children.map(child=><div key={child.id}><button onClick={()=>setActiveSub(child.id)} className={`w-full rounded-md px-2 py-1.5 text-left text-[11px] ${child.id===selectedChild?"font-bold text-indigo-700":"text-slate-500"}`}>{child.name}</button>{child.id===selectedChild&&offers.map(o=><Link key={o.id} to="/offers" onClick={onNavigate} className="block truncate px-2 py-1 text-[10px] font-semibold text-slate-700">{o.title} · {o.coins_required?`${o.coins_required} coins`: `+${o.coins_earned??0} coins`}</Link>)}</div>)}</section>)}</div></div>}</div>:<div className="order-6 relative" onMouseEnter={()=>setOpen(true)} onMouseLeave={()=>setOpen(false)}><div className="flex items-center"><Link to="/offers" className="rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-amber-50">{label}</Link><button type="button" onClick={()=>setOpen(v=>!v)} aria-label="Open offers mega menu" aria-expanded={open} data-testid="nav-offers-dropdown" className="rounded-full p-2 text-slate-700 hover:bg-amber-50"><ChevronDown className={`size-3.5 transition-transform ${open?"rotate-180":""}`}/></button></div>{open&&<div className="fixed left-1/2 top-16 z-[70] w-[940px] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_28px_80px_-24px_rgba(15,23,42,.45)]" data-testid="offers-mega-dropdown"><div className="grid min-h-64 grid-cols-[245px_280px_1fr]"><div className="border-r p-3"><p className="px-2 py-2 text-[10px] font-black uppercase tracking-widest text-slate-400">Offer categories</p>{categories.map(c=><button key={c.id} onMouseEnter={()=>{setActiveCategory(c.id);setActiveSub("")}} onClick={()=>setActiveCategory(c.id)} className={`flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-xs font-bold ${c.id===selectedCategory?"bg-indigo-50 text-indigo-800":"text-slate-600 hover:bg-slate-50"}`}>{c.name}<ChevronRight className="ml-auto size-4"/></button>)}</div><div className="border-r p-3"><p className="px-2 py-2 text-[10px] font-black uppercase tracking-widest text-slate-400">Sub-categories</p>{children.map(c=><button key={c.id} onMouseEnter={()=>setActiveSub(c.id)} onClick={()=>setActiveSub(c.id)} className={`flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-xs font-bold ${c.id===selectedChild?"bg-amber-50 text-amber-900":"text-slate-600 hover:bg-slate-50"}`}>{c.name}<ChevronRight className="ml-auto size-4"/></button>)}</div><div className="p-4"><div className="flex items-center justify-between"><p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Live offers & deals</p><Link to="/offers" className="text-[10px] font-black text-indigo-700">View all →</Link></div>{firstBrand&&<Link to={`/offers/brand/${firstBrand.slug}`} className="mt-3 block rounded-xl bg-indigo-50 px-3 py-2 text-[10px] font-black text-indigo-800">{firstBrand.brand_name} storefront · {firstBrand.product_count} products</Link>}{offers.map(o=><Link key={o.id} to="/offers" className="mt-2 flex items-center gap-3 rounded-xl border border-slate-100 p-3 hover:border-indigo-200 hover:bg-indigo-50/40"><span className="grid size-9 place-items-center rounded-lg bg-amber-50 text-amber-700"><Coins className="size-4"/></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold">{o.title}</span><span className="text-[10px] text-slate-500">{o.brand_name||"KapaGlobal"}</span></span><span className="text-[10px] font-black text-amber-700">{o.coins_required?`Redeem ${o.coins_required}`:`+${o.coins_earned??0} coins`}</span></Link>)}{!offers.length&&<p className="mt-4 rounded-xl bg-slate-50 p-4 text-xs text-slate-500">Fresh partner deals coming soon.</p>}</div></div></div>}</div>;
}

interface ExamCatalogItem {
  id: string;
  name: string;
  image_url: string;
  icon_url: string;
  accent_color: string;
  order: number;
  is_active: boolean;
}
interface ExamFolderItem {
  id: string;
  category_id: string;
  name: string;
  logo_url: string;
  banner_url: string;
  tagline: string;
  order: number;
  is_active: boolean;
}
interface ExamSubfolderItem { id: string; exam_id: string; name: string; icon_url: string; order: number }
const FALLBACK_CATEGORIES: ExamCatalogItem[] = [
  { id:"cat-ssc", name:"SSC Exams", image_url:"", icon_url:"", accent_color:"#0284C7", order:1, is_active:true },
  { id:"cat-banking", name:"Banking Exams", image_url:"", icon_url:"", accent_color:"#059669", order:2, is_active:true },
  { id:"cat-upsc", name:"Civil Services Exam", image_url:"", icon_url:"", accent_color:"#7C3AED", order:3, is_active:true },
  { id:"cat-railway", name:"Railways Exams", image_url:"", icon_url:"", accent_color:"#EA580C", order:4, is_active:true },
];
const FALLBACK_FOLDERS: ExamFolderItem[] = [
  { id:"exam-ssc-cgl", category_id:"cat-ssc", name:"SSC CGL", logo_url:"", banner_url:"", tagline:"Combined Graduate Level", order:1, is_active:true },
  { id:"exam-ssc-chsl", category_id:"cat-ssc", name:"SSC CHSL", logo_url:"", banner_url:"", tagline:"Combined Higher Secondary Level", order:2, is_active:true },
  { id:"exam-ssc-gd", category_id:"cat-ssc", name:"SSC GD", logo_url:"", banner_url:"", tagline:"General Duty", order:3, is_active:true },
  { id:"exam-ibps-po", category_id:"cat-banking", name:"IBPS PO", logo_url:"", banner_url:"", tagline:"Probationary Officer", order:1, is_active:true },
  { id:"exam-upsc-cse", category_id:"cat-upsc", name:"UPSC CSE", logo_url:"", banner_url:"", tagline:"Civil Services Examination", order:1, is_active:true },
  { id:"exam-rrb-ntpc", category_id:"cat-railway", name:"RRB NTPC", logo_url:"", banner_url:"", tagline:"Non-Technical Popular Categories", order:1, is_active:true },
];

/** The menu: admin's list from site settings, else defaults with nav-visible desks after Current Affairs. */
export function useNavItems(): NavItem[] {
  const { data: site } = useSite();
  const { data: boards } = useQuery({ queryKey: ["boards"], queryFn: () => apiGet<Board[]>("/boards"), staleTime: 60_000 });
  const consolidatedPaths = ["/dashboard", "/analytics", "/alerts"];
  if (site?.nav_items?.length) return site.nav_items.filter((n) => n.group !== "hidden" && !["/courses", "/store", ...consolidatedPaths].includes(n.to));
  const desks: NavItem[] = (boards ?? []).filter((b) => b.show_in_nav).map((b) => ({ label: b.name, to: `/desk/${b.slug}`, group: "main", highlight: false, badge: "NEW" }));
  return [...DEFAULT_NAV.slice(0, 2), ...desks, ...DEFAULT_NAV.slice(2)].filter((n) => !["/courses", "/store"].includes(n.to));
}

function BrandSpotlightText({ text, color, glow, effect, testid, className = "" }: {
  text: string; color: string; glow: string; effect: BrandHeaderConfig["text_hover_animation"]; testid: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [spot, setSpot] = useState({ x: 50, y: 50 });
  const [active, setActive] = useState(false);
  const onMove = (event: React.MouseEvent<HTMLSpanElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    setSpot({ x: ((event.clientX - rect.left) / rect.width) * 100, y: ((event.clientY - rect.top) / rect.height) * 100 });
  };
  return (
    <span
      ref={ref}
      onMouseMove={onMove}
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      className={`brand-hover-text brand-hover-${effect} ${className}`}
      style={{ color, textShadow: `0 2px 0 ${glow}22` }}
      data-testid={testid}
    >
      {text}
      {effect === "cursor-spotlight" && (
        <span
          aria-hidden
          className="brand-hover-spotlight"
          style={{
            opacity: active ? 1 : 0,
            backgroundImage: `radial-gradient(circle 150px at ${spot.x}% ${spot.y}%, ${glow} 0%, ${color} 44%, transparent 82%)`,
            WebkitTextStroke: `0.6px ${glow}`,
            filter: `drop-shadow(0 0 8px ${glow})`,
          }}
        >{text}</span>
      )}
    </span>
  );
}

export function Logo({ light = false, compact = false, preview }: { light?: boolean; compact?: boolean; preview?: Pick<SiteSettings, "brand_name" | "brand_tag" | "logo_url" | "brand_header_config"> }) {
  const { data: site } = useSite();
  const { data: publicSettings } = usePublicSiteSettings();
  const { data: tenant } = useQuery({ queryKey: ["tenant-resolve", window.location.host, new URLSearchParams(window.location.search).get("tenant")], queryFn: () => apiGet<{status:string;brand_name?:string;logo_url?:string;primary_color?:string}>(`/tenant/resolve${new URLSearchParams(window.location.search).get("tenant")?`?tenant=${encodeURIComponent(new URLSearchParams(window.location.search).get("tenant")!)}`:""}`), staleTime: 60_000 });
  const settings = preview ?? site;
  const header = settings?.brand_header_config;
  const tenantReady = tenant?.status === "ready";
  const name = (tenantReady && tenant.brand_name) || publicSettings?.brand_name?.trim() || header?.title_text.trim() || settings?.brand_name || "KapaGlobal";
  const tagline = publicSettings?.tagline?.trim() || header?.punchline_text.trim() || settings?.brand_tag || "";
  const image = (tenantReady && tenant.logo_url) || publicSettings?.logo_url?.trim() || header?.logo_image_url.trim() || settings?.logo_url || "";
  const monogram = header?.monogram.trim() || name.slice(0, 1).toUpperCase();
  const animation = header?.animation_style || "rotating-cube";
  const gradient1 = header?.logo_gradient_1 || "#0EA5E9";
  const gradient2 = header?.logo_gradient_2 || "#8B5CF6";
  const speed = header?.animation_speed || 1;
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const onLogoMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (animation === "static") return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTilt({
      x: ((event.clientY - rect.top) / rect.height - 0.5) * -26,
      y: ((event.clientX - rect.left) / rect.width - 0.5) * 32,
    });
  };
  const faces = ["front", "back", "right", "left", "top", "bottom"];
  return (
    <Link to="/" className={`group flex min-w-0 items-center ${compact ? "gap-2 sm:gap-3" : "gap-3"}`} data-testid="brand-logo" aria-label={`${name}${tagline ? ` — ${tagline}` : ""}`}>
      <div
        className={`brand-logo-scene shrink-0 ${compact ? "header-brand-logo-scene" : ""}`}
        onMouseMove={onLogoMove}
        onMouseLeave={() => setTilt({ x: 0, y: 0 })}
        style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
        data-animation-style={animation}
        aria-hidden="true"
      >
        <div className={`brand-logo-cube brand-logo-${animation} ${compact ? "header-brand-logo-cube" : ""}`} style={{ animationDuration: `${9 / Math.max(0.3, speed)}s` }}>
          {faces.map((face, index) => (
            <span key={face} className={`brand-logo-face brand-logo-face-${face} ${compact ? `header-brand-logo-face-${face}` : ""}`} style={{ backgroundImage: `linear-gradient(145deg, ${gradient1}E8, ${gradient2}D8)` }}>
              {image
                ? <img src={image} alt="" className={`${compact ? "size-5 sm:size-6" : "size-7"} rounded-lg object-contain`} loading={index === 0 ? "eager" : "lazy"} />
                : <span className={`font-heading font-black text-white drop-shadow-lg ${compact ? "text-sm sm:text-base" : "text-lg"}`}>{monogram}</span>}
            </span>
          ))}
        </div>
      </div>
      <span className={`flex min-w-0 flex-col justify-center gap-1 ${compact ? "max-w-[calc(100vw-11rem)] sm:max-w-[360px]" : ""}`}>
        <BrandSpotlightText
          text={name}
          color={header?.title_color || (light ? "#FFFFFF" : "#0F172A")}
          glow={header?.spotlight_color || "#22D3EE"}
          effect={header?.text_hover_animation || "cursor-spotlight"}
          testid="brand-name"
          className={compact ? "block truncate text-sm font-bold sm:text-xl" : ""}
        />
        {tagline && <BrandSpotlightText
          text={tagline}
          color={header?.punchline_color || (light ? "#FDE68A" : "#B45309")}
          glow={header?.spotlight_color || "#22D3EE"}
          effect={header?.text_hover_animation || "cursor-spotlight"}
          testid="brand-tag"
          className={compact ? "hidden sm:block" : ""}
        />}
      </span>
    </Link>
  );
}

function SocialIcon({ social }: { social: { label: string; icon?: string; icon_url?: string } }) {
  const key = (social.icon || social.label).toLowerCase();
  if (social.icon_url) return <img src={social.icon_url} alt={social.label} className="h-5 w-5 object-contain" />;
  if (key.includes("facebook")) return <Facebook className="size-5" />;
  if (key.includes("instagram")) return <Instagram className="size-5" />;
  if (key.includes("youtube")) return <Youtube className="size-5" />;
  if (key.includes("telegram")) return <Send className="size-5" />;
  if (key.includes("whatsapp")) return <MessageCircle className="size-5" />;
  return <span className="text-xs font-black">{social.label.slice(0, 2).toUpperCase()}</span>;
}

function NavPill({ item }: { item: NavItem }) {
  const Icon = iconFor(item.to);
  return (
    <NavLink to={item.to} data-testid={`nav-link-${slug(item.to)}`} className="relative">
      {({ isActive }) => (
        <span className={`relative flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-[13px] font-semibold transition-colors ${
          isActive ? "text-sky-700" : item.highlight ? "text-white" : "text-slate-600 hover:text-slate-900"}`}>
          {isActive && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-full bg-sky-100/90 ring-1 ring-sky-200" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
          {item.highlight && !isActive && <span className="absolute inset-0 animate-[shimmer_3s_linear_infinite] rounded-full bg-[linear-gradient(110deg,var(--color-sky-600),var(--color-emerald-600),var(--color-sky-600))] bg-[length:200%_100%] shadow-md shadow-sky-600/30" />}
          <Icon className="relative size-4" />
          <span className="relative">{item.label}</span>
          {item.badge && (
            <span className={`relative rounded px-1 text-[9px] font-black leading-4 ${item.badge === "LIVE" ? "animate-pulse bg-rose-600 text-white" : "bg-amber-400 text-slate-900"}`}>{item.badge}</span>
          )}
        </span>
      )}
    </NavLink>
  );
}

function DesktopNav() {
  const { data: site } = useSite();
  const { data: publicSettings } = usePublicSiteSettings();
  const controls = publicSettings?.ui_controls ?? site?.ui_controls;
  const { pathname } = useLocation();
  const [examsOpen, setExamsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("");
  const [activeExam, setActiveExam] = useState("");
  const [pinnedCategory, setPinnedCategory] = useState("");
  const [pinnedExam, setPinnedExam] = useState("");
  const hoverTimer = useRef<number | null>(null);
  const { data: catalog } = useQuery({
    queryKey: ["exams", "catalog", "navbar"],
    queryFn: () => apiGet<{ categories: ExamCatalogItem[]; folders: ExamFolderItem[]; subfolders: ExamSubfolderItem[] }>("/exams/catalog"),
    staleTime: 30_000,
  });
  const mergedCategories = [...(catalog?.categories ?? []), ...FALLBACK_CATEGORIES.filter((fallback)=>!(catalog?.categories ?? []).some((item)=>item.id===fallback.id||item.name.toLowerCase()===fallback.name.toLowerCase()))];
  const categories = mergedCategories.filter((category, index, all) =>
    all.findIndex((item) => item.name.trim().toLowerCase() === category.name.trim().toLowerCase()) === index);
  const firstPopulated = categories.find((category)=>[...(catalog?.folders ?? []),...FALLBACK_FOLDERS].some((folder)=>folder.category_id===category.id))?.id || categories[0]?.id || "";
  const mergedFolders = [...(catalog?.folders ?? []), ...FALLBACK_FOLDERS.filter((fallback)=>!(catalog?.folders ?? []).some((item)=>item.id===fallback.id||item.name.toLowerCase()===fallback.name.toLowerCase()))];
  const active = activeCategory && mergedFolders.some((folder)=>folder.category_id===activeCategory) ? activeCategory : firstPopulated;
  const folders = mergedFolders.filter((folder) => folder.category_id === active);
  const activeExamId = activeExam || folders[0]?.id || "";
  const subfolders = (catalog?.subfolders ?? []).filter((subfolder) => subfolder.exam_id === activeExamId);
  const activeCategoryData = categories.find((category) => category.id === active);
  const hoverCategory = (id: string) => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      if (!pinnedCategory) { setActiveCategory(id); setActiveExam(""); }
    }, 250);
  };
  const pinCategory = (id: string) => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    setPinnedCategory(id); setActiveCategory(id); setPinnedExam(""); setActiveExam("");
  };
  const hoverExam = (id: string) => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      if (!pinnedExam) setActiveExam(id);
    }, 250);
  };
  const pinExam = (id: string) => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    setPinnedExam(id); setActiveExam(id);
  };
  const examHelp = [
    { key: "nav_mains_pyq", label: uiControlLabel(controls, "nav_mains_pyq"), to: "/pyq-practice", Icon: ClipboardList },
    { key: "nav_ai_examiner", label: uiControlLabel(controls, "nav_ai_examiner"), to: "/ai-examiner", Icon: BrainCircuit },
    { key: "nav_ai_mentor", label: uiControlLabel(controls, "nav_ai_mentor"), to: "/ai-mentor", Icon: Bot },
    { key: "nav_study_material", label: uiControlLabel(controls, "nav_study_material"), to: "/study-material", Icon: BookOpen },
  ].filter((item) => isUiControlEnabled(controls, item.key));
  return (
    <nav className="hidden items-center gap-1 rounded-full border border-slate-200/80 bg-white/75 p-1 shadow-[0_10px_35px_-18px_rgba(15,23,42,.45)] backdrop-blur-xl lg:flex" data-testid="desktop-nav">
      {isUiControlEnabled(controls, "nav_current_affairs") && <NavLink to="/current-affairs" className="order-3 flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-sky-50" data-testid="nav-link-current-affairs">
        {uiControlLabel(controls, "nav_current_affairs")}
        <span className="relative flex items-center gap-1 rounded-full bg-rose-600 px-1.5 py-0.5 text-[8px] font-black text-white shadow-[0_0_12px_rgba(225,29,72,.75)]">
          <span className="absolute size-2 animate-ping rounded-full bg-rose-300" /><span className="relative size-1.5 rounded-full bg-white" />LIVE
        </span>
      </NavLink>}
      {isUiControlEnabled(controls, "nav_exam_alerts") && <NavLink to="/desk/exam-notifications" className="order-1 flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-sky-50" data-testid="nav-link-exam-notifications">
        {uiControlLabel(controls, "nav_exam_alerts")}
        {site?.new_badge_visible && <span style={{ background: site.new_badge_color }} className="rounded px-1.5 py-0.5 text-[8px] font-black text-white">{site.new_badge_text || "NEW"}</span>}
      </NavLink>}
      {isUiControlEnabled(controls, "nav_reels") && <NavLink to="/reels" className="order-5 rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-sky-50">{uiControlLabel(controls, "nav_reels")}</NavLink>}
      {isUiControlEnabled(controls, "nav_offers") && <NavLink to="/offers" className="order-6 rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-sky-50">{uiControlLabel(controls, "nav_offers")}</NavLink>}
      {isUiControlEnabled(controls, "nav_print_publish") && <PrintPublishMenu label={uiControlLabel(controls, "nav_print_publish")} />}
      {isUiControlEnabled(controls, "nav_partners") && <button type="button" onClick={scrollToFooterPartnerHub} data-testid="nav-link-partners" className="order-8 rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-sky-50">{uiControlLabel(controls, "nav_partners")}</button>}
      {isUiControlEnabled(controls, "nav_exams") && <div className="order-2 relative" onMouseEnter={() => setExamsOpen(true)} onMouseLeave={() => {
        if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => {
          if (!pinnedCategory && !pinnedExam) setExamsOpen(false);
        }, 250);
      }}>
        <div className="flex items-center">
          <Link to="/test-series" className="rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-sky-50">{uiControlLabel(controls, "nav_exams")}</Link>
          <button type="button" onClick={() => setExamsOpen((open) => !open)} className="rounded-full p-2 text-slate-700 hover:bg-sky-50" data-testid="nav-exams-dropdown" aria-label="Open exam mega dropdown"><ChevronDown className={`size-3.5 transition-transform ${examsOpen ? "rotate-180" : ""}`} /></button>
        </div>
        {examsOpen && (
          <div className="fixed left-1/2 top-16 z-[70] w-[940px] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_28px_80px_-24px_rgba(15,23,42,.45)]" data-testid="exams-mega-dropdown">
            <div className="grid grid-cols-[280px_1fr]">
              <div className="border-r border-slate-100 p-3">
                <p className="px-3 py-2 text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Exam Categories</p>
                {categories.map((category) => (
                  <button key={category.id} onMouseEnter={() => hoverCategory(category.id)} onClick={() => pinCategory(category.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-bold ${active === category.id ? "ring-2 ring-indigo-500 bg-indigo-50/80 text-indigo-900" : "text-slate-700 hover:bg-slate-50"}`}>
                    {category.icon_url || category.image_url ? <img src={category.icon_url || category.image_url} alt="" className="size-8 rounded-full object-cover"/> : <span className="size-8 rounded-full bg-sky-100"/>}
                    <span className="flex-1">{category.name}</span><ChevronRight className="size-4"/>
                  </button>
                ))}
              </div>
              <div className="p-5">
                <div className="mb-4 flex items-center gap-3"><span className="h-1 w-8 rounded-full" style={{ background: activeCategoryData?.accent_color || "#0284C7" }}/><h3 className="font-heading text-xl font-bold">{activeCategoryData?.name || "Exams"}</h3></div>
                <div className="grid grid-cols-3 gap-3">
                  {folders.map((folder) => (
                    <Link key={folder.id} to={`/test-series?exam=${examSlug(folder.name)}`} onMouseEnter={() => hoverExam(folder.id)} onClick={() => { pinExam(folder.id); setExamsOpen(false); }} className="group flex items-center gap-3 rounded-2xl border border-slate-200 p-3 text-left transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md">
                      <span className={`exam-logo-badge relative flex size-10 shrink-0 overflow-hidden rounded-full border border-slate-100 bg-sky-100 transition-all duration-300 ease-out group-hover:ring-2 group-hover:ring-indigo-500/40 group-hover:shadow-md ${activeExamId === folder.id ? "is-active ring-2 ring-indigo-500/40 shadow-md" : ""}`}>
                        {folder.logo_url ? <img src={folder.logo_url} alt="" className={`size-full object-cover transition-transform duration-300 ease-out group-hover:scale-110 ${activeExamId === folder.id ? "scale-110" : ""}`}/> : <span className="flex size-full items-center justify-center text-xs font-black text-sky-700">{folder.name.slice(0,2)}</span>}
                        <span aria-hidden="true" className="exam-logo-sheen"/>
                      </span>
                      <span className="min-w-0 flex-1 text-xs font-bold leading-tight text-slate-800">{folder.name}</span><ChevronRight className="size-4 shrink-0 text-slate-400"/>
                    </Link>
                  ))}
                </div>
                {subfolders.length > 0 && <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">{subfolders.map((subfolder) => <Link key={subfolder.id} to={`/test-series?exam=${examSlug(folders.find((folder) => folder.id === activeExamId)?.name || "")}`} onClick={() => setExamsOpen(false)} className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100">{subfolder.name}</Link>)}</div>}
                {!folders.length && <p className="rounded-xl bg-slate-50 p-6 text-sm text-slate-500">No sub-exams in this category yet.</p>}
              </div>
            </div>
          </div>
        )}
      </div>}
      {examHelp.length > 0 && <DropdownMenu>
        <DropdownMenuTrigger data-testid="nav-exam-help" className="order-4 flex items-center gap-1 rounded-full px-3 py-2 text-[13px] font-semibold text-slate-700 outline-none hover:bg-sky-50">
          Exam Help <ChevronDown className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 rounded-2xl border-white/60 bg-white/90 p-2 shadow-[0_24px_60px_-20px_rgba(15,23,42,.55)] backdrop-blur-xl">
          {examHelp.map(({ label, to, Icon }) => (
            <DropdownMenuItem key={to} render={<Link to={to} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-sky-50"><span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-violet-500 text-white shadow-md"><Icon className="size-4" /></span>{label}</Link>} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>}
    </nav>
  );
}

function MobileNav({ onNavigate }: { onNavigate: () => void }) {
  const { data: me } = useMe();
  const { data: site } = useSite();
  const { data: publicSettings } = usePublicSiteSettings();
  const controls = publicSettings?.ui_controls ?? site?.ui_controls;
  const [examsOpen, setExamsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("");
  const { data: catalog } = useQuery({
    queryKey: ["exams", "catalog", "mobile"],
    queryFn: () => apiGet<{ categories: ExamCatalogItem[]; folders: ExamFolderItem[] }>("/exams/catalog"),
    staleTime: 30_000,
  });
  const categories = catalog?.categories ?? [];
  const active = activeCategory || categories[0]?.id || "";
  const all = [
    { key: "nav_exams", label: uiControlLabel(controls, "nav_exams"), to: "/test-series", Icon: Layers, iconStyle: "bg-indigo-50 text-indigo-600" },
    { key: "nav_exam_alerts", label: uiControlLabel(controls, "nav_exam_alerts"), to: "/desk/exam-notifications", Icon: BellRing, iconStyle: "bg-rose-50 text-rose-600" },
    { key: "nav_current_affairs", label: uiControlLabel(controls, "nav_current_affairs"), to: "/current-affairs", Icon: Newspaper, iconStyle: "bg-amber-50 text-amber-600" },
    { key: "nav_reels", label: uiControlLabel(controls, "nav_reels"), to: "/reels", Icon: SquarePlay, iconStyle: "bg-fuchsia-50 text-fuchsia-600" },
    { key: "nav_offers", label: uiControlLabel(controls, "nav_offers"), to: "/offers", Icon: ShoppingBag, iconStyle: "bg-amber-50 text-amber-700" },
    { key: "nav_print_publish", label: uiControlLabel(controls, "nav_print_publish"), to: "/print-publish", Icon: Printer, iconStyle: "bg-emerald-50 text-emerald-700" },
    { key: "nav_mains_pyq", label: uiControlLabel(controls, "nav_mains_pyq"), to: "/pyq-practice", Icon: FileText, iconStyle: "bg-emerald-50 text-emerald-600" },
    { key: "nav_ai_examiner", label: uiControlLabel(controls, "nav_ai_examiner"), to: "/ai-examiner", Icon: Sparkles, iconStyle: "bg-violet-50 text-violet-600" },
    { key: "nav_ai_mentor", label: uiControlLabel(controls, "nav_ai_mentor"), to: "/ai-mentor", Icon: Bot, iconStyle: "bg-sky-50 text-sky-600" },
    { key: "nav_study_material", label: uiControlLabel(controls, "nav_study_material"), to: "/study-material", Icon: BookOpen, iconStyle: "bg-teal-50 text-teal-600" },
    { key: "nav_partners", label: uiControlLabel(controls, "nav_partners"), to: "/partner", Icon: LayoutDashboard, iconStyle: "bg-indigo-50 text-indigo-600" },
  ].filter((item) => isUiControlEnabled(controls, item.key));
  const isAdmin = canAccessAdmin(me);
  const tileClass = "flex min-h-[88px] flex-col items-start justify-between rounded-2xl border border-slate-200/80 bg-white p-3 text-left text-xs font-bold text-slate-700 shadow-[0_4px_14px_-10px_rgba(15,23,42,.45)] transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md";
  return (
    <nav className="mt-4 grid grid-cols-2 gap-2" data-testid="mobile-nav">
      {all.map((item) => {
        const Icon = item.Icon;
        return item.to === "/offers" ? <OffersMenu key={item.to} mobile onNavigate={onNavigate} label={item.label} /> : item.to === "/print-publish" ? <PrintPublishMenu key={item.to} label={item.label} mobile onNavigate={onNavigate}/> : item.to === "/test-series" ? (
          <button key={item.to} type="button" onClick={() => setExamsOpen((open) => !open)} aria-expanded={examsOpen} data-testid="mobile-nav-test-series" className={tileClass}>
            <span className={`flex size-9 items-center justify-center rounded-xl ${item.iconStyle}`}><Icon className="size-5" /></span>
            <span className="flex w-full items-center justify-between">{item.label} <ChevronDown className={`size-3.5 transition-transform ${examsOpen ? "rotate-180" : ""}`} /></span>
          </button>
        ) : item.to === "/partner" ? (
          <button key={item.to} type="button" onClick={() => { onNavigate(); scrollToFooterPartnerHub(); }} data-testid="mobile-nav-partner" className={tileClass}>
            <span className={`flex size-9 items-center justify-center rounded-xl ${item.iconStyle}`}><Icon className="size-5" /></span>
            <span className="flex items-center gap-1.5">{item.label}</span>
          </button>
        ) : (
          <NavLink key={item.to} to={item.to} onClick={onNavigate} data-testid={`mobile-nav-${slug(item.to)}`}
            className={({ isActive }) => `${tileClass} ${isActive ? "border-sky-300 bg-sky-50/70 text-sky-800" : ""}`}>
            <span className={`flex size-9 items-center justify-center rounded-xl ${item.iconStyle}`}><Icon className="size-5" /></span>
            <span className="flex items-center gap-1.5">{item.label}{item.to === "/desk/exam-notifications" && site?.new_badge_visible && <span style={{ background: site.new_badge_color }} className="rounded px-1 py-0.5 text-[8px] font-black text-white">{site.new_badge_text || "NEW"}</span>}</span>
          </NavLink>
        );
      })}
      {examsOpen && <div className="col-span-2 rounded-2xl border border-slate-200 bg-white p-2">
        <div className="border-t p-2">
          {categories.map((category) => (
            <div key={category.id}>
              <button onClick={() => setActiveCategory(category.id)} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold ${active === category.id ? "bg-sky-50 text-sky-700" : ""}`}>
                {category.icon_url || category.image_url ? <img src={category.icon_url || category.image_url} alt="" className="size-7 rounded-full object-cover"/> : <span className="size-7 rounded-full bg-sky-100"/>}<span className="flex-1">{category.name}</span><ChevronRight className="size-4"/>
              </button>
              {active === category.id && <div className="grid gap-2 p-2">{(catalog?.folders ?? []).filter((folder) => folder.category_id === category.id).map((folder) => (
                <Link key={folder.id} to={`/test-series?exam=${examSlug(folder.name)}`} onClick={onNavigate} className="flex items-center gap-2 rounded-xl border p-2 text-sm font-semibold">
                  {folder.logo_url ? <img src={folder.logo_url} alt="" className="size-8 rounded-full object-cover"/> : <span className="size-8 rounded-full bg-sky-100"/>}<span className="flex-1">{folder.name}</span><ChevronRight className="size-4"/>
                </Link>
              ))}</div>}
            </div>
          ))}
        </div>
      </div>}
      {isAdmin && <NavLink to="/admin" onClick={onNavigate} data-testid="mobile-nav-admin" aria-label="Open Admin Panel" className="col-span-2 flex items-center gap-3 rounded-2xl border border-indigo-300 bg-gradient-to-r from-indigo-700 to-violet-700 p-3 text-sm font-black text-white shadow-lg shadow-indigo-900/15"><ShieldCheck className="size-5" />Admin Panel<ArrowUpRight className="ml-auto size-4"/></NavLink>}
    </nav>
  );
}

function AlertBell() {
  const { data } = useAlertFeed();
  const qc = useQueryClient();
  const unread = data?.unread ?? 0;
  return (
    <Popover onOpenChange={(o) => { if (o && unread) void apiPost("/alerts/seen").then(() => qc.invalidateQueries({ queryKey: ["alerts", "feed"] })); }}>
      <PopoverTrigger data-testid="header-alert-bell" className="relative flex size-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:text-sky-700">
        <Bell className={`size-4 ${unread ? "animate-[wiggle_1.2s_ease-in-out_infinite]" : ""}`} />
        {unread > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white" data-testid="header-alert-count">{unread}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0" data-testid="alert-popover">
        <div className="flex items-center justify-between border-b px-4 py-3"><p className="font-heading text-base font-bold">Exam alerts</p><Link to="/alerts" className="text-xs font-semibold text-sky-700">Manage</Link></div>
        <ul className="max-h-80 divide-y overflow-y-auto">
          {(data?.items ?? []).slice(0, 8).map((a) => (
            <li key={a.post.id}><Link to={`/desk/${a.board_slug}/${a.post.id}`} className={`block px-4 py-2.5 text-sm hover:bg-slate-50 ${a.unread ? "bg-sky-50/60" : ""}`}>
              <span className="text-[10px] font-black uppercase tracking-wider text-rose-600">{a.post.org} · {a.post.category}</span>
              <span className="mt-0.5 block font-medium text-slate-800">{a.post.title}</span></Link></li>
          ))}
          {!data?.items.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Follow exams like UPSC or SSC to get alerts here. <Link to="/alerts" className="font-semibold text-sky-700">Choose exams</Link></li>}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function UserArea() {
  const { data: me } = useMe();
  const { data: siteSettings } = usePublicSiteSettings();
  const { data: coinData } = useQuery({ queryKey: ["coins", "wallet", "header"], queryFn: () => apiGet<{wallet:{balance:number}}> ("/wallet"), enabled: !!me, staleTime: 30_000 });
  const [pwOpen, setPwOpen] = useState(false);
  if (!me) {
    return (
      <div className="flex items-center gap-2">
        <Link to="/login" data-testid="header-login-button" className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-transform hover:-translate-y-0.5">Login</Link>
      </div>
    );
  }
  const hasAdminPanel = isControlPanelUser(me);
  return (
    <div className="flex shrink-0 items-center gap-1 sm:gap-2">
      {hasAdminPanel && <Link to="/admin" data-testid="header-admin-panel" aria-label="Open Admin Panel" className="hidden shrink-0 items-center gap-1 rounded-full border border-indigo-800 bg-gradient-to-r from-indigo-700 to-violet-700 px-2 py-2 text-[10px] font-black text-white shadow-md shadow-indigo-900/20 transition hover:-translate-y-0.5 hover:shadow-lg sm:inline-flex sm:gap-1.5 sm:px-3 sm:text-[11px]"><ShieldCheck className="size-4"/><span>Admin Panel</span></Link>}
      {isUiControlEnabled(siteSettings?.ui_controls, "header_coin_wallet") && <Link to="/wallet" data-testid="header-coin-pill" title="Open KapaCoins Wallet" className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-gradient-to-r from-amber-50 to-yellow-100 px-2 py-1 text-[11px] font-black text-amber-900 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:px-3 sm:py-2 sm:text-xs"><Coins className="size-4 shrink-0 text-amber-500 max-[430px]:hidden" /><span>{coinData?.wallet.balance?.toLocaleString("en-IN")??"0"}<span className="hidden sm:inline"> {uiControlLabel(siteSettings?.ui_controls, "header_coin_wallet")}</span></span></Link>}
      <div className="hidden sm:block"><AlertBell /></div>
      <DropdownMenu>
        <DropdownMenuTrigger data-testid="header-user-menu" aria-label="Open user profile menu" className="grid size-8 shrink-0 place-items-center rounded-full border border-slate-200 bg-white p-0 outline-none transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-sky-200">
          <span className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-emerald-500 font-heading text-sm font-bold text-white">{me.name.slice(0, 1).toUpperCase()}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={8} className="w-72 max-w-[calc(100vw-1rem)]">
          <div className="px-3 py-2"><p className="text-sm font-semibold text-slate-900">{hasAdminPanel ? "Super Admin" : me.name}</p><p className="truncate text-xs text-slate-500">{me.email}</p></div>
          {hasAdminPanel && <DropdownMenuItem className="my-1 rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-50 p-0 text-indigo-950 focus:bg-indigo-100 focus:text-indigo-950" render={<Link to="/admin" data-testid="menu-admin-control-panel" className="flex w-full items-center gap-3 px-3 py-3 font-black"><span className="grid size-9 place-items-center rounded-lg bg-indigo-700 text-white shadow-sm"><ShieldCheck className="size-5"/></span><span className="min-w-0 flex-1"><span className="block">Super Admin Control Panel</span><span className="mt-0.5 block text-[10px] font-semibold text-indigo-700">Manage the KapaGlobal platform</span></span><ArrowUpRight className="size-4"/></Link>} />}
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link to="/dashboard" data-testid="menu-workspace"><LayoutDashboard className="size-4" /> My Workspace (Dashboard &amp; Analytics)</Link>} />
          <DropdownMenuItem render={<Link to="/wallet" data-testid="menu-wallet"><Coins className="size-4" /> Wallet</Link>} />
          <DropdownMenuItem data-testid="menu-change-password" onClick={() => setPwOpen(true)}><KeyRound className="size-4" /> Change Password</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem data-testid="header-logout-button" variant="destructive" onClick={() => void endSession("/")}><LogOut className="size-4" /> Log out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </div>
  );
}

function AppearanceStudio({ selectedId, themes, label, onSelect }: { selectedId: string; themes: readonly AppearanceTheme[]; label: string; onSelect: (theme: AppearanceTheme) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={`Open ${label}`} title={label} className="grid size-7 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-sky-300 hover:text-sky-700 sm:size-8">
        <Palette className="size-4" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-4">
        <h2 className="text-sm font-bold text-slate-900">Appearance Studio</h2>
        <p className="mt-1 text-xs text-slate-500">Choose a coordinated site theme.</p>
        <div className="relative mx-auto mt-3 aspect-square w-64 max-w-full rounded-full border-2 border-dashed border-slate-200 bg-slate-50">
          <span className="absolute left-1/2 top-1/2 w-24 -translate-x-1/2 -translate-y-1/2 text-center text-[10px] font-black uppercase tracking-wider text-slate-500">Appearance<br />themes</span>
          {themes.map((theme, index) => {
            const angle = (index / themes.length) * Math.PI * 2 - Math.PI / 2;
            const selected = selectedId === theme.id;
            return (
              <button key={theme.id} type="button" title={theme.name} aria-label={`Apply ${theme.name} theme`} onClick={() => { onSelect(theme); setOpen(false); }}
                className={`absolute grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-4 bg-white px-1 text-[9px] font-black leading-tight shadow-md transition hover:scale-110 ${selected ? "ring-4 ring-slate-300" : ""}`}
                style={{ left: `${50 + Math.cos(angle) * 38}%`, top: `${50 + Math.sin(angle) * 38}%`, borderColor: theme.primary, color: theme.primary }}>
                {theme.name}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { data: site } = useSite();
  const { data: publicSettings } = usePublicSiteSettings();
  const themes = useMemo(() => getEnabledAppearanceThemes(publicSettings?.theme_presets?.presets), [publicSettings?.theme_presets?.presets]);
  const defaultThemeId = publicSettings?.theme_presets?.default_id ?? APPEARANCE_THEMES[0].id;
  const [appearanceId, setAppearanceId] = useState(() => window.localStorage.getItem("kapaglobal-appearance-theme") || APPEARANCE_THEMES[0].id);
  const appearance = getAppearanceTheme(appearanceId, themes) || getAppearanceTheme(defaultThemeId, themes) || APPEARANCE_THEMES[0];
  useEffect(() => {
    const savedId = window.localStorage.getItem("kapaglobal-appearance-theme");
    const selected = getAppearanceTheme(savedId, themes) ?? getAppearanceTheme(defaultThemeId, themes) ?? APPEARANCE_THEMES[0];
    if (selected.id !== appearanceId) setAppearanceId(selected.id);
    applyAppearanceTheme(selected);
  }, [appearanceId, defaultThemeId, themes]);
  const selectAppearance = (theme: AppearanceTheme) => {
    if (!getAppearanceTheme(theme.id, themes)) return;
    setAppearanceId(theme.id);
    window.localStorage.setItem("kapaglobal-appearance-theme", theme.id);
    applyAppearanceTheme(theme);
  };
  const currentAffairs=useQuery({queryKey:["ticker","current-affairs"],queryFn:()=>apiGet<{title:string}[]>("/current-affairs"),enabled:pathname.startsWith("/current-affairs"),staleTime:60_000});
  const officialAlerts=useQuery({queryKey:["ticker","official-alerts"],queryFn:()=>apiGet<{title:string;conducting_body:string}[]>("/official-alerts"),enabled:pathname.startsWith("/desk/exam-notifications")||pathname.startsWith("/alerts"),staleTime:60_000});
  const tickerText=pathname.startsWith("/current-affairs")?(currentAffairs.data?.map((x)=>x.title).slice(0,8).join("  •  ")||site?.header_ticker||"Live Current Affairs"):pathname.startsWith("/desk/exam-notifications")||pathname.startsWith("/alerts")?(officialAlerts.data?.map((x)=>`${x.conducting_body}: ${x.title}`).slice(0,8).join("  •  ")||site?.header_ticker||"Official Exam Notifications"):site?.header_ticker||"";
  return (
    <div className="sticky top-0 z-50" data-testid="site-header">
      {tickerText && (
        <div className="overflow-hidden bg-gradient-to-r from-slate-950 via-sky-950 to-slate-950 py-1.5 text-xs font-medium text-white" data-testid="header-ticker">
          <div className="flex w-max animate-[ticker_40s_linear_infinite] gap-16 whitespace-nowrap">
            {[0, 1, 2].map((k) => <span key={k}>{tickerText}</span>)}
          </div>
        </div>
      )}
      <header className="relative flex w-full max-w-full min-h-16 items-center justify-between gap-1 overflow-visible px-2 py-2 backdrop-blur-xl sm:gap-2 sm:px-4" style={{ background: `${appearance.navbar}D9` }}>
        <div className="min-w-0 max-w-[38vw] shrink sm:max-w-[360px]"><Logo compact /></div>
        <DesktopNav />
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {isUiControlEnabled(publicSettings?.ui_controls ?? site?.ui_controls, "header_theme_wheel") && <AppearanceStudio selectedId={appearanceId} themes={themes} label={uiControlLabel(publicSettings?.ui_controls ?? site?.ui_controls, "header_theme_wheel")} onSelect={selectAppearance} />}
          <UserArea />
          <div className="hidden 2xl:block"><InstallAppButton compact /></div>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger data-testid="header-mobile-menu" aria-label="Open mobile menu" className="grid size-8 shrink-0 place-items-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-100 lg:hidden"><Menu className="size-4" /></SheetTrigger>
            <SheetContent side="right" className="w-80 overflow-y-auto p-5">
              <SheetTitle><Logo /></SheetTitle>
              <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2"><span className="text-sm font-bold text-slate-700">Notifications</span><AlertBell /></div>
              <MobileNav onNavigate={() => setOpen(false)} />
              <div className="mt-4"><InstallAppButton /></div>
            </SheetContent>
          </Sheet>
        </div>
        <span className="absolute inset-x-0 bottom-0 h-[2px] animate-[shimmer_6s_linear_infinite] bg-[linear-gradient(90deg,transparent,var(--color-sky-500),var(--color-emerald-500),#f59e0b,transparent)] bg-[length:200%_100%]" />
      </header>
    </div>
  );
}

export function SiteFooter() {
  const { data: me } = useMe();
  const location = useLocation();
  const { data: site } = useSite();
  const { data: publicSettings } = usePublicSiteSettings();
  const controls = publicSettings?.ui_controls ?? site?.ui_controls;
  const { data: tenant } = useQuery({ queryKey: ["tenant-resolve", window.location.host, new URLSearchParams(window.location.search).get("tenant")], queryFn: () => { const preview=new URLSearchParams(window.location.search).get("tenant");return apiGet<{status:string;brand_name?:string;logo_url?:string;footer_text?:string}>(`/tenant/resolve${preview?`?tenant=${encodeURIComponent(preview)}`:""}`) }, staleTime: 60_000 });
  const footer = site?.footer_config;
  const footerRef = useRef<HTMLElement>(null);
  const highlightTimer = useRef<number | null>(null);
  const [highlightPartnerHub, setHighlightPartnerHub] = useState(false);
  const [spot, setSpot] = useState({ x: 50, y: 50 });
  useEffect(() => {
    const highlight = () => {
      setHighlightPartnerHub(true);
      if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
      highlightTimer.current = window.setTimeout(() => setHighlightPartnerHub(false), 2200);
    };
    window.addEventListener(FOOTER_PARTNER_HUB_HIGHLIGHT_EVENT, highlight);
    return () => {
      window.removeEventListener(FOOTER_PARTNER_HUB_HIGHLIGHT_EVENT, highlight);
      if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
    };
  }, []);
  const onMove = (event: React.MouseEvent<HTMLElement>) => {
    if (!footer?.spotlight_enabled || !footerRef.current) return;
    const rect = footerRef.current.getBoundingClientRect();
    setSpot({ x: ((event.clientX - rect.left) / rect.width) * 100, y: ((event.clientY - rect.top) / rect.height) * 100 });
  };
  const helpRole = resolveHelpRole(me, location.pathname.startsWith("/affiliate") ? "affiliate" : location.pathname.startsWith("/print-publish/partner") ? "print_partner" : undefined);
  const hubHighlightClass = highlightPartnerHub ? "ring-2 ring-amber-400 ring-offset-4 ring-offset-slate-950" : "";
  if (!footer) return <footer className="border-t border-slate-200 bg-slate-950 px-4 py-5 text-xs text-white/75" data-testid="site-footer"><FooterEcosystemBadgeBar highlightClass={hubHighlightClass} userId={me?.id} /><div className="mx-auto mt-4 flex max-w-[1320px] flex-wrap gap-x-5 gap-y-2"><FooterPartnerLinks controls={controls} highlighted={highlightPartnerHub} helpRole={helpRole} /></div></footer>;
  const safeLink = (url: string) => url?.startsWith("/") ? url : url || "#";
  const watermarkText = publicSettings?.footer_watermark?.trim() || footer.watermark_text;
  const tenantReady = tenant?.status === "ready";
  const brandTitle = (tenantReady && tenant.brand_name) || publicSettings?.brand_name?.trim() || footer.brand_title;
  const subtitle = (tenantReady && tenant.footer_text) || publicSettings?.tagline?.trim() || footer.subtitle;
  const logoUrl = (tenantReady && tenant.logo_url) || publicSettings?.logo_url?.trim() || footer.logo_url;
  const supportEmail = publicSettings?.support_email?.trim() || footer.support_email;
  return (
    <footer ref={footerRef} onMouseMove={onMove} className="relative isolate overflow-hidden border-t border-white/10 pt-14" style={{ background: footer.background_color, color: footer.text_color }} data-testid="site-footer">
      <div className="pointer-events-none absolute inset-0 opacity-80" style={{ background: footer.spotlight_enabled ? `radial-gradient(circle 280px at ${spot.x}% ${spot.y}%, ${footer.glow_color_1}55, ${footer.glow_color_2}22 32%, transparent 68%)` : "none" }} />
      {footer.spotlight_enabled && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[260px]"
          style={{
            backgroundImage: `linear-gradient(${footer.grid_color}2A 1px, transparent 1px), linear-gradient(90deg, ${footer.grid_color}2A 1px, transparent 1px)`,
            backgroundSize: "28px 28px",
            maskImage: `radial-gradient(circle 190px at ${spot.x}% ${spot.y}% , black 0, transparent 72%)`,
            WebkitMaskImage: `radial-gradient(circle 190px at ${spot.x}% ${spot.y}% , black 0, transparent 72%)`,
            opacity: 0.65,
          }}
        />
      )}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-8 overflow-hidden text-center font-heading text-[16vw] font-black leading-none tracking-tighter [transform-style:preserve-3d]" data-testid="footer-watermark">
        <span
          className="block opacity-10"
          style={{
            WebkitTextStroke: `1px ${footer.watermark_color}`,
            color: `${footer.watermark_color}26`,
            textShadow: `8px 10px 0 ${footer.depth_color}55, 16px 20px 28px ${footer.depth_color}99`,
          }}
        >
          {watermarkText}
        </span>
        {footer.spotlight_enabled && (
          <span
            className="footer-watermark-glow absolute inset-0 block"
            style={{
              color: "transparent",
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              backgroundImage: `radial-gradient(circle 210px at ${spot.x}% ${spot.y}%, ${footer.glow_color_1} 0%, ${footer.glow_color_2} 38%, transparent 72%)`,
              WebkitMaskImage: `radial-gradient(circle 190px at ${spot.x}% ${spot.y}%, black 0%, rgba(0,0,0,.95) 38%, transparent 72%)`,
              maskImage: `radial-gradient(circle 190px at ${spot.x}% ${spot.y}%, black 0%, rgba(0,0,0,.95) 38%, transparent 72%)`,
              WebkitTextStroke: `1px ${footer.watermark_glow_color || footer.glow_color_1}`,
              textShadow: `0 0 18px ${footer.watermark_glow_color || footer.glow_color_1}, 12px 16px 34px ${footer.glow_color_2}`,
              transform: "translateZ(18px)",
            }}
          >
            {watermarkText}
          </span>
        )}
      </div>
      <div className="relative z-10 mx-auto grid w-full max-w-[1320px] min-w-0 gap-10 px-4 pb-12 sm:px-6 md:grid-cols-[1.35fr_repeat(3,1fr)_1.15fr]">
        <div className="space-y-4">
          {logoUrl ? <img src={logoUrl} alt={brandTitle} className="h-14 rounded-xl object-contain" /> : <div className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-violet-500 font-heading text-xl font-bold text-white">{brandTitle.slice(0,1)}</div>}
          <h2 className="font-heading text-2xl font-bold">{brandTitle}</h2>
          <p className="text-sm opacity-75">{subtitle}</p>
          {footer.address && <p className="text-xs opacity-65">{footer.address}</p>}
          {footer.phone && <a href={`tel:${footer.phone}`} className="block text-sm opacity-90">{footer.phone}</a>}
          {supportEmail && <a href={`mailto:${supportEmail}`} className="block text-sm opacity-90">{supportEmail}</a>}
        </div>
        {footer.columns.slice(0,4).map((column) => (
          <div key={column.id} className="space-y-3">
            <h3 className="text-xs font-black uppercase tracking-[0.18em] text-sky-300">{column.title}</h3>
            <div className="space-y-2">{column.links.map((link)=>(link.url.startsWith("/") ? <Link key={link.id} to={link.url} className="block text-sm opacity-75 transition-all hover:translate-x-1 hover:opacity-100">{link.label}</Link> : <a key={link.id} href={link.url} target="_blank" rel="noreferrer" className="block text-sm opacity-75 transition-all hover:translate-x-1 hover:opacity-100">{link.label}</a>))}</div>
          </div>
        ))}
        <div className="space-y-4">
          <h3 className="text-xs font-black uppercase tracking-[0.18em] text-violet-300">Highlights</h3>
          <InstallAppButton />
          <div className="flex flex-wrap gap-2">{footer.highlights.map((item,i)=><span key={i} className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs backdrop-blur">{item}</span>)}</div>
          <div className="grid grid-cols-5 gap-2">{footer.socials.map((social,i)=><a key={i} href={social.url || "#"} target="_blank" rel="noreferrer" title={social.label} className="flex aspect-square items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white shadow-[0_12px_30px_-18px_rgba(56,189,248,.9)] transition-transform hover:-translate-y-1 hover:rotate-3"><SocialIcon social={social} /></a>)}</div>
        </div>
      </div>
      <div className="relative z-10 px-4 pb-8 sm:px-6">
        <FooterEcosystemBadgeBar highlightClass={hubHighlightClass} userId={me?.id} />
      </div>
      <div className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex w-full max-w-[1320px] min-w-0 flex-col gap-3 px-4 py-5 text-xs opacity-70 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {new Date().getFullYear()} {footer.brand_title}. {footer.copyright_text}</p>
          <div className="flex flex-wrap gap-4">
            <FooterPartnerLinks controls={controls} highlighted={highlightPartnerHub} helpRole={helpRole} />
            {(footer.columns.find((c)=>/policy|legal/i.test(c.title))?.links || []).map((link)=><Link key={link.id} to={safeLink(link.url)}>{link.label}</Link>)}
          </div>
        </div>
      </div>
    </footer>
  );
}

function DemoSessionBar() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const [switchOpen, setSwitchOpen] = useState(false);
  const switchRole = useMutation({
    mutationFn: (role: DemoRole) => apiPost<AuthResponse>("/auth/demo-login", { role }),
    onSuccess: (session, role) => {
      beginSession(session);
      setSwitchOpen(false);
      navigate(DEMO_ROLES.find((item) => item.id === role)?.target ?? "/demo");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not switch demo role"),
  });
  if (!me?.demo_role) return null;
  const currentLabel = DEMO_ROLES.find((item) => item.id === me.demo_role)?.label ?? me.demo_role;
  return <section className="relative z-40 border-y border-amber-300/30 bg-slate-950 px-3 py-2 text-white shadow-md" data-testid="demo-session-bar">
    <div className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-2">
      <span className="text-xs font-black text-amber-200">Demo Session: {currentLabel}</span>
      <button type="button" onClick={() => setSwitchOpen((open) => !open)} aria-expanded={switchOpen} className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold hover:bg-white/20">Switch Role ▾</button>
      <Link to="/login" className="ml-auto rounded-full bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white">Create Free Account →</Link>
      <button type="button" onClick={() => void endSession("/demo")} className="rounded-full border border-white/20 px-3 py-1.5 text-[11px] font-bold hover:bg-white/10">Exit Demo</button>
    </div>
    {switchOpen && <div className="mx-auto mt-2 flex max-w-[1320px] flex-wrap gap-2 border-t border-white/10 pt-2">{DEMO_ROLES.map((role) => <button key={role.id} type="button" disabled={switchRole.isPending || role.id === me.demo_role} onClick={() => switchRole.mutate(role.id)} className={`rounded-full px-3 py-1.5 text-[10px] font-bold disabled:opacity-50 ${role.id === me.demo_role ? "bg-amber-300 text-slate-950" : "bg-white/10 text-white hover:bg-white/20"}`}>{role.label}</button>)}</div>}
  </section>;
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return (
    <div className={`min-h-svh w-full min-w-0 overflow-x-hidden text-slate-900 ${pathname.startsWith("/teacher/") ? "bg-transparent" : ""}`} style={pathname.startsWith("/teacher/") ? undefined : { backgroundColor: "var(--appearance-background, #F8FAFC)", color: "var(--appearance-text, #0F172A)" }}>
      <SiteHeader />
      <DemoSessionBar />
      <main className="mx-auto w-full max-w-[1320px] min-w-0 overflow-x-hidden px-4 py-8 sm:px-6">{children}</main>
      <SiteFooter />
    </div>
  );
}

export function PageLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3" data-testid="page-loader">
      <div className="size-8 animate-spin rounded-full border-[3px] border-sky-200 border-t-sky-600" />
      <p className="text-sm text-slate-500">{label}</p>
    </div>
  );
}

export function OfflineNotice({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm" data-testid="offline-notice">
      <p className="font-heading text-xl text-slate-900">{title}</p>
      <p className="mt-2 text-sm text-slate-500">{hint}</p>
    </div>
  );
}
