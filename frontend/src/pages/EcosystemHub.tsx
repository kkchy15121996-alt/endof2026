import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeftRight, ArrowRight, ArrowUpRight, BadgeCheck, BookOpen, Check, Coins, ExternalLink, MapPin, PackageCheck, Play, ShieldCheck, Sparkles, Store, Truck, Users, Zap } from "lucide-react";
import { toast } from "sonner";
import { useMe } from "@/hooks/useMe";
import { usePublicSiteSettings } from "@/hooks/useSite";
import { apiPost } from "@/lib/api";
import { forwardCrmRow } from "@/lib/crmSheets";
import { DEFAULT_ECOSYSTEM_HUBS, ecosystemReferralUrl, type EcosystemBrand, type EcosystemHubConfig, type EcosystemProduct } from "@/lib/ecosystem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type LeadType = "seller" | "franchise";
type LeadDraft = {
  name: string;
  phone: string;
  email: string;
  city: string;
  organization: string;
  details: string;
};

const trustCopy: Record<EcosystemBrand, string[]> = {
  booksdom: [
    "Lowest Prices on Everything",
    "GST Inclusive · No Extra at Checkout",
    "No MOQ · Buy 1 or 1,000 Cartons",
    "Live Carton-by-Carton Shipment Tracking",
    "Earn / Redeem KapaCoins",
  ],
  kapamart: [
    "Super-Fast Local Delivery",
    "GST Inclusive · Transparent Billing",
    "No MOQ · Daily Essentials",
    "Live Step-by-Step Delivery Tracking",
    "KapaCoins Cashback",
  ],
};

const productCta: Record<EcosystemBrand, string> = {
  booksdom: "Buy on Booksdom ↗",
  kapamart: "Order Fast on KapaMart ↗",
};

const pageMeta: Record<EcosystemBrand, { name: string; accent: string; kicker: string; seller: string; franchise: string; sellerLabel: string; franchiseLabel: string }> = {
  booksdom: {
    name: "Booksdom",
    accent: "from-amber-300 via-orange-400 to-rose-400",
    kicker: "Books & wholesale marketplace",
    seller: "Become a Seller / Publisher",
    franchise: "Apply for District / City Franchise",
    sellerLabel: "Become a Seller / Publisher",
    franchiseLabel: "Apply for District / City Franchise",
  },
  kapamart: {
    name: "KapaMart",
    accent: "from-lime-300 via-emerald-400 to-cyan-400",
    kicker: "Hyperlocal essentials & fast delivery",
    seller: "Register Kirana / FMCG Brand on KapaMart",
    franchise: "Own a KapaMart Dark-Store / City Franchise",
    sellerLabel: "Register as a Kirana / FMCG seller",
    franchiseLabel: "Open a Dark-Store / City Franchise",
  },
};

const money = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

function ProductCard({ product, brand, websiteUrl, userId }: { product: EcosystemProduct; brand: EcosystemBrand; websiteUrl: string; userId?: string }) {
  const outboundUrl = ecosystemReferralUrl(product.url || websiteUrl, userId);
  return (
    <article className="group overflow-hidden rounded-3xl border border-white/10 bg-white/[0.06] shadow-xl shadow-black/10 transition hover:-translate-y-1 hover:bg-white/[0.09]">
      <a href={outboundUrl} target="_blank" rel="noopener noreferrer" className="block">
        <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-white/10 to-white/[0.02]">
          {product.image_url ? <img src={product.image_url} alt={product.title} loading="lazy" decoding="async" className="size-full object-cover transition duration-500 group-hover:scale-105" /> : <div className="grid size-full place-items-center text-white/25"><PackageCheck className="size-12" /></div>}
          <span className="absolute left-3 top-3 rounded-full bg-slate-950/75 px-3 py-1 text-[10px] font-black uppercase tracking-wide text-white backdrop-blur">{product.category || "Featured"}</span>
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-amber-300 px-2.5 py-1 text-[10px] font-black text-slate-950"><Coins className="size-3" /> {product.coin_reward > 0 ? `+${product.coin_reward} KapaCoins` : "KapaCoins offers"}</span>
        </div>
        <div className="p-4">
          <h3 className="line-clamp-2 min-h-11 font-heading text-base font-black text-white">{product.title}</h3>
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="font-black text-white">{product.price > 0 ? money(product.price) : "See live price"}</p>
            <span className="inline-flex items-center gap-1 text-xs font-black text-amber-200">{productCta[brand]} <ExternalLink className="size-3" /></span>
          </div>
        </div>
      </a>
    </article>
  );
}

