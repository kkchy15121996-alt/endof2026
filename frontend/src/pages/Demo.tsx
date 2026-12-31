import { useMutation } from "@tanstack/react-query";
import { ArrowRight, BadgeCheck, BookOpen, BriefcaseBusiness, ChartNoAxesCombined, CirclePlay, GraduationCap, Printer, ShoppingBag, Users } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import { beginSession } from "@/lib/session";
import { DEMO_ROLES, type DemoRole } from "@/lib/demoRoles";
import type { AuthResponse } from "@/lib/types";

const DEMOS: {
  id: DemoRole;
  layer: string;
  title: string;
  loginLabel: string;
  icon: typeof GraduationCap;
  summary: string;
  stats: string[];
}[] = [
  { id: "student", layer: "Learners & Creators", title: "Student Sandbox", loginLabel: "Student Demo Login", icon: GraduationCap, summary: "Shivam Sharma · AIR #412 · 1,480 KapaCoins", stats: ["42 CBT mocks", "54% → 86%", "20-week streak heatmap"] },
  { id: "youtuber", layer: "Learners & Creators", title: "YouTuber & Educator Channel", loginLabel: "YouTuber Channel Demo Login", icon: CirclePlay, summary: "Exam Crackers Official · 124K followers", stats: ["Synced Shorts + quizzes", "Folding course batches", "₹64,200 demo sales"] },
  { id: "teacher", layer: "Commerce, Sellers & Print", title: "Teacher / Coaching Institute", loginLabel: "Teacher / Coaching Demo Login", icon: Users, summary: "Dr. R.K. Sharma Academy · 1,840 students", stats: ["₹3,48,500 batch sales", "₹2,78,800 payout", "Bank / UPI ledger"] },
  { id: "seller", layer: "Commerce, Sellers & Print", title: "Flipkart / Amazon Seller & Brand", loginLabel: "Flipkart / Amazon Seller Demo Login", icon: ShoppingBag, summary: "BooksDum & Multi-Marketplace Hub", stats: ["24 synced deals", "1,840 tracked clicks", "₹2,18,400 organic GMV"] },
  { id: "print_partner", layer: "Commerce, Sellers & Print", title: "Print & Publish Partner (POD)", loginLabel: "Print & Publish Partner Demo Login", icon: Printer, summary: "Apex Coaching & Publication Press", stats: ["4,250 copies printed", "₹1,92,000 POD volume", "Live print calculator"] },
  { id: "affiliate", layer: "Social Growth & Affiliate", title: "Instagram & Social Creator Affiliate", loginLabel: "Instagram Creator Affiliate Demo Login", icon: ChartNoAxesCombined, summary: "@priya.study.vlogs · KG-PRIYA88", stats: ["14,620 bio views", "86 referral orders", "₹24,850 commission"] },
];

export function DemoHub() {
  const navigate = useNavigate();
  const login = useMutation({
    mutationFn: (role: DemoRole) => apiPost<AuthResponse>("/auth/demo-login", { role }),
    onSuccess: (session, role) => {
      beginSession(session);
      navigate(DEMO_ROLES.find((item) => item.id === role)?.target ?? "/");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not start demo session"),
  });
  const layers = [...new Set(DEMOS.map((demo) => demo.layer))];

  return <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
    <header className="rounded-[2rem] bg-gradient-to-br from-slate-950 via-indigo-950 to-violet-900 p-7 text-white md:p-10">
      <p className="text-xs font-black uppercase tracking-[.18em] text-amber-200">Live Demo</p>
      <h1 className="mt-3 font-heading text-3xl font-black md:text-5xl">Choose a workspace. Explore the whole journey.</h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/70">Sign into a real, isolated demo account in one click. No signup required; demo activity is clearly marked and does not grant administrator access.</p>
    </header>
    <aside className="flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950"><BadgeCheck className="mt-0.5 size-5 shrink-0 text-sky-700"/><p>Each card opens an authenticated workspace with a demo session banner. Use <strong>Switch Demo Role</strong> in the workspace to move between all six roles, or exit the demo at any time.</p></aside>
    {layers.map((layer) => <section key={layer}>
      <h2 className="mb-3 flex items-center gap-2 font-heading text-xl font-black"><BriefcaseBusiness className="size-5 text-indigo-600"/>{layer}</h2>
      <div className="grid gap-4 md:grid-cols-2">{DEMOS.filter((demo) => demo.layer === layer).map((demo) => {
        const Icon = demo.icon;
        return <article key={demo.id} className="rounded-3xl border bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><Icon className="size-5"/></span><div><h3 className="font-heading text-lg font-black">{demo.title}</h3><p className="mt-1 text-xs text-slate-500">{demo.summary}</p></div></div>
          <div className="mt-4 flex flex-wrap gap-2">{demo.stats.map((item) => <span key={item} className="rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-bold text-slate-700">{item}</span>)}</div>
          <button type="button" disabled={login.isPending} onClick={() => login.mutate(demo.id)} className="mt-4 inline-flex items-center gap-2 rounded-full bg-indigo-700 px-4 py-2.5 text-xs font-black text-white disabled:cursor-wait disabled:opacity-60">
            {login.isPending && login.variables === demo.id ? "Starting secure demo…" : demo.loginLabel}<ArrowRight className="size-4"/>
          </button>
          {demo.id==="youtuber"&&<Link to="/teacher/exam-crackers-official?demo=youtuber" className="ml-2 mt-4 inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-black text-indigo-800">Preview public channel</Link>}
        </article>;
      })}</div>
    </section>)}
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-white p-4 text-sm text-slate-600"><BookOpen className="size-5 text-indigo-600"/>Need a permanent profile? <a href="/login" className="font-black text-indigo-700">Create a free account</a></div>
  </main>;
}
