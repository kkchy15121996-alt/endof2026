import { ArrowRight, BadgeCheck, BookOpen, BriefcaseBusiness, ChartNoAxesCombined, CirclePlay, GraduationCap, Printer, ShoppingBag, Users } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import AppShell from "@/components/AppShell";

const DEMOS = [
  { id: "student", layer: "Learners & Creators", title: "Student Sandbox", to: "/dashboard?demo=student", icon: GraduationCap, summary: "Shivam Sharma · AIR #412 · 1,480 KapaCoins", stats: ["42 CBT mocks", "54% → 86%", "20-week streak heatmap"] },
  { id: "youtuber", layer: "Learners & Creators", title: "YouTuber & Educator Channel", to: "/partner?demo=youtuber", icon: CirclePlay, summary: "Exam Crackers Official · 124K followers", stats: ["Synced Shorts + quizzes", "Folding course batches", "₹64,200 demo sales"] },
  { id: "teacher", layer: "Commerce, Sellers & Print", title: "Teacher / Coaching Institute", to: "/partner?demo=teacher", icon: Users, summary: "Dr. R.K. Sharma Academy · 1,840 students", stats: ["₹3,48,500 batch sales", "₹2,78,800 payout", "Bank / UPI ledger"] },
  { id: "seller", layer: "Commerce, Sellers & Print", title: "Marketplace Seller & Brand", to: "/partner?demo=seller", icon: ShoppingBag, summary: "BooksDum & Multi-Marketplace Hub", stats: ["24 synced deals", "1,840 tracked clicks", "₹2,18,400 organic GMV"] },
  { id: "print", layer: "Commerce, Sellers & Print", title: "Print & Publish Partner", to: "/print-publish?demo=print", icon: Printer, summary: "Apex Coaching & Publication Press", stats: ["4,250 copies printed", "₹1,92,000 POD volume", "Live print calculator"] },
  { id: "affiliate", layer: "Social Growth & Affiliate", title: "Social Creator Affiliate", to: "/affiliate?demo=affiliate", icon: ChartNoAxesCombined, summary: "@priya.study.vlogs · KG-PRIYA88", stats: ["14,620 bio views", "86 referral orders", "₹24,850 commission"] },
] as const;

export type DemoRole = (typeof DEMOS)[number]["id"];

function DemoSwitcher({ current }: { current: DemoRole }) {
  return <nav aria-label="Switch demo role" className="fixed inset-x-0 bottom-0 z-[90] border-t border-white/15 bg-slate-950/95 p-2 text-white shadow-2xl backdrop-blur-xl">
    <div className="mx-auto flex max-w-6xl items-center gap-2 overflow-x-auto">
      <span className="hidden shrink-0 text-[10px] font-black uppercase tracking-wider text-amber-200 sm:block">Switch Demo Role</span>
      {DEMOS.map((demo) => <Link key={demo.id} to={demo.to} aria-current={current === demo.id ? "page" : undefined} className={`shrink-0 rounded-full px-3 py-2 text-[10px] font-bold ${current === demo.id ? "bg-amber-300 text-slate-950" : "bg-white/10 text-white hover:bg-white/20"}`}>{demo.title}</Link>)}
      <Link to="/login" className="ml-auto shrink-0 rounded-full bg-indigo-500 px-3 py-2 text-[10px] font-black text-white">Create Free Account →</Link>
    </div>
  </nav>;
}

export function DemoWorkspace({ role }: { role: DemoRole }) {
  const demo = DEMOS.find((item) => item.id === role) ?? DEMOS[0];
  const Icon = demo.icon;
  return <div className="min-h-[80vh] bg-slate-50 pb-24">
    <section className="overflow-hidden rounded-[2rem] bg-gradient-to-br from-slate-950 via-indigo-950 to-sky-900 p-7 text-white shadow-xl md:p-10">
      <p className="text-xs font-black uppercase tracking-[.18em] text-amber-200">Interactive Sandbox · {demo.layer}</p>
      <div className="mt-5 flex items-start gap-4"><span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/10"><Icon className="size-7"/></span><div><h1 className="font-heading text-3xl font-black md:text-4xl">{demo.title}</h1><p className="mt-2 text-sm text-white/70">{demo.summary}</p></div></div>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">{demo.stats.map((item) => <div key={item} className="rounded-2xl border border-white/10 bg-white/10 p-4 text-sm font-bold">{item}</div>)}</div>
    </section>
    <section className="mt-5 grid gap-4 md:grid-cols-2">
      <article className="rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-heading text-lg font-black"><BadgeCheck className="size-5 text-emerald-600"/>Try the sandbox</h2><p className="mt-2 text-sm leading-relaxed text-slate-600">This preview uses sample figures and does not change a real account, submit an order, or issue coins. Switch roles below to explore other workflows.</p><Link to="/login" className="mt-4 inline-flex items-center gap-2 rounded-full bg-indigo-700 px-4 py-2.5 text-xs font-black text-white">Create your free account<ArrowRight className="size-4"/></Link></article>
      <article className="rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-heading text-lg font-black"><BookOpen className="size-5 text-indigo-600"/>What you can explore</h2><p className="mt-2 text-sm leading-relaxed text-slate-600">A role-specific overview of the workspace, reporting and commerce flows. These are clearly marked demo values; live operations remain behind your authenticated account.</p></article>
    </section>
    <DemoSwitcher current={demo.id}/>
  </div>;
}

export function DemoHub() {
  const layers = [...new Set(DEMOS.map((demo) => demo.layer))];
  return <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
    <header className="rounded-[2rem] bg-gradient-to-br from-slate-950 via-indigo-950 to-violet-900 p-7 text-white md:p-10"><p className="text-xs font-black uppercase tracking-[.18em] text-amber-200">Live Demo</p><h1 className="mt-3 font-heading text-3xl font-black md:text-5xl">Choose a workspace. Explore the whole journey.</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/70">Six separated sandbox roles, no signup required. All sample figures are clearly marked as demo data.</p></header>
    {layers.map((layer) => <section key={layer}><h2 className="mb-3 flex items-center gap-2 font-heading text-xl font-black"><BriefcaseBusiness className="size-5 text-indigo-600"/>{layer}</h2><div className="grid gap-4 md:grid-cols-2">{DEMOS.filter((demo) => demo.layer === layer).map((demo) => { const Icon = demo.icon; return <article key={demo.id} className="rounded-3xl border bg-white p-5 shadow-sm"><div className="flex items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><Icon className="size-5"/></span><div><h3 className="font-heading text-lg font-black">{demo.title}</h3><p className="mt-1 text-xs text-slate-500">{demo.summary}</p></div></div><div className="mt-4 flex flex-wrap gap-2">{demo.stats.map((item) => <span key={item} className="rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-bold text-slate-700">{item}</span>)}</div><Link to={demo.to} className="mt-4 inline-flex items-center gap-2 rounded-full bg-indigo-700 px-4 py-2.5 text-xs font-black text-white">Enter Live Sandbox<ArrowRight className="size-4"/></Link></article>; })}</div></section>)}
  </main>;
}

export function DemoRoutePreview({ children }: { children: React.ReactNode }) {
  const [params] = useSearchParams();
  const role = params.get("demo") as DemoRole | null;
  if (!role || !DEMOS.some((demo) => demo.id === role)) return <>{children}</>;
  return <AppShell><DemoWorkspace role={role}/></AppShell>;
}