function LeadForm({ brand, leadType, label, webhookUrl }: { brand: EcosystemBrand; leadType: LeadType; label: string; webhookUrl?: string }) {
  const [form, setForm] = useState<LeadDraft>({ name: "", phone: "", email: "", city: "", organization: "", details: "" });
  const submit = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>("/ecosystem/leads", { brand, lead_type: leadType, ...form }),
    onSuccess: () => {
      toast.success("Thanks — your interest has been sent to our growth team.");
      void forwardCrmRow(webhookUrl, { kind: "ecosystem_lead", brand, lead_type: leadType, ...form })
        .then((sent) => { if (sent) toast.message("A copy was dispatched to the configured Google Sheet."); })
        .catch(() => toast.warning("KapaGlobal received your request; Google Sheets forwarding could not be completed."));
      setForm({ name: "", phone: "", email: "", city: "", organization: "", details: "" });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not submit your application"),
  });
  const set = (key: keyof LeadDraft, value: string) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); submit.mutate(); }}>
      <Input required minLength={2} maxLength={120} autoComplete="name" placeholder="Your name" value={form.name} onChange={(event) => set("name", event.target.value)} />
      <Input required minLength={8} maxLength={24} autoComplete="tel" inputMode="tel" placeholder="Phone / WhatsApp" value={form.phone} onChange={(event) => set("phone", event.target.value)} />
      <Input type="email" maxLength={254} autoComplete="email" placeholder="Email (optional)" value={form.email} onChange={(event) => set("email", event.target.value)} />
      <Input maxLength={100} autoComplete="address-level2" placeholder="City / district" value={form.city} onChange={(event) => set("city", event.target.value)} />
      <Input maxLength={160} placeholder={brand === "booksdom" ? "Shop, school, publisher or company" : "Kirana, FMCG brand or business"} value={form.organization} onChange={(event) => set("organization", event.target.value)} className="sm:col-span-2" />
      <Textarea maxLength={2000} placeholder={leadType === "franchise" ? "Tell us your preferred territory, investment range and launch timeline." : "Share your catalog, category or partnership question."} value={form.details} onChange={(event) => set("details", event.target.value)} className="min-h-24 sm:col-span-2" />
      <p className="text-xs leading-relaxed text-white/50 sm:col-span-2">By sending this request, you agree that the relevant growth team may contact you about this opportunity. No document or media upload is required.</p>
      <Button type="submit" disabled={submit.isPending} className="h-12 rounded-xl bg-white font-black text-slate-950 hover:bg-white/90 sm:col-span-2">{submit.isPending ? "Sending request…" : `Send ${label} request`} <ArrowRight className="ml-2 size-4" /></Button>
    </form>
  );
}

