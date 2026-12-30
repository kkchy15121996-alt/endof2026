import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, BadgePercent, Coins, Copy, Gift, Handshake, Search, Share2, Sparkles, Store } from "lucide-react";
import { toast } from "sonner";
import { API_BASE, apiGet, apiPost } from "@/lib/api";
import { useMe } from "@/hooks/useMe";

type Category = { id: string; name: string; parent_id: string; order: number };
type Offer = {
  id: string;
  category_id: string;
  title: string;
  description?: string;
  brand_name?: string;
  logo_url?: string;
  discount_text?: string;
  coins_earned?: number;
  coins_required?: number;
  tracking_url?: string;
};
type Brand = { id: string; brand_name: string; slug: string; vertical: string; logo_url?: string; product_count: number };
type Deal = {
  id: string;
  title: string;
  marketplace: string;
  image_url: string;
  product_url: string;
  mrp: number | null;
  offer_price: number | null;
  discount_pct: number;
  coupon_code: string;
  coupon_locked: boolean;
  coupon_coin_cost: number;
  category: string;
  coin_cashback: number;
  clicks: number;
};

export function OfferRedirect() {
  const path = window.location.pathname.replace(/^\/offers\/go\//, "");
  const query = window.location.search;
  useEffect(() => { window.location.replace(`${API_BASE}/offers/go/${encodeURIComponent(path)}${query}`); }, [path, query]);
  return <main className="grid min-h-screen place-items-center bg-slate-950 text-white">Opening tracked deal…</main>;
}

export default function Offers() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState("");
  const [subcategory, setSubcategory] = useState("");
  const [search, setSearch] = useState("");
  const [marketplace, setMarketplace] = useState("");
  const [unlockedCoupons, setUnlockedCoupons] = useState<Record<string, string>>({});

  const catalog = useQuery({
    queryKey: ["offers", "catalog"],
    queryFn: () => apiGet<{ categories: Category[]; offers: Offer[] }>("/offers/catalog"),
    refetchInterval: 60_000,
  });
  const brands = useQuery({
    queryKey: ["affiliate", "brands"],
    queryFn: () => apiGet<Brand[]>("/offers/brands"),
    refetchInterval: 60_000,
  });
  const dealQuery = useQuery({
    queryKey: ["marketplace-offers", marketplace],
    queryFn: () => apiGet<{ offers: Deal[] }>(`/offers${marketplace ? `?marketplace=${encodeURIComponent(marketplace)}` : ""}`),
    refetchInterval: 30_000,
  });

  const offerIds = (dealQuery.data?.offers ?? []).map((deal) => deal.id).join(",");
  const viewed = useRef(new Set<string>());
  useEffect(() => {
    for (const offer of catalog.data?.offers ?? []) {
      if (viewed.current.has(offer.id)) continue;
      viewed.current.add(offer.id);
      void apiPost(`/offers/${offer.id}/view`, { source: "offers_dropdown" }).catch((error: unknown) => {
        console.warn("Could not record offer view", error);
      });
    }
  }, [catalog.data?.offers]);
  useEffect(() => {
    if (!offerIds) return;
    let sessionId = window.localStorage.getItem("kg-offers-session");
    if (!sessionId) {
      sessionId = window.crypto.randomUUID();
      window.localStorage.setItem("kg-offers-session", sessionId);
    }
    void apiPost("/offers/impression", { session_id: sessionId, offer_ids: offerIds.split(",") }).catch((error: unknown) => {
      console.warn("Could not record deal impressions", error);
    });
  }, [offerIds]);

  const categories = catalog.data?.categories.filter((item) => !item.parent_id) ?? [];
  const children = catalog.data?.categories.filter((item) => item.parent_id === (category || categories[0]?.id)) ?? [];
  const selectedSubcategory = subcategory || children[0]?.id || "";
  const offers = useMemo(() => {
    const root = category || categories[0]?.id || "";
    const childIds = new Set(catalog.data?.categories.filter((item) => item.parent_id === root).map((item) => item.id) ?? []);
    return (catalog.data?.offers ?? []).filter((offer) =>
      (!selectedSubcategory || offer.category_id === selectedSubcategory || (!childIds.size && offer.category_id === root))
      && (!search || `${offer.title} ${offer.brand_name ?? ""} ${offer.description ?? ""}`.toLowerCase().includes(search.toLowerCase())),
    );
  }, [catalog.data, selectedSubcategory, category, categories, search]);
  const filteredBrands = (brands.data ?? []).filter((brand) =>
    !search || `${brand.brand_name} ${brand.vertical}`.toLowerCase().includes(search.toLowerCase()),
  );
  const deals = (dealQuery.data?.offers ?? []).filter((deal) =>
    !search || `${deal.title} ${deal.marketplace} ${deal.category}`.toLowerCase().includes(search.toLowerCase()),
  );

  const claim = useMutation({
    mutationFn: (offer: Offer) => apiPost<{ tracking_url?: string }>(`/offers/${offer.id}/claim`, { source: "offers_dropdown" }),
    onSuccess: (result, offer) => {
      toast.success(`Offer claimed · ${offer.coins_earned ?? 0} KapaCoins added`);
      void queryClient.invalidateQueries({ queryKey: ["coins", "wallet"] });
      if (result.tracking_url) window.location.assign(`${API_BASE}/offers/go/${offer.id}?source_page=${encodeURIComponent("/offers")}`);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not claim offer"),
  });

  const unlockCoupon = async (deal: Deal) => {
    if (!me) { toast.error("Sign in to unlock coupons"); return; }
    try {
      const result = await apiPost<{ coupon_code: string }>("/offers/redeem-coupon", { offer_id: deal.id });
      setUnlockedCoupons((items) => ({ ...items, [deal.id]: result.coupon_code }));
      toast.success("Coupon unlocked");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not unlock coupon");
    }
  };
  const share = async (deal: Deal, service: "whatsapp" | "telegram" | "copy") => {
    if (!me) { toast.error("Sign in to create a tracked share link"); return; }
    try {
      const result = await apiPost<{ share_url: string }>(`/offers/${deal.id}/share`, {});
      const message = `${deal.title} · ${deal.discount_pct}% off · ₹${deal.offer_price ?? "See deal"}\n${result.share_url}`;
      if (service === "copy") {
        await navigator.clipboard.writeText(result.share_url);
        toast.success("Tracked referral link copied");
      } else {
        const destination = service === "whatsapp" ? "https://wa.me/?text=" : "https://t.me/share/url?url=";
        window.open(`${destination}${encodeURIComponent(service === "telegram" ? result.share_url : message)}`, "_blank", "noopener,noreferrer");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create share link");
    }
  };

  return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900" data-testid="offers-page">
    <div className="mx-auto max-w-7xl space-y-7">
      <header className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-indigo-950 via-violet-900 to-amber-700 p-7 text-white md:p-10">
        <div className="absolute -right-10 -top-16 size-64 rounded-full bg-amber-300/20 blur-3xl" />
        <div className="relative">
          <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[.2em] text-amber-200"><Sparkles className="size-4" />KapaGlobal marketplace</p>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-heading text-4xl font-black md:text-5xl">Offers &amp; best deals</h1>
              <p className="mt-2 max-w-2xl text-sm text-white/75">Partner storefronts, KapaCoins rewards and reviewed marketplace deals, with server-tracked referrals.</p>
            </div>
            <label className="flex w-full max-w-sm items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2.5">
              <Search className="size-4 text-white/60" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a deal, product or brand" className="w-full bg-transparent text-sm outline-none placeholder:text-white/50" />
            </label>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link to="/partner/apply" className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-4 py-2.5 text-xs font-black text-slate-950"><Handshake className="size-4" />Partner / Brand Pitch With Us</Link>
            <Link to="/login?role=partner" className="rounded-full border border-white/25 px-4 py-2.5 text-xs font-bold text-white">Partner / Vendor Login</Link>
            <Link to="/affiliate" className="rounded-full border border-white/25 px-4 py-2.5 text-xs font-bold text-white">Creator affiliate links ↗</Link>
          </div>
        </div>
      </header>

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div><p className="text-xs font-black uppercase tracking-widest text-indigo-600">Live storefronts</p><h2 className="font-heading text-2xl font-black">Shop directly with our partners</h2></div>
          <span className="text-xs text-slate-500">Product photos remain on vendor sites</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredBrands.map((brand) => <Link key={brand.id} to={`/offers/brand/${brand.slug}`} className="group flex items-center gap-3 rounded-2xl border bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-lg">
            {brand.logo_url ? <img src={brand.logo_url} alt="" className="size-12 rounded-xl border bg-white object-contain p-1" /> : <span className="grid size-12 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><Store className="size-5" /></span>}
            <span className="min-w-0 flex-1"><b className="block truncate text-sm">{brand.brand_name}</b><span className="block truncate text-[10px] text-slate-500">{brand.vertical} · {brand.product_count} items</span></span>
            <ArrowUpRight className="size-4 shrink-0 text-indigo-600 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </Link>)}
        </div>
        {!brands.data?.length && <p className="rounded-2xl border border-dashed bg-white p-5 text-center text-sm text-slate-500">Partner storefronts will appear here after Super Admin approval and catalog sync.</p>}
      </section>

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div><p className="text-xs font-black uppercase tracking-widest text-amber-700">KapaCoins offers</p><h2 className="font-heading text-2xl font-black">Rewards and quick unlocks</h2></div>
          <Link to="/wallet" className="text-xs font-black text-amber-800">Open wallet →</Link>
        </div>
        <div className="grid gap-4 lg:grid-cols-[250px_1fr]">
          <aside className="h-fit rounded-3xl border bg-white p-3">
            <p className="px-3 py-2 text-[10px] font-black uppercase tracking-widest text-slate-400">Offer folders</p>
            {categories.map((item) => <button key={item.id} onClick={() => { setCategory(item.id); setSubcategory(""); }} className={`flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-sm font-bold ${item.id === (category || categories[0]?.id) ? "bg-indigo-50 text-indigo-800" : "text-slate-600 hover:bg-slate-50"}`}>
              <span className="grid size-8 place-items-center rounded-lg bg-amber-50 text-amber-700"><Gift className="size-4" /></span><span className="flex-1">{item.name}</span><span>›</span>
            </button>)}
          </aside>
          <div>
            <div className="mb-4 flex flex-wrap gap-2">{children.map((item) => <button key={item.id} onClick={() => setSubcategory(item.id)} className={`rounded-full border px-4 py-2 text-xs font-bold ${selectedSubcategory === item.id ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-600"}`}>{item.name}</button>)}</div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {offers.map((offer) => <article key={offer.id} className="overflow-hidden rounded-3xl border bg-white shadow-sm">
                <div className="flex h-24 items-center justify-between bg-gradient-to-br from-amber-50 via-white to-indigo-50 p-5">
                  <span className="grid size-12 place-items-center overflow-hidden rounded-2xl border bg-white shadow-sm">{offer.logo_url ? <img src={offer.logo_url} alt="" className="size-full object-contain" /> : <span className="font-heading text-xl font-black text-indigo-700">{(offer.brand_name || "K").slice(0, 1)}</span>}</span>
                  <span className="flex items-center gap-1 rounded-full bg-white/90 px-3 py-1.5 text-xs font-black text-amber-800"><BadgePercent className="size-3.5" />{offer.discount_text || "Partner deal"}</span>
                </div>
                <div className="p-5">
                  <p className="text-[10px] font-black uppercase tracking-widest text-indigo-600">{offer.brand_name || "KapaGlobal partner"}</p>
                  <h3 className="mt-1 font-heading text-lg font-black">{offer.title}</h3>
                  <p className="mt-2 min-h-10 text-sm text-slate-600">{offer.description || "A limited partner offer for KapaGlobal students."}</p>
                  {offer.tracking_url && <a href={offer.tracking_url} target="_blank" rel="noreferrer" className="mt-2 block truncate text-[10px] font-semibold text-indigo-600 underline">Offer details ↗</a>}
                  <p className="mt-4 flex items-center gap-1.5 text-xs font-black text-amber-700"><Coins className="size-4" />{(offer.coins_required ?? 0) > 0 ? `Redeem ${offer.coins_required} Coins to unlock` : `+${offer.coins_earned ?? 0} Coins on claim`}</p>
                  <button onClick={() => { if (!me) { toast.message("Sign in to claim partner offers"); return; } claim.mutate(offer); }} disabled={claim.isPending} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-indigo-600 px-4 py-3 text-xs font-black text-white disabled:opacity-50">{(offer.coins_required ?? 0) > 0 ? "Unlock with Coins" : "Claim & Earn Coins →"}<ArrowUpRight className="size-4" /></button>
                </div>
              </article>)}
            </div>
            {!offers.length && <div className="rounded-3xl border border-dashed bg-white p-8 text-center text-sm text-slate-500">No rewards match this folder or search.</div>}
          </div>
        </div>
      </section>

      <section>
        <header className="mb-4 rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-sky-900 p-6 text-white md:p-8">
          <p className="text-xs font-black uppercase tracking-[.2em] text-amber-300">Marketplace offers</p>
          <h2 className="mt-2 font-heading text-3xl font-black md:text-4xl">Best deals, one trusted place.</h2>
          <p className="mt-2 max-w-2xl text-sm text-white/70">Live offers shared by sellers and reviewed by KapaGlobal. Deal links are tracked; product images remain hosted by their original marketplace.</p>
          <div className="mt-5 flex flex-wrap gap-2">{["", "Amazon", "Flipkart", "Meesho", "BooksDum", "KapaMart"].map((item) => <button key={item || "all"} type="button" onClick={() => setMarketplace(item)} className={`rounded-full px-4 py-2 text-xs font-bold ${marketplace === item ? "bg-white text-slate-950" : "border border-white/20 bg-white/5 text-white"}`}>{item || "All deals"}</button>)}</div>
        </header>
        {dealQuery.isLoading && <p className="py-8 text-center text-sm text-slate-500">Finding current offers…</p>}
        {dealQuery.isError && <p className="rounded-2xl bg-rose-50 p-5 text-sm text-rose-700">Deals could not load right now. Please try again shortly.</p>}
        {!dealQuery.isLoading && !dealQuery.isError && !deals.length && <p className="rounded-2xl border border-dashed bg-white p-8 text-center text-sm text-slate-500">No live deals in this marketplace yet.</p>}
        {deals.length > 0 && <>
          <div className="mb-5 grid gap-4 xl:grid-cols-[260px_minmax(0,1fr)]" aria-label="Swipeable best-deal reel">
            <div className="h-72 snap-y snap-mandatory overflow-y-auto rounded-3xl border bg-white p-3 shadow-sm">
              <p className="px-2 pb-2 text-xs font-black uppercase tracking-widest text-slate-500">Deals Reel-Wheel · scroll</p>
              {deals.slice(0, 12).map((deal) => <a key={deal.id} href={`${API_BASE}/offers/go/${encodeURIComponent(deal.id)}`} className="mb-2 flex min-h-20 snap-start items-center gap-3 rounded-2xl bg-slate-50 p-3 hover:bg-indigo-50">
                {deal.image_url ? <img src={deal.image_url} alt="" loading="lazy" className="size-14 rounded-xl bg-white object-contain" /> : <BadgePercent className="size-8 text-indigo-500" />}
                <span className="min-w-0 flex-1"><span className="block line-clamp-2 text-xs font-bold">{deal.title}</span><span className="mt-1 block text-[11px] text-emerald-700">{deal.discount_pct}% off · ₹{deal.offer_price ?? "—"}</span></span><ArrowUpRight className="size-4 shrink-0" />
              </a>)}
            </div>
            <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto rounded-3xl pb-2">{deals.slice(0, 8).map((deal) => <article key={deal.id} className="w-[82vw] max-w-sm shrink-0 snap-center overflow-hidden rounded-3xl border bg-white shadow-sm">
              <div className="grid h-44 place-items-center bg-slate-100">{deal.image_url ? <img src={deal.image_url} alt="" loading="lazy" className="h-full w-full object-contain p-3" /> : <BadgePercent className="size-10 text-slate-300" />}</div>
              <div className="p-4"><p className="line-clamp-2 font-bold">{deal.title}</p><p className="mt-1 text-xs text-slate-500">{deal.marketplace} · {deal.discount_pct}% off</p><a href={`${API_BASE}/offers/go/${encodeURIComponent(deal.id)}`} className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-black text-white">Grab Deal ↗</a></div>
            </article>)}</div>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{deals.map((deal) => {
            const trackedUrl = `${API_BASE}/offers/go/${encodeURIComponent(deal.id)}`;
            return <article key={deal.id} className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
              <div className="relative grid h-52 place-items-center bg-slate-100">{deal.image_url ? <img src={deal.image_url} alt="" loading="lazy" className="h-full w-full object-contain p-4" /> : <BadgePercent className="size-12 text-slate-300" />}
                <span className="absolute left-3 top-3 rounded-full bg-slate-950/90 px-3 py-1.5 text-xs font-black text-white">{deal.marketplace}</span>
                {deal.discount_pct >= 40 && <span className="absolute right-3 top-3 rounded-full bg-rose-600 px-3 py-1.5 text-xs font-black text-white">Big Discount 🔥</span>}
              </div>
              <div className="space-y-3 p-5"><div className="flex items-start justify-between gap-3"><h3 className="line-clamp-2 font-heading text-lg font-black">{deal.title}</h3><span className="shrink-0 rounded-lg bg-emerald-50 px-2 py-1 text-xs font-black text-emerald-700">{deal.discount_pct}% off</span></div>
                <p className="text-sm text-slate-500">{deal.category}{deal.coin_cashback > 0 ? ` · ${deal.coin_cashback} KapaCoins cashback` : ""}</p>
                <p className="text-sm"><strong className="text-xl">₹{deal.offer_price ?? "—"}</strong>{deal.mrp ? <del className="ml-2 text-slate-400">₹{deal.mrp}</del> : null}</p>
                {unlockedCoupons[deal.id] && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">Coupon unlocked: {unlockedCoupons[deal.id]}</p>}
                {deal.coupon_locked && !unlockedCoupons[deal.id] && <button onClick={() => void unlockCoupon(deal)} className="w-full rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">Unlock exclusive coupon · {deal.coupon_coin_cost} KapaCoins</button>}
                {!deal.coupon_locked && deal.coupon_code && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">Coupon: {deal.coupon_code}</p>}
                <div className="grid grid-cols-3 gap-2">
                  <a href={trackedUrl} className="col-span-3 flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-black text-white hover:bg-indigo-700">Grab Deal on {deal.marketplace} <ArrowUpRight className="size-4" /></a>
                  <button onClick={() => void share(deal, "whatsapp")} className="rounded-xl border px-2 py-2 text-xs font-bold">WhatsApp</button>
                  <button onClick={() => void share(deal, "telegram")} className="rounded-xl border px-2 py-2 text-xs font-bold">Telegram</button>
                  <button onClick={() => void share(deal, "copy")} className="flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-bold"><Copy className="size-3" />Copy</button>
                </div>
              </div>
            </article>;
          })}</div>
          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500"><Share2 className="size-4" />Share a deal link; when a signed-in friend visits it, you earn 5 Share Coins.</div>
        </>}
      </section>
    </div>
  </main>;
}
