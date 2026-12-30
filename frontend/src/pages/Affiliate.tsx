import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, BarChart3, Copy, Instagram, Link2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import type { PortalAcl } from "@/lib/siteControls";

type AffiliateState = {
  joined: boolean;
  profile?: { affiliate_code: string; handle: string; upi_id?: string; name: string };
  kpis?: { views: number; clicks: number; conversions: number; pending_commission_inr: number; paid_earnings_inr: number; share_coins: number };
  daily?: { date: string; clicks: number; conversions: number }[];
  products?: { offer_id: string; title: string; clicks: number }[];
  payouts?: { id: string; amount_inr: number; status: string; created_at: string }[];
};
type Deal = { id: string; title: string; marketplace: string; offer_price: number | null };

export default function Affiliate() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [handle, setHandle] = useState("");
  const [upi, setUpi] = useState("");
  const settings = useQuery({ queryKey: ["site-settings"], queryFn: () => apiGet<{ portal_acl?: PortalAcl }>("/site-settings"), staleTime: 30_000 });
  const affiliateAcl = settings.data?.portal_acl?.affiliate;
  const canView = (module: string) => affiliateAcl?.[module]?.can_view !== false;
  const canManagePayouts = affiliateAcl?.["affiliate-payouts"]?.can_create !== false;
  const state = useQuery({ queryKey: ["affiliate-me"], queryFn: () => apiGet<AffiliateState>("/affiliates/me"), enabled: Boolean(me), refetchInterval: 20_000 });
  const products = useQuery({ queryKey: ["affiliate-deals"], queryFn: () => apiGet<{ offers: Deal[] }>("/offers"), refetchInterval: 30_000 });
  const join = useMutation({ mutationFn: () => apiPost("/affiliates/join", {}), onSuccess: () => void qc.invalidateQueries({ queryKey: ["affiliate-me"] }), onError: (error) => toast.error(error instanceof Error ? error.message : "Could not join") });
  const saveProfile = useMutation({ mutationFn: () => apiPut("/affiliates/profile", { handle, upi_id: upi }), onSuccess: () => { toast.success("Payout details saved"); void qc.invalidateQueries({ queryKey: ["affiliate-me"] }); }, onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save details") });
  const payout = useMutation({ mutationFn: () => apiPost("/affiliates/payouts", {}), onSuccess: () => { toast.success("Payout request sent for review"); void qc.invalidateQueries({ queryKey: ["affiliate-me"] }); }, onError: (error) => toast.error(error instanceof Error ? error.message : "Payout request could not be sent") });
  const affiliate = state.data;
  const affiliateCode = affiliate?.profile?.affiliate_code;
  const savedHandle = affiliate?.profile?.handle || "";
  const savedUpi = affiliate?.profile?.upi_id || "";
  useEffect(() => {
    if (!affiliateCode) return;
    setHandle(savedHandle);
    setUpi(savedUpi);
  }, [affiliateCode, savedHandle, savedUpi]);
  const trackedShareUrl = async (offerId: string) => (await apiPost<{ share_url: string }>(`/offers/${offerId}/share`, {})).share_url;
  const copy = async (offerId: string) => {
    try { await navigator.clipboard.writeText(await trackedShareUrl(offerId)); toast.success("Affiliate link copied"); }
    catch { toast.error("Could not copy the affiliate link"); }
  };
  const kpis = affiliate?.kpis;
  const cards = useMemo(() => [
    ["Link clicks", kpis?.clicks ?? 0],
    ["Seller-confirmed orders", kpis?.conversions ?? 0],
    ["Pending commission", `₹${(kpis?.pending_commission_inr ?? 0).toFixed(2)}`],
    ["Paid earnings", `₹${(kpis?.paid_earnings_inr ?? 0).toFixed(2)}`],
  ], [kpis]);
  return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="rounded-[2rem] bg-gradient-to-br from-indigo-950 via-slate-950 to-emerald-950 p-7 text-white md:p-10">
        <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[.2em] text-emerald-300"><Instagram className="size-4"/>Creator &amp; Student Affiliate Hub</p>
        <h1 className="mt-3 font-heading text-3xl font-black md:text-5xl">Share good finds. Earn on verified orders.</h1>
        <p className="mt-3 max-w-2xl text-sm text-white/70">Create tracked links to approved marketplace deals. Commissions are attributed only when a seller reports a verified order.</p>
      </header>
      {!me && <section className="rounded-3xl border bg-white p-8 text-center"><p className="text-lg font-black">Sign in to create your creator link and payout wallet.</p><Link to="/login" className="mt-4 inline-flex rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white">Sign in to continue</Link></section>}
      {me && state.isError && <p role="alert" className="rounded-2xl bg-rose-50 p-5 text-sm text-rose-800">Your affiliate account could not be loaded. Please retry in a moment.</p>}
      {me && !affiliate?.joined && <section className="rounded-3xl border bg-white p-8 text-center"><h2 className="font-heading text-2xl font-black">Join in one click</h2><p className="mt-2 text-sm text-slate-500">Your unique Creator ID and tracked link dashboard will be created securely.</p>{affiliateAcl?.["affiliate-links"]?.can_create !== false && <button disabled={join.isPending} onClick={() => join.mutate()} className="mt-5 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-bold text-white disabled:opacity-50">{join.isPending ? "Joining…" : "Join the Affiliate Program"}</button>}</section>}
      {affiliate?.joined && affiliate.profile && <section className="space-y-5">
        {canView("affiliate-analytics") && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[...cards, ["KapaCoins", kpis?.share_coins ?? 0]].map(([label, value]) => <div key={String(label)} className="rounded-2xl border bg-white p-5"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-2xl font-black">{value}</p></div>)}</div>}
        <div className="grid gap-5 lg:grid-cols-[1.2fr_.8fr]">
          {canView("affiliate-links") && <section className="rounded-3xl border bg-white p-5"><div className="flex items-center justify-between"><div><h2 className="font-heading text-xl font-black">Your deal links</h2><p className="text-sm text-slate-500">Your creator code: <b>{affiliate.profile.affiliate_code}</b></p></div><Link to="/offers" className="flex items-center gap-1 text-sm font-bold text-indigo-700">Browse deals <ArrowUpRight className="size-4"/></Link></div>
            <div className="mt-4 divide-y">{(products.data?.offers ?? []).map((deal) => <div key={deal.id} className="flex flex-wrap items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{deal.title}</p><p className="text-xs text-slate-500">{deal.marketplace}{deal.offer_price ? ` · ₹${deal.offer_price}` : ""} · {affiliate.products?.find((row) => row.offer_id === deal.id)?.clicks ?? 0} clicks</p></div><button onClick={() => void copy(deal.id)} className="flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-bold"><Copy className="size-3.5"/>Copy Bio Link</button><button onClick={() => void trackedShareUrl(deal.id).then((url)=>window.open(`https://wa.me/?text=${encodeURIComponent(`${deal.title} ${url}`)}`,"_blank","noopener,noreferrer")).catch((error:unknown)=>toast.error(error instanceof Error?error.message:"Could not create share link"))} className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">WhatsApp</button></div>)}
              {!products.data?.offers.length && <p className="py-8 text-center text-sm text-slate-500">Approved products will appear here.</p>}</div>
          </section>}
          {canView("affiliate-payouts") && <section className="space-y-5">
            <div className="rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-heading text-xl font-black"><Wallet className="size-5 text-emerald-600"/>Payout wallet</h2><div className="mt-4 space-y-3"><input value={handle || affiliate.profile.handle} onChange={(e) => setHandle(e.target.value)} className="h-11 w-full rounded-xl border px-3 text-sm" placeholder="Instagram / YouTube handle"/><input value={upi || affiliate.profile.upi_id} onChange={(e) => setUpi(e.target.value)} className="h-11 w-full rounded-xl border px-3 text-sm" placeholder="UPI ID (name@bank)"/><div className="flex gap-2">{affiliateAcl?.["affiliate-payouts"]?.can_edit !== false && <button disabled={saveProfile.isPending} onClick={() => saveProfile.mutate()} className="flex-1 rounded-xl border px-4 py-3 text-sm font-bold">Save payout details</button>}{canManagePayouts && <button disabled={payout.isPending} onClick={() => payout.mutate()} className="flex-1 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white">Request payout</button>}</div></div></div>
            <div className="rounded-3xl border bg-white p-5"><h3 className="flex items-center gap-2 font-heading font-black"><BarChart3 className="size-4"/>Payout history</h3><div className="mt-3 space-y-2">{(affiliate.payouts ?? []).map((item) => <p key={item.id} className="flex justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm"><span>₹{item.amount_inr.toFixed(2)} · {item.status}</span><span className="text-xs text-slate-500">{new Date(item.created_at).toLocaleDateString()}</span></p>)}{!affiliate.payouts?.length && <p className="text-sm text-slate-500">No payout requests yet.</p>}</div></div>
          </section>}
        </div>
        {canView("affiliate-analytics") && <div className="rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-heading font-black"><BarChart3 className="size-4 text-indigo-600"/>Daily clicks vs. verified orders</h2><div className="mt-4 grid grid-cols-7 gap-2">{(affiliate.daily??[]).map((day)=>{const max=Math.max(1,...(affiliate.daily??[]).flatMap((item)=>[item.clicks,item.conversions]));return <div key={day.date} className="flex min-h-28 flex-col items-center justify-end gap-1 rounded-xl bg-slate-50 p-2"><div className="flex h-16 w-full items-end justify-center gap-1"><span title={`${day.clicks} clicks`} className="w-3 rounded-t bg-indigo-500" style={{height:`${Math.max(day.clicks?4:0,day.clicks/max*100)}%`}}/><span title={`${day.conversions} conversions`} className="w-3 rounded-t bg-emerald-500" style={{height:`${Math.max(day.conversions?4:0,day.conversions/max*100)}%`}}/></div><span className="text-[10px] text-slate-500">{new Date(day.date).toLocaleDateString(undefined,{weekday:"short"})}</span></div>})}</div></div>}
        <div className="rounded-2xl bg-indigo-50 p-4 text-sm text-indigo-950"><Link2 className="mr-2 inline size-4"/>Each link includes your Creator ID; seller-reported verified orders determine the final commission split and payable amount.</div>
      </section>}
    </div>
  </main>;
}