export default function EcosystemHub({ brand }: { brand: EcosystemBrand }) {
  const { data: siteSettings } = usePublicSiteSettings();
  const { data: me } = useMe();
  const defaults = DEFAULT_ECOSYSTEM_HUBS[brand];
  const saved = siteSettings?.ecosystem_hubs?.[brand];
  const config: EcosystemHubConfig = {
    ...defaults,
    ...saved,
    reels: saved?.reels ?? defaults.reels,
    products: saved?.products ?? defaults.products,
  };
  const meta = pageMeta[brand];
  const [activeLead, setActiveLead] = useState<LeadType>("seller");
  const [activeReel, setActiveReel] = useState("");
  const [monthlyVolume, setMonthlyVolume] = useState(200);
  const [averageValue, setAverageValue] = useState(600);
  const [marginPct, setMarginPct] = useState(15);
  const estimatedRevenue = monthlyVolume * averageValue * marginPct / 100;
  const outboundUrl = ecosystemReferralUrl(config.website_url, me?.id);

  return (
    <main className="min-h-screen overflow-hidden bg-[#07101c] text-white" data-testid={`ecosystem-${brand}`}>
      <section className={`relative isolate overflow-hidden bg-gradient-to-br ${meta.accent} px-4 pb-14 pt-12 text-slate-950 sm:px-7 sm:pt-16`}>
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,.55),transparent_44%),linear-gradient(125deg,rgba(255,255,255,.14),transparent_58%)]" />
        <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[1.15fr_.85fr]">
          <div>
            <a href="/" className="inline-flex items-center gap-2 rounded-full border border-slate-950/15 bg-white/25 px-3 py-1.5 text-xs font-black uppercase tracking-[.15em]"><span className="grid size-6 place-items-center rounded-full bg-slate-950 text-xs text-white">K</span> KapaGlobal ecosystem</a>
            <p className="mt-8 text-xs font-black uppercase tracking-[.22em]">{meta.kicker}</p>
            <h1 className="mt-3 max-w-3xl font-heading text-4xl font-black leading-[1.03] tracking-tight sm:text-6xl">{config.headline}</h1>
            <p className="mt-5 max-w-2xl text-base font-medium leading-relaxed text-slate-950/75 sm:text-lg">{config.subheadline}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href={outboundUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center rounded-full bg-slate-950 px-6 text-sm font-black text-white shadow-xl transition hover:-translate-y-0.5">Explore {meta.name} <ArrowUpRight className="ml-2 size-4" /></a>
              <a href="#growth" className="inline-flex h-12 items-center rounded-full border border-slate-950/20 bg-white/35 px-6 text-sm font-black transition hover:bg-white/55">Grow with us <ArrowRight className="ml-2 size-4" /></a>
            </div>
            <p className="mt-4 text-xs font-semibold text-slate-950/60">External storefront checkout · referral link includes your KapaGlobal account when signed in</p>
          </div>
          <div className="relative mx-auto w-full max-w-lg">
            <div className="absolute -inset-4 rounded-[2.4rem] bg-white/20 blur-2xl" />
            <div className="relative overflow-hidden rounded-[2rem] border border-white/40 bg-slate-950 p-5 text-white shadow-2xl shadow-slate-950/30 sm:p-7">
              <div className="flex items-start justify-between gap-4">
                <div><p className="text-xs font-black uppercase tracking-widest text-white/50">Your next move</p><h2 className="mt-2 font-heading text-2xl font-black">{brand === "booksdom" ? "Buy better. Sell farther." : "Shop local. Grow local."}</h2></div>
                <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/10"><Sparkles className="size-6 text-amber-300" /></div>
              </div>
              <div className="mt-6 grid grid-cols-2 gap-3">
                {(brand === "booksdom" ? [["1", "Buy one or buy in bulk"], ["2", "Track each carton"], ["3", "Earn KapaCoins"], ["4", "List your catalog"]] : [["1", "Find nearby essentials"], ["2", "Follow delivery updates"], ["3", "Earn KapaCoins"], ["4", "Onboard your store"]]).map(([number, text]) => <div key={number} className="rounded-2xl border border-white/10 bg-white/[0.055] p-3"><span className="text-xs font-black text-amber-300">{number}</span><p className="mt-2 text-sm font-bold">{text}</p></div>)}
              </div>
              <div className="mt-5 flex items-center gap-3 rounded-2xl bg-white/[0.07] p-3"><Coins className="size-5 text-amber-300" /><p className="text-xs leading-relaxed text-white/70">KapaGlobal learning and participation can connect students to rewards and partner offers across this ecosystem.</p></div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-7">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {trustCopy[brand].map((item, index) => <div key={item} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.045] p-4"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-300/10 text-emerald-300">{index === 0 ? <BadgeCheck className="size-4" /> : index === 1 ? <ShieldCheck className="size-4" /> : index === 2 ? <PackageCheck className="size-4" /> : index === 3 ? <Truck className="size-4" /> : <Coins className="size-4" />}</span><p className="text-xs font-bold leading-relaxed text-white/80">{item}</p></div>)}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-7">
        <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-[.18em] text-amber-300">Watch & understand</p><h2 className="mt-2 font-heading text-3xl font-black sm:text-4xl">{brand === "booksdom" ? "From unboxing to seller growth" : "Local commerce, in motion"}</h2><p className="mt-2 max-w-2xl text-sm text-white/60">Short walkthroughs load from YouTube only when you choose to play them. No video files are stored here.</p></div><a href={outboundUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-white/70 hover:text-white">Visit official store <ArrowUpRight className="ml-1 inline size-4" /></a></div>
        <div className="mt-6 flex snap-x gap-4 overflow-x-auto pb-4">
          {config.reels.map((reel, index) => <article key={`${reel.youtube_id}-${reel.title}-${index}`} className="w-[190px] shrink-0 snap-start overflow-hidden rounded-3xl border border-white/10 bg-white/[0.06] sm:w-[220px]">
            <div className="relative aspect-[9/16] overflow-hidden bg-gradient-to-br from-slate-800 via-slate-900 to-indigo-950">
              {activeReel === `${index}` && reel.youtube_id ? <iframe title={reel.title} src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(reel.youtube_id)}?autoplay=1&rel=0`} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen className="absolute inset-0 size-full border-0" /> : <>
                {reel.youtube_id && <img src={`https://i.ytimg.com/vi/${encodeURIComponent(reel.youtube_id)}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover opacity-65" />}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/25 to-transparent" />
                <div className="absolute inset-x-3 top-3 flex items-center justify-between"><span className="rounded-full bg-black/50 px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-white">Walkthrough {index + 1}</span><Play className="size-4 text-white" /></div>
                <div className="absolute inset-x-3 bottom-4">
                  <p className="font-heading text-lg font-black leading-tight">{reel.title}</p>
                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-white/65">{reel.caption || "A quick look at this partner opportunity."}</p>
                  {reel.youtube_id ? <button type="button" onClick={() => setActiveReel(`${index}`)} className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-3 py-2 text-xs font-black text-slate-950"><Play className="size-3 fill-current" /> Play reel</button> : <span className="mt-4 inline-flex rounded-full border border-white/20 px-3 py-2 text-[10px] font-bold text-white/70">Add YouTube ID in Admin to publish</span>}
                </div>
              </>}
            </div>
          </article>)}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-7">
        <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-[.18em] text-amber-300">Featured catalog</p><h2 className="mt-2 font-heading text-3xl font-black sm:text-4xl">{brand === "booksdom" ? "Best sellers & new arrivals" : "Categories, deals & daily essentials"}</h2><p className="mt-2 max-w-2xl text-sm text-white/60">Featured cards are curated in Admin. Check the official store for current inventory, prices and active KapaCoin offers.</p></div><a href={outboundUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-xs font-black hover:bg-white/10">Browse all <ArrowUpRight className="size-4" /></a></div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{config.products.map((product, index) => <ProductCard key={`${product.title}-${index}`} product={product} brand={brand} websiteUrl={config.website_url} userId={me?.id} />)}</div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-7" id="growth">
        <div className="grid gap-6 lg:grid-cols-[.8fr_1.2fr]">
          <div className="rounded-[2rem] border border-white/10 bg-gradient-to-br from-white/[0.09] to-white/[0.03] p-6 sm:p-8">
            <p className="text-xs font-black uppercase tracking-[.18em] text-amber-300">Growth estimator</p>
            <h2 className="mt-2 font-heading text-3xl font-black">{brand === "booksdom" ? "Model your monthly seller upside" : "Estimate monthly partner margin"}</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/60">Illustrative math only—not a quote or earnings promise. Actual margins, demand, costs and eligibility vary by location and agreement.</p>
            <div className="mt-6 space-y-4">
              <label className="block text-xs font-bold text-white/70">Monthly orders / cartons <Input className="mt-2" type="number" min="1" max="1000000" value={monthlyVolume} onChange={(event) => setMonthlyVolume(Math.max(1, Number(event.target.value) || 1))} /></label>
              <label className="block text-xs font-bold text-white/70">Average order value (₹) <Input className="mt-2" type="number" min="1" max="10000000" value={averageValue} onChange={(event) => setAverageValue(Math.max(1, Number(event.target.value) || 1))} /></label>
              <label className="block text-xs font-bold text-white/70">Assumed gross margin: {marginPct}% <input aria-label="Assumed gross margin percentage" type="range" min="5" max="35" value={marginPct} onChange={(event) => setMarginPct(Number(event.target.value))} className="mt-3 w-full accent-amber-300" /></label>
              <div className="rounded-2xl bg-emerald-300 p-4 text-slate-950"><p className="text-xs font-black uppercase tracking-widest">Illustrative gross margin / month</p><p className="mt-1 font-heading text-3xl font-black">{money(estimatedRevenue)}</p><p className="mt-1 text-[10px] font-semibold text-slate-950/65">Before rent, fulfillment, taxes, commissions and other operating costs.</p></div>
            </div>
          </div>
          <div className="rounded-[2rem] border border-white/10 bg-white/[0.045] p-6 sm:p-8">
            <div className="flex items-center gap-3"><div className="grid size-11 place-items-center rounded-2xl bg-amber-300/15 text-amber-300"><Users className="size-5" /></div><div><p className="text-xs font-black uppercase tracking-[.18em] text-amber-300">Partner onboarding</p><h2 className="mt-1 font-heading text-2xl font-black">Choose how you want to grow</h2></div></div>
            <div className="mt-6 grid gap-2 sm:grid-cols-2" role="tablist" aria-label={`${meta.name} partner application type`}>
              <button type="button" role="tab" aria-selected={activeLead === "seller"} onClick={() => setActiveLead("seller")} className={`rounded-xl px-4 py-3 text-left text-xs font-black transition ${activeLead === "seller" ? "bg-white text-slate-950" : "bg-white/[0.06] text-white/65 hover:bg-white/10"}`}>{meta.seller}</button>
              <button type="button" role="tab" aria-selected={activeLead === "franchise"} onClick={() => setActiveLead("franchise")} className={`rounded-xl px-4 py-3 text-left text-xs font-black transition ${activeLead === "franchise" ? "bg-white text-slate-950" : "bg-white/[0.06] text-white/65 hover:bg-white/10"}`}>{meta.franchise}</button>
            </div>
            <div className="mt-6 grid gap-5 md:grid-cols-[.9fr_1.1fr]">
              <div className="space-y-3">
                {(activeLead === "seller" ? [
                  [<Store className="size-4" />, brand === "booksdom" ? "Publishers, wholesalers and book sellers" : "Kirana stores, FMCG brands and local suppliers"],
                  [<Check className="size-4" />, "Share your catalog and service area"],
                  [<Zap className="size-4" />, "Our team will discuss onboarding and commercial terms"],
                ] : [
                  [<MapPin className="size-4" />, "Select a city or district you can operate in"],
                  [<BookOpen className="size-4" />, brand === "booksdom" ? "Discuss local institutional and wholesale demand" : "Discuss a dark-store or local fulfillment plan"],
                  [<BadgeCheck className="size-4" />, "Site, investment and approval are reviewed with you"],
                ]).map(([icon, text], index) => <div key={index} className="flex gap-3 rounded-xl bg-white/[0.045] p-3"><span className="mt-0.5 text-amber-300">{icon}</span><p className="text-xs leading-relaxed text-white/70">{text}</p></div>)}
              </div>
              <LeadForm brand={brand} leadType={activeLead} label={activeLead === "seller" ? "seller / vendor" : "franchise"} webhookUrl={siteSettings?.crm_google_webhook_url} />
            </div>
            <p className="mt-4 text-[10px] text-white/40">No commission, franchise fee, earnings or approval is guaranteed by this estimator. Final terms are shared by the company after review.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-7">
        <div className="overflow-hidden rounded-[2rem] border border-white/10 bg-gradient-to-r from-indigo-500/15 via-white/[0.04] to-emerald-400/10 p-6 sm:p-9">
          <p className="text-xs font-black uppercase tracking-[.2em] text-amber-300">One learning-to-commerce flywheel</p>
          <h2 className="mt-2 font-heading text-3xl font-black sm:text-4xl">Three platforms. Shared momentum.</h2>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-white/65">Students learn and participate on KapaGlobal, then discover relevant offers across Booksdom and KapaMart. Sellers and local partners can bring useful products closer to students while building relationships across the ecosystem.</p>
          <div className="mt-7 grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-stretch">
            <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-5"><p className="text-xs font-black text-sky-300">01 · LEARN & EARN</p><h3 className="mt-2 font-heading text-xl font-black">KapaGlobal</h3><p className="mt-2 text-xs leading-relaxed text-white/55">Study, take practice challenges, and explore KapaCoin reward opportunities.</p></div>
            <div className="grid place-items-center text-amber-300"><ArrowLeftRight className="hidden size-6 md:block" /><ArrowLeftRight className="size-6 rotate-90 md:hidden" /></div>
            <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-5"><p className="text-xs font-black text-amber-300">02 · BOOKS & SUPPLY</p><h3 className="mt-2 font-heading text-xl font-black">Booksdom</h3><p className="mt-2 text-xs leading-relaxed text-white/55">Find study material and wholesale supply; publishers and sellers can apply to participate.</p></div>
            <div className="grid place-items-center text-amber-300"><ArrowLeftRight className="hidden size-6 md:block" /><ArrowLeftRight className="size-6 rotate-90 md:hidden" /></div>
            <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-5"><p className="text-xs font-black text-emerald-300">03 · EVERYDAY LOCAL</p><h3 className="mt-2 font-heading text-xl font-black">KapaMart</h3><p className="mt-2 text-xs leading-relaxed text-white/55">Discover nearby essentials and let kirana and franchise partners serve local demand.</p></div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-bold text-white/55"><Coins className="size-4 text-amber-300" /> Earn and redemption availability follows each platform’s active reward terms. <span className="mx-1 text-white/25">•</span><Truck className="size-4 text-emerald-300" /> Delivery and tracking depend on the destination and current service coverage.</div>
        </div>
      </section>
    </main>
  );
}
