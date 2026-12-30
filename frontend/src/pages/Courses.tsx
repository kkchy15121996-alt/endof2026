import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { toast } from "sonner";
import { Check, Coins, Sparkles } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { BillingConfig, Block, Course } from "@/lib/types";
import { MediaView, youtubeEmbed } from "@/components/Media";
import { buyCourse, errDetail } from "@/lib/checkout";
import { useMe } from "@/hooks/useMe";
import { useAccess } from "@/hooks/useAccess";
import { useSite } from "@/hooks/useSite";

export function CourseGrid() {
  const { data } = useQuery({ queryKey: ["courses"], queryFn: () => apiGet<Course[]>("/courses") });
  const { data: billing } = useQuery({ queryKey: ["billing", "config"], queryFn: () => apiGet<BillingConfig>("/billing/config"), staleTime: 60_000 });
  const { data: me } = useMe();
  const { data: access } = useAccess();
  const { data: site } = useSite();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [coinEnabled,setCoinEnabled]=useState<Record<string,boolean>>({});
  const [coinChoice,setCoinChoice]=useState<Record<string,number>>({});
  const wallet=useQuery({queryKey:["coins","wallet","courses"],queryFn:()=>apiGet<{wallet:{balance:number};rules:{coin_to_inr_rate:number;max_coin_discount_pct:number}}>("/wallet"),enabled:!!me,staleTime:30_000});
  const owned = new Set(access?.course_ids ?? []);

  async function onBuy(c: Course, coinsToApply=0) {
    if (!me) { toast("Sign in first to enrol"); navigate("/login"); return; }
    if (c.ships_kit && c.kind !== "subscription") { navigate(`/checkout?course=${c.id}`); return; }
    if (!billing?.enabled) { toast("Online payments are not set up yet — contact us to enrol."); return; }
    setBusy(c.id);
    try {
      if (await buyCourse(c, qc, site?.brand_name ?? "KalamRobot", site?.primary_color ?? "#0284C7", coinsToApply)) navigate("/my-courses");
    } catch (err) {
      toast.error(errDetail(err, "Could not start checkout"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3" data-testid="course-grid">
      {data?.map((c, i) => (
        <motion.div key={c.id} initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.08 }}
          className={`relative flex flex-col overflow-hidden rounded-3xl border bg-white text-slate-900 shadow-sm transition-shadow hover:shadow-xl ${c.badge ? "border-sky-400 ring-2 ring-sky-200" : "border-slate-200"}`} data-testid={`course-card-${c.id}`}>
          {c.badge && <span className="absolute right-4 top-4 z-10 rounded-full bg-orange-500 px-3 py-1 text-xs font-bold text-white">{c.badge}</span>}
          {c.thumbnail_url ? <img src={c.thumbnail_url} alt={c.title} className="h-40 w-full object-cover" /> : <div className="flex h-24 items-end bg-gradient-to-br from-sky-500 to-emerald-500 p-4"><Sparkles className="size-8 text-white" /></div>}
          <div className="flex flex-1 flex-col p-6">
            <p className="text-xs font-bold uppercase tracking-widest text-sky-700">{c.exam} · {c.kind === "subscription" ? "Subscription" : "Course"}</p>
            <h3 className="mt-2 font-heading text-2xl">{c.title}</h3>
            <p className="mt-1 text-sm text-slate-500">{c.subtitle}</p>
            <p className="mt-4"><span className="font-mono text-3xl font-bold">₹{c.price.toLocaleString("en-IN")}</span><span className="text-sm text-slate-500">{c.period}</span>
              {c.mrp > c.price && <span className="ml-2 text-sm text-slate-400 line-through">₹{c.mrp.toLocaleString("en-IN")}</span>}</p>
            <ul className="mt-4 flex-1 space-y-2 text-sm">{c.features.map((f) => <li key={f} className="flex gap-2"><Check className="size-4 shrink-0 text-emerald-600" />{f}</li>)}</ul>
            {c.video_url && youtubeEmbed(c.video_url) && <div className="mt-4"><MediaView item={{ kind: "video", url: c.video_url, caption: "Demo lecture" }} /></div>}
            {!owned.has(c.id) && c.kind !== "subscription" && (wallet.data?.wallet.balance ?? 0) > 0 && <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3"><label className="flex items-center gap-2 text-xs font-black text-amber-950"><input type="checkbox" checked={Boolean(coinEnabled[c.id])} onChange={e=>setCoinEnabled({...coinEnabled,[c.id]:e.target.checked})}/><Coins className="size-4"/>Apply KapaCoins at checkout</label>{coinEnabled[c.id]&&<div className="mt-2"><input aria-label={`KapaCoins for ${c.title}`} type="range" min="0" max={Math.min(wallet.data?.wallet.balance??0,Math.floor(c.price*(wallet.data?.rules.max_coin_discount_pct??50)/100/(wallet.data?.rules.coin_to_inr_rate||1)))} value={Math.min(coinChoice[c.id]??0,Math.min(wallet.data?.wallet.balance??0,Math.floor(c.price*(wallet.data?.rules.max_coin_discount_pct??50)/100/(wallet.data?.rules.coin_to_inr_rate||1))))} onChange={e=>setCoinChoice({...coinChoice,[c.id]:Number(e.target.value)})} className="w-full accent-amber-600"/><p className="flex justify-between text-[10px] text-amber-900"><span>{coinChoice[c.id]??0} coins · ₹{((coinChoice[c.id]??0)*(wallet.data?.rules.coin_to_inr_rate??1)).toFixed(2)} savings</span><span>Balance {wallet.data?.wallet.balance??0}</span></p></div>}</div>}
            {owned.has(c.id) ? (
              <Link to="/my-courses" data-testid={`course-open-${c.id}`} className="mt-6 rounded-full bg-emerald-600 py-3 text-center font-semibold text-white transition-transform hover:-translate-y-0.5">Open course</Link>
            ) : (
              <button data-testid={`course-buy-${c.id}`} disabled={busy === c.id} onClick={() => void onBuy(c,coinEnabled[c.id]?(coinChoice[c.id]??0):0)}
                className="mt-6 rounded-full bg-sky-600 py-3 font-semibold text-white transition-[transform,background-color] hover:-translate-y-0.5 hover:bg-sky-700 disabled:opacity-60">
                {busy === c.id ? "Opening checkout…" : c.kind === "subscription" ? "Subscribe" : "Buy course"}
              </button>
            )}
            <p className="mt-2 text-center text-[11px] text-slate-400" data-testid={`course-pay-note-${c.id}`}>
              {c.ships_kit && c.kind !== "subscription" ? `Includes ${c.kit_title || "a printed kit"} · delivered · UPI QR / Razorpay` : billing?.enabled ? `Secure payment by Razorpay${billing.demo ? " · DEMO mode, no real money" : billing.mode === "test" ? " · test mode" : ""}` : "Online payments coming soon"}
            </p>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

export function Courses() {
  return (
    <div className="space-y-8" data-testid="courses-page">
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Courses & Plans</p>
        <h1 className="mt-2 font-heading text-5xl tracking-tight">Invest in your selection.</h1>
      </div>
      <CourseGrid />
    </div>
  );
}

// Renders one admin-built landing block with its own colours.
export function BlockView({ b }: { b: Block }) {
  if (!b.visible) return null;
  const yt = b.media_url ? youtubeEmbed(b.media_url) : null;
  return (
    <section style={{ background: b.bg_color, color: b.text_color }} className="py-20" data-testid={`block-${b.type}`}>
      <motion.div initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.6 }} className="mx-auto max-w-7xl px-4 sm:px-8">
        {(b.title || b.subtitle) && (
          <div className={b.type === "cta" ? "text-center" : ""}>
            {b.subtitle && <p className="text-xs font-semibold uppercase tracking-[0.18em] opacity-70">{b.subtitle}</p>}
            {b.title && <h2 className="mt-2 font-heading text-4xl tracking-tight sm:text-5xl">{b.title}</h2>}
          </div>
        )}
        {b.body && <p className={`mt-4 max-w-3xl whitespace-pre-line text-lg opacity-85 ${b.type === "cta" ? "mx-auto text-center" : ""}`}>{b.body}</p>}
        {b.type === "image" && b.media_url && <img src={b.media_url} alt={b.title} className="mt-8 w-full rounded-3xl object-cover shadow-xl" />}
        {b.type === "video" && b.media_url && (yt ? <iframe src={yt} title={b.title} className="mt-8 aspect-video w-full rounded-3xl" allowFullScreen /> : <video src={b.media_url} controls className="mt-8 w-full rounded-3xl" />)}
        {b.type === "audio" && b.media_url && <audio src={b.media_url} controls className="mt-8 w-full" />}
        {b.type === "features" && (
          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {b.items.map((it, i) => (
              <Link key={i} to={it.link || "#"} className="group rounded-3xl border border-black/5 bg-white/80 p-7 text-slate-900 shadow-sm backdrop-blur transition-all hover:-translate-y-1 hover:shadow-xl">
                {it.image_url && <img src={it.image_url} alt={it.title} className="mb-4 h-36 w-full rounded-2xl object-cover" />}
                <h3 className="font-heading text-2xl group-hover:text-sky-700">{it.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{it.body}</p>
              </Link>
            ))}
          </div>
        )}
        {b.type === "courses" && <div className="mt-10"><CourseGrid /></div>}
        {b.button_label && (
          <div className={b.type === "cta" ? "text-center" : ""}>
            <Link to={b.button_link || "/"} className="mt-8 inline-block rounded-full bg-emerald-500 px-8 py-3 font-semibold text-white transition-transform hover:-translate-y-0.5">{b.button_label}</Link>
          </div>
        )}
      </motion.div>
    </section>
  );
}
