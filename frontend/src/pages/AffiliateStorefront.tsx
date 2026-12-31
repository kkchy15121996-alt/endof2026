import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Instagram, Send, Youtube } from "lucide-react";
import AppShell from "@/components/AppShell";
import { apiGet } from "@/lib/api";

type Storefront = {
  creator: {
    name: string;
    handle: string;
    affiliate_code: string;
    tier: string;
    bio: string;
    instagram_handle: string;
    youtube_url: string;
    telegram_url: string;
  };
  offers: { id: string; title: string; marketplace: string; image_url?: string; offer_price?: number; mrp?: number; discount_pct?: number }[];
};

export default function AffiliateStorefront() {
  const { affiliateCode = "" } = useParams();
  const query = useQuery({
    queryKey: ["affiliate-storefront", affiliateCode],
    queryFn: () => apiGet<Storefront>(`/affiliates/${encodeURIComponent(affiliateCode)}/storefront`),
    enabled: Boolean(affiliateCode),
    staleTime: 30_000,
  });
  if (query.isLoading) return <AppShell><main className="mx-auto max-w-5xl p-8 text-slate-500">Loading creator page…</main></AppShell>;
  if (!query.data) return <AppShell><main className="mx-auto max-w-3xl p-8"><h1 className="font-heading text-3xl font-black">Creator page not found</h1><p className="mt-2 text-sm text-slate-500">This affiliate page may be unavailable or the creator has not published any details yet.</p><Link to="/affiliate" className="mt-5 inline-flex rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white">Join the creator program</Link></main></AppShell>;

  const { creator, offers } = query.data;
  return <AppShell><main className="mx-auto min-h-[75vh] max-w-5xl space-y-6 px-4 py-8">
    <header className="rounded-[2rem] bg-gradient-to-br from-indigo-950 via-slate-950 to-emerald-950 p-6 text-white sm:p-9">
      <div className="flex flex-wrap items-center gap-4">
        <div className="grid size-20 place-items-center rounded-full bg-white/15 text-3xl font-black ring-2 ring-white/30">{creator.name.slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0 flex-1"><p className="text-xs font-black uppercase tracking-[.18em] text-emerald-300">{creator.tier}</p><h1 className="mt-1 font-heading text-3xl font-black">{creator.name}</h1><p className="mt-1 text-sm text-white/70">{creator.handle ? `@${creator.handle.replace(/^@/, "")} · ` : ""}Creator recommendations</p></div>
        <div className="flex gap-2">{creator.instagram_handle && <a aria-label="Instagram" href={`https://www.instagram.com/${encodeURIComponent(creator.instagram_handle.replace(/^@/, ""))}/`} target="_blank" rel="noreferrer" className="grid size-10 place-items-center rounded-full bg-white/10"><Instagram className="size-5"/></a>}{creator.youtube_url && <a aria-label="YouTube" href={creator.youtube_url} target="_blank" rel="noreferrer" className="grid size-10 place-items-center rounded-full bg-white/10"><Youtube className="size-5"/></a>}{creator.telegram_url && <a aria-label="Telegram" href={creator.telegram_url} target="_blank" rel="noreferrer" className="grid size-10 place-items-center rounded-full bg-white/10"><Send className="size-4"/></a>}</div>
      </div>
      {creator.bio && <p className="mt-5 max-w-3xl text-sm leading-relaxed text-white/80">{creator.bio}</p>}
      <p className="mt-4 text-xs text-white/50">Creator ID {creator.affiliate_code}</p>
    </header>
    <section><div className="mb-4 flex items-end justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-widest text-indigo-700">Creator picks</p><h2 className="font-heading text-2xl font-black">Deals &amp; recommendations</h2></div><Link to="/affiliate" className="text-xs font-bold text-indigo-700">Become a creator <ArrowUpRight className="inline size-3.5"/></Link></div>
      {offers.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{offers.map((offer) => <article key={offer.id} className="overflow-hidden rounded-2xl border bg-white shadow-sm">{offer.image_url && <img src={offer.image_url} alt="" loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover"/>}<div className="p-4"><p className="text-[10px] font-black uppercase tracking-wider text-indigo-700">{offer.marketplace}</p><h3 className="mt-1 line-clamp-2 font-bold">{offer.title}</h3><p className="mt-2 font-black">₹{offer.offer_price ?? "—"} {offer.mrp != null && <del className="ml-1 text-sm font-normal text-slate-400">₹{offer.mrp}</del>} {offer.discount_pct ? <span className="text-xs text-emerald-700">{offer.discount_pct}% off</span> : null}</p><a href={`/offers/go/${encodeURIComponent(offer.id)}?aff=${encodeURIComponent(creator.affiliate_code)}`} className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white">View creator pick <ArrowUpRight className="size-4"/></a></div></article>)}</div>
        : <div className="rounded-2xl border border-dashed bg-white p-8 text-center text-sm text-slate-500">This creator has not pinned any deals yet.</div>}
    </section>
  </main></AppShell>;
}
