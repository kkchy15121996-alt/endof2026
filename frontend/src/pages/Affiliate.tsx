import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, BarChart3, Copy, Instagram, Link2, MessageCircle, Send, Wallet } from "lucide-react";
import { toast } from "sonner";
import { apiAuthPost, apiGet, apiPost, apiPut, type AuthRequestState } from "@/lib/api";
import { beginSession } from "@/lib/session";
import { useMe } from "@/hooks/useMe";
import type { AuthResponse } from "@/lib/types";
import type { PortalAcl } from "@/lib/siteControls";
import TaxVaultPanel from "@/components/TaxVaultPanel";
import AffiliateLeaderboard from "@/components/AffiliateLeaderboard";
import HelpSupportLink from "@/components/HelpSupportLink";

type AffiliateState = {
  joined: boolean;
  profile?: {
    affiliate_code: string; handle: string; upi_id?: string; name: string; tier?: string; bio?: string;
    instagram_handle?: string; youtube_url?: string; telegram_url?: string; pinned_offer_ids?: string[];
  };
  payout_details?: { account_holder_name?: string; bank_name?: string; account_number?: string; ifsc_code?: string; pan_optional?: string };
  kpis?: { views: number; clicks: number; conversions: number; pending_commission_inr: number; paid_earnings_inr: number; share_coins: number };
  daily?: { date: string; views: number; clicks: number; conversions: number }[];
  products?: { offer_id: string; title: string; clicks: number }[];
  attribution?: { platform: string; clicks: number }[];
  referral_orders?: { id: string; date: string; product: string; marketplace: string; status: string; commission_inr: number }[];
  payouts?: { id: string; amount_inr: number; status: string; created_at: string }[];
};
type Deal = { id: string; title: string; marketplace: string; offer_price: number | null; mrp?: number | null; image_url?: string };
type CreatorConfig = { explainer_video_url: string; hero_headline: string; default_creator_commission_share_pct: number; minimum_payout_inr: number };
type AuthChannel = "whatsapp" | "sms" | "email";
type Tab = "storefront" | "links" | "analytics" | "payouts";

const demoMetrics = [
  ["Link views", "8,450"], ["Unique clicks", "640"], ["Verified orders", "48"],
  ["Total earnings", "₹18,450"], ["Pending", "₹4,200"], ["Paid", "₹14,250"],
];

function youtubeVideoId(value: string): string {
  if (/^[A-Za-z0-9_-]{11}$/.test(value)) return value;
  try {
    const url = new URL(value);
    const pieces = url.pathname.split("/").filter(Boolean);
    const candidate = url.searchParams.get("v") || (url.hostname === "youtu.be" ? pieces[0] : ["embed", "shorts", "live"].includes(pieces[0] || "") ? pieces[1] : "");
    return /^[A-Za-z0-9_-]{11}$/.test(candidate || "") ? candidate || "" : "";
  } catch {
    return "";
  }
}

export default function Affiliate() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [handle, setHandle] = useState("");
  const [bio, setBio] = useState("");
  const [instagram, setInstagram] = useState("");
  const [youtube, setYoutube] = useState("");
  const [telegram, setTelegram] = useState("");
  const [upi, setUpi] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [bank, setBank] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [pan, setPan] = useState("");
  const [tab, setTab] = useState<Tab>("storefront");
  const [demoPreview, setDemoPreview] = useState(false);
  const [authChannel, setAuthChannel] = useState<AuthChannel>("whatsapp");
  const [authTarget, setAuthTarget] = useState("");
  const [authName, setAuthName] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthRequestState>(null);
  const [previewVideo, setPreviewVideo] = useState(false);
  const [savedShareUrl, setSavedShareUrl] = useState("");
  const settings = useQuery({
    queryKey: ["site-settings"],
    queryFn: () => apiGet<{ portal_acl?: PortalAcl; affiliate_creator_settings?: Partial<CreatorConfig> }>("/site-settings"),
    staleTime: 30_000,
  });
  const creatorConfig: CreatorConfig = {
    explainer_video_url: settings.data?.affiliate_creator_settings?.explainer_video_url || "",
    hero_headline: settings.data?.affiliate_creator_settings?.hero_headline || "Share good finds. Earn on verified orders.",
    default_creator_commission_share_pct: settings.data?.affiliate_creator_settings?.default_creator_commission_share_pct ?? 60,
    minimum_payout_inr: settings.data?.affiliate_creator_settings?.minimum_payout_inr ?? 500,
  };
  const affiliateAcl = settings.data?.portal_acl?.affiliate;
  const canView = (module: string) => affiliateAcl?.[module]?.can_view !== false;
  const canManagePayouts = affiliateAcl?.["affiliate-payouts"]?.can_create !== false;
  const state = useQuery({
    queryKey: ["affiliate-me"],
    queryFn: () => apiGet<AffiliateState>("/affiliates/me"),
    enabled: Boolean(me),
    refetchInterval: 20_000,
  });
  const products = useQuery({
    queryKey: ["affiliate-deals"],
    queryFn: () => apiGet<{ offers: Deal[] }>("/offers?limit=100"),
    refetchInterval: 30_000,
  });
  const join = useMutation({
    mutationFn: () => apiPost("/affiliates/join", {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["affiliate-me"] }),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not create your creator account"),
  });
  const saveProfile = useMutation({
    mutationFn: () => apiPut("/affiliates/profile", {
      handle, bio, instagram_handle: instagram, youtube_url: youtube, telegram_url: telegram, upi_id: upi,
      account_holder_name: accountHolder, bank_name: bank, account_number: accountNumber, ifsc_code: ifsc, pan_optional: pan,
    }),
    onSuccess: () => { toast.success("Creator profile and payout details saved"); void qc.invalidateQueries({ queryKey: ["affiliate-me"] }); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save details"),
  });
  const payout = useMutation({
    mutationFn: () => apiPost("/affiliates/payouts", {}),
    onSuccess: () => { toast.success("Payout request sent for review"); void qc.invalidateQueries({ queryKey: ["affiliate-me"] }); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Payout request could not be sent"),
  });
  const pinOffer = useMutation({
    mutationFn: (offerId: string) => {
      const pinned = affiliate?.profile?.pinned_offer_ids || [];
      const next = pinned.includes(offerId) ? pinned.filter((id) => id !== offerId) : [...pinned, offerId];
      return apiPut("/affiliates/profile", { pinned_offer_ids: next });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["affiliate-me"] }),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update your public page"),
  });
  const sendOtp = useMutation({
    mutationFn: () => {
      const target = authChannel === "email"
        ? authTarget.trim().toLowerCase()
        : (() => { const digits = authTarget.replace(/\D/g, ""); return digits.startsWith("91") ? `+${digits}` : `+91${digits}`; })();
      return apiAuthPost<{ ok: boolean }>("/auth/send-otp", { channel: authChannel, target }, setAuthStatus);
    },
    onSuccess: () => { setOtpSent(true); setOtp(""); toast.success("Verification code sent"); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not send OTP"),
  });
  const verifyOtp = useMutation({
    mutationFn: () => {
      const target = authChannel === "email"
        ? authTarget.trim().toLowerCase()
        : (() => { const digits = authTarget.replace(/\D/g, ""); return digits.startsWith("91") ? `+${digits}` : `+91${digits}`; })();
      return apiAuthPost<AuthResponse>("/auth/verify-otp", { channel: authChannel, target, otp: otp.trim(), name: authName.trim() }, setAuthStatus);
    },
    onSuccess: (session) => {
      beginSession(session);
      setOtpSent(false);
      toast.success("Welcome to your Creator Affiliate Hub");
      void qc.invalidateQueries({ queryKey: ["affiliate-me"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "OTP verification failed"),
  });
  const affiliate = state.data;
  const affiliateCode = affiliate?.profile?.affiliate_code;
  useEffect(() => {
    if (!affiliate?.profile) return;
    setHandle(affiliate.profile.handle || "");
    setBio(affiliate.profile.bio || "");
    setInstagram(affiliate.profile.instagram_handle || "");
    setYoutube(affiliate.profile.youtube_url || "");
    setTelegram(affiliate.profile.telegram_url || "");
    setUpi(affiliate.profile.upi_id || "");
    setAccountHolder(affiliate.payout_details?.account_holder_name || "");
    setBank(affiliate.payout_details?.bank_name || "");
    setAccountNumber(affiliate.payout_details?.account_number || "");
    setIfsc(affiliate.payout_details?.ifsc_code || "");
    setPan(affiliate.payout_details?.pan_optional || "");
  }, [affiliate?.profile, affiliate?.payout_details]);
  const trackedShareUrl = async (offerId: string) => (await apiPost<{ share_url: string }>(`/offers/${offerId}/share`, {})).share_url;
  const copy = async (offerId: string) => {
    try {
      const url = await trackedShareUrl(offerId);
      await navigator.clipboard.writeText(url);
      setSavedShareUrl(url);
      toast.success("Tracked creator link copied");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create the tracked link");
    }
  };
  const shareWhatsApp = async (deal: Deal) => {
    try {
      const url = await trackedShareUrl(deal.id);
      window.open(`https://wa.me/?text=${encodeURIComponent(`${deal.title} ${url}`)}`, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create the share link");
    }
  };
  const kpis = affiliate?.kpis;
  const cards = useMemo(() => [
    ["Public page views", kpis?.views ?? 0],
    ["Link clicks", kpis?.clicks ?? 0],
    ["Verified orders", kpis?.conversions ?? 0],
    ["Pending earnings", `₹${(kpis?.pending_commission_inr ?? 0).toFixed(2)}`],
    ["Paid earnings", `₹${(kpis?.paid_earnings_inr ?? 0).toFixed(2)}`],
  ], [kpis]);
  const videoId = youtubeVideoId(creatorConfig.explainer_video_url);
  const publicUrl = affiliateCode ? `${window.location.origin}/c/${encodeURIComponent(affiliateCode)}` : "";
  const profile = affiliate?.profile;
  const pinned = profile?.pinned_offer_ids || [];
  const tabItems: [Tab, string][] = [
    ["storefront", "My Public Affiliate Page"], ["links", "Product & Link Generator"],
    ["analytics", "Live Traffic & Order Tracking"], ["payouts", "Payouts & Social Connections"],
  ];
  return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="grid gap-5 rounded-[2rem] bg-gradient-to-br from-indigo-950 via-slate-950 to-emerald-950 p-6 text-white md:grid-cols-[1.2fr_.8fr] md:p-9">
        <div>
          <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[.2em] text-emerald-300"><Instagram className="size-4"/>Creator Affiliate Hub</p>
          <h1 className="mt-3 font-heading text-3xl font-black md:text-4xl">{creatorConfig.hero_headline}</h1>
          <p className="mt-3 max-w-2xl text-sm text-white/70">Connect your social channels, pick approved products and courses, then share tracked links. Earnings are based on seller-verified orders—not clicks.</p>
          <p className="mt-3 text-xs font-semibold text-emerald-200">Join → share tracked links → earn on verified orders · Default creator share: {creatorConfig.default_creator_commission_share_pct}% of the seller commission.</p>
        </div>
        <div className="min-h-40 overflow-hidden rounded-2xl border border-white/15 bg-white/5 p-3">
          <p className="mb-2 text-xs font-bold text-white/80">How KapaGlobal Creator Affiliate works</p>
          {videoId && previewVideo
            ? <iframe title="KapaGlobal affiliate explainer" src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`} loading="lazy" allow="autoplay; encrypted-media; picture-in-picture" className="aspect-video w-full rounded-xl border-0"/>
            : <button type="button" onClick={() => videoId ? setPreviewVideo(true) : void setDemoPreview(true)} className="grid aspect-video w-full place-items-center rounded-xl bg-gradient-to-br from-emerald-500/30 to-indigo-500/30 text-sm font-bold text-white">{videoId ? "▶ Play explainer" : "1. Connect socials  →  2. Copy tracked link  →  3. Earn on verified orders"}</button>}
        </div>
        <div className="flex justify-start md:justify-end"><HelpSupportLink forcedRole="affiliate" className="border border-white/20 bg-white/10 text-white hover:bg-white/20"/></div>
      </header>
      {me && <><TaxVaultPanel /><AffiliateLeaderboard /></>}
      {authStatus && <p role="status" className="rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900">{authStatus === "retrying" ? "Reconnecting to the account service…" : "Connecting securely…"}</p>}
      {!me && <section className="grid gap-5 rounded-3xl border bg-white p-5 shadow-sm md:grid-cols-[1fr_.8fr] md:p-7">
        <div><h2 className="font-heading text-2xl font-black">Join creators in one minute</h2><p className="mt-2 text-sm text-slate-600">Sign in or create an account with a mobile WhatsApp/SMS code or email OTP. You will return here automatically.</p>
          <label className="mt-4 block text-xs font-bold">Your name (for new accounts)<input value={authName} onChange={(event) => setAuthName(event.target.value)} className="mt-1 h-11 w-full rounded-xl border px-3 text-sm" placeholder="Creator name"/></label>
          <div className="mt-3 flex gap-2">{(["whatsapp", "sms", "email"] as const).map((channel) => <button key={channel} type="button" onClick={() => { setAuthChannel(channel); setOtpSent(false); }} className={`rounded-full px-3 py-2 text-xs font-bold capitalize ${authChannel === channel ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}>{channel === "email" ? "Email OTP" : channel === "whatsapp" ? "WhatsApp OTP" : "SMS OTP"}</button>)}</div>
          <label className="mt-3 block text-xs font-bold">{authChannel === "email" ? "Email address" : "Mobile number"}<input type={authChannel === "email" ? "email" : "tel"} value={authTarget} onChange={(event) => setAuthTarget(event.target.value)} className="mt-1 h-11 w-full rounded-xl border px-3 text-sm" placeholder={authChannel === "email" ? "you@example.com" : "Mobile number"}/></label>
          {otpSent ? <div className="mt-3 flex gap-2"><input aria-label="One-time password" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="h-11 min-w-0 flex-1 rounded-xl border px-3 text-center text-lg font-bold tracking-[.3em]" placeholder="6-digit OTP"/><button type="button" disabled={verifyOtp.isPending || otp.length !== 6} onClick={() => verifyOtp.mutate()} className="rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white disabled:opacity-50">{verifyOtp.isPending ? "Verifying…" : "Verify & join"}</button></div>
            : <button type="button" disabled={sendOtp.isPending || !authTarget.trim()} onClick={() => sendOtp.mutate()} className="mt-3 w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{sendOtp.isPending ? "Sending…" : "Send OTP and continue"}</button>}
        </div>
        <div className="rounded-2xl bg-amber-50 p-5"><p className="text-xs font-black uppercase tracking-wider text-amber-800">Preview only</p><h3 className="mt-2 font-heading text-xl font-black">See how a creator dashboard works</h3><p className="mt-2 text-sm text-amber-950/70">This preview uses sample numbers and does not represent your account or earnings.</p><button type="button" onClick={() => setDemoPreview((open) => !open)} className="mt-4 rounded-xl border border-amber-300 bg-white px-4 py-2.5 text-sm font-bold text-amber-950">{demoPreview ? "Close demo dashboard" : "Preview Live Creator Demo Dashboard →"}</button></div>
      </section>}
      {me && state.isLoading && <section className="rounded-2xl border bg-white p-6 text-sm text-slate-600">Preparing your creator account…</section>}
      {me && state.isError && <section role="alert" className="rounded-2xl bg-rose-50 p-5 text-sm text-rose-800"><p>Your creator account could not be loaded. No profile changes were made.</p>{state.error instanceof Error && <p className="mt-1 text-xs">{state.error.message}</p>}<button type="button" onClick={() => void state.refetch()} className="mt-3 rounded-lg border border-rose-300 px-3 py-2 font-bold">Retry</button></section>}
      {me && affiliate?.joined && profile && <>
        {canView("affiliate-analytics") && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[...cards, ["KapaCoins", kpis?.share_coins ?? 0]].map(([label, value]) => <div key={String(label)} className="rounded-2xl border bg-white p-5"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-2xl font-black">{value}</p></div>)}</div>}
        <nav className="flex gap-2 overflow-x-auto rounded-2xl border bg-white p-2" aria-label="Creator affiliate sections">{tabItems.map(([key, label]) => <button type="button" key={key} onClick={() => setTab(key)} className={`shrink-0 rounded-xl px-4 py-2.5 text-xs font-bold sm:text-sm ${tab === key ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{label}</button>)}</nav>
        {tab === "storefront" && <section className="space-y-4 rounded-3xl border bg-white p-5">
          <div className="flex flex-wrap items-center gap-3"><div className="grid size-14 place-items-center rounded-full bg-indigo-100 font-black text-indigo-800">{profile.name.slice(0, 1).toUpperCase()}</div><div className="min-w-0 flex-1"><h2 className="font-heading text-xl font-black">{profile.name}'s public page</h2><p className="text-sm text-slate-500">Creator ID: {profile.affiliate_code} · {profile.tier || "Rising Creator"}</p></div><a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white">Preview page <ArrowUpRight className="size-4"/></a></div>
          <p className="break-all rounded-xl bg-slate-50 p-3 text-sm">{publicUrl}</p><button type="button" onClick={() => void navigator.clipboard.writeText(publicUrl).then(() => toast.success("Public storefront link copied")).catch(() => toast.error("Could not copy the storefront link"))} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold"><Copy className="size-4"/>Copy My Bio Storefront Link</button>
          <div className="rounded-xl border border-dashed p-4"><p className="text-sm font-bold">Pinned offers ({pinned.length})</p><p className="mt-1 text-xs text-slate-500">Pick products in the Link Generator tab and switch on “Pin to my public page”.</p><div className="mt-3 flex flex-wrap gap-2">{pinned.map((id) => <span key={id} className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800">{products.data?.offers.find((offer) => offer.id === id)?.title || "Pinned deal"}</span>)}</div></div>
          <p className="text-xs text-slate-500">Social handles: {profile.instagram_handle || "Instagram not connected"} · {profile.youtube_url || "YouTube not connected"} · {profile.telegram_url || "Telegram not connected"}</p>
        </section>}
        {tab === "links" && canView("affiliate-links") && <section className="rounded-3xl border bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-heading text-xl font-black">Product &amp; Link Generator</h2><p className="text-sm text-slate-500">Generate unique tracked links for approved marketplace deals.</p></div><Link to="/offers" className="flex items-center gap-1 text-sm font-bold text-indigo-700">Browse deals <ArrowUpRight className="size-4"/></Link></div>
          {savedShareUrl && <p className="mt-3 break-all rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">Latest copied link: {savedShareUrl}</p>}
          <div className="mt-4 divide-y">{(products.data?.offers ?? []).map((deal) => <article key={deal.id} className="flex flex-wrap items-center gap-3 py-3">{deal.image_url && <img src={deal.image_url} alt="" loading="lazy" decoding="async" className="size-14 rounded-lg object-cover"/>}<div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{deal.title}</p><p className="text-xs text-slate-500">{deal.marketplace}{deal.offer_price != null ? ` · ₹${deal.offer_price}` : ""} · {affiliate.products?.find((row) => row.offer_id === deal.id)?.clicks ?? 0} clicks</p></div><label className="flex items-center gap-1 text-xs font-semibold"><input type="checkbox" checked={pinned.includes(deal.id)} disabled={pinOffer.isPending} onChange={() => pinOffer.mutate(deal.id)}/>Pin to my public page</label><button type="button" onClick={() => void copy(deal.id)} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-bold"><Copy className="size-3.5"/>Copy tracked link</button><button type="button" onClick={() => void shareWhatsApp(deal)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800"><MessageCircle className="size-3.5"/>WhatsApp</button><button type="button" onClick={() => void copy(deal.id).then(() => window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer"))} className="inline-flex items-center gap-1 rounded-lg bg-pink-50 px-3 py-2 text-xs font-bold text-pink-800"><Instagram className="size-3.5"/>Instagram</button></article>)}
            {!products.data?.offers.length && <p className="py-8 text-center text-sm text-slate-500">Approved products will appear here.</p>}</div>
        </section>}
        {tab === "analytics" && canView("affiliate-analytics") && <section className="space-y-4">
          <div className="rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-heading text-xl font-black"><BarChart3 className="size-5 text-indigo-600"/>Daily storefront views, clicks &amp; verified orders</h2><div className="mt-4 grid grid-cols-7 gap-2">{(affiliate.daily ?? []).map((day) => { const max = Math.max(1, ...(affiliate.daily ?? []).flatMap((item) => [item.views, item.clicks, item.conversions])); return <div key={day.date} className="flex min-h-28 flex-col items-center justify-end gap-1 rounded-xl bg-slate-50 p-2"><div className="flex h-16 w-full items-end justify-center gap-1"><span title={`${day.views} storefront views`} className="w-2 rounded-t bg-sky-400" style={{ height: `${Math.max(day.views ? 4 : 0, day.views / max * 100)}%` }}/><span title={`${day.clicks} clicks`} className="w-2 rounded-t bg-indigo-500" style={{ height: `${Math.max(day.clicks ? 4 : 0, day.clicks / max * 100)}%` }}/><span title={`${day.conversions} orders`} className="w-2 rounded-t bg-emerald-500" style={{ height: `${Math.max(day.conversions ? 4 : 0, day.conversions / max * 100)}%` }}/></div><span className="text-[10px] text-slate-500">{new Date(day.date).toLocaleDateString(undefined, { weekday: "short" })}</span></div>; })}</div><p className="mt-3 text-xs text-slate-500">Sky = public page views · Blue = tracked clicks · Green = seller-verified orders</p></div>
          <div className="grid gap-4 lg:grid-cols-[.7fr_1.3fr]"><div className="rounded-3xl border bg-white p-5"><h3 className="font-heading font-black">Traffic source attribution</h3>{(affiliate.attribution ?? []).map((row) => <div key={row.platform} className="mt-3 flex justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm"><span>{row.platform}</span><b>{row.clicks} clicks</b></div>)}</div><div className="overflow-hidden rounded-3xl border bg-white p-5"><h3 className="font-heading font-black">Referral order tracking</h3><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="text-slate-500"><tr><th className="p-2">Date</th><th className="p-2">Product</th><th className="p-2">Marketplace</th><th className="p-2">Status</th><th className="p-2">Commission</th></tr></thead><tbody className="divide-y">{(affiliate.referral_orders ?? []).map((row) => <tr key={row.id}><td className="p-2">{new Date(row.date).toLocaleDateString()}</td><td className="max-w-48 truncate p-2">{row.product}</td><td className="p-2">{row.marketplace || "—"}</td><td className="p-2 text-emerald-700">{row.status}</td><td className="p-2">₹{row.commission_inr.toFixed(2)}</td></tr>)}</tbody></table>{!affiliate.referral_orders?.length && <p className="py-6 text-sm text-slate-500">Verified orders appear here when sellers report them.</p>}</div></div></div>
        </section>}
        {tab === "payouts" && canView("affiliate-payouts") && <section className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-heading text-xl font-black"><Wallet className="size-5 text-emerald-600"/>UPI / Bank payout details</h2><p className="mt-1 text-xs text-slate-500">Bank account details are encrypted at rest. The server payout vault must be configured to save bank details.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><input value={handle} onChange={(event) => setHandle(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="Public creator handle"/><input value={upi} onChange={(event) => setUpi(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="UPI ID (name@bank)"/><input value={instagram} onChange={(event) => setInstagram(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="Instagram handle"/><input value={youtube} onChange={(event) => setYoutube(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="YouTube channel URL"/><input value={telegram} onChange={(event) => setTelegram(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="Telegram channel URL"/><input value={accountHolder} onChange={(event) => setAccountHolder(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="Account holder name"/><input value={bank} onChange={(event) => setBank(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="Bank name"/><input value={accountNumber} onChange={(event) => setAccountNumber(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="Bank account number"/><input value={ifsc} onChange={(event) => setIfsc(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="IFSC code"/><input value={pan} onChange={(event) => setPan(event.target.value)} className="h-10 rounded-xl border px-3 text-sm" placeholder="PAN (optional)"/><textarea value={bio} onChange={(event) => setBio(event.target.value)} className="min-h-20 rounded-xl border p-3 text-sm sm:col-span-2" placeholder="Short bio for your public creator page"/></div><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={saveProfile.isPending} onClick={() => saveProfile.mutate()} className="rounded-xl border px-4 py-3 text-sm font-bold">{saveProfile.isPending ? "Saving…" : "Save payout & social details"}</button>{canManagePayouts && <button type="button" disabled={payout.isPending || (kpis?.pending_commission_inr ?? 0) < creatorConfig.minimum_payout_inr} onClick={() => payout.mutate()} className="rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{payout.isPending ? "Requesting…" : `Withdraw earnings (min ₹${creatorConfig.minimum_payout_inr})`}</button>}</div></div>
          <div className="space-y-4"><div className="rounded-3xl border bg-white p-5"><h3 className="font-heading font-black">Payout history</h3><div className="mt-3 space-y-2">{(affiliate.payouts ?? []).map((item) => <p key={item.id} className="flex justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm"><span>₹{item.amount_inr.toFixed(2)} · {item.status}</span><span className="text-xs text-slate-500">{new Date(item.created_at).toLocaleDateString()}</span></p>)}{!affiliate.payouts?.length && <p className="text-sm text-slate-500">No payout requests yet.</p>}</div></div><div className="rounded-2xl bg-indigo-50 p-4 text-sm text-indigo-950"><Link2 className="mr-2 inline size-4"/>Commissions and payout balances are based on actual seller-verified order records. Social links are optional.</div></div>
        </section>}
      </>}
      {demoPreview && <section className="rounded-3xl border-2 border-dashed border-amber-300 bg-amber-50 p-5"><div className="flex items-start gap-2"><BarChart3 className="mt-1 size-5 text-amber-800"/><div><h2 className="font-heading text-lg font-black text-amber-950">Demo dashboard · sample data only</h2><p className="text-xs text-amber-900/70">These example metrics are not your personal data and are not payable earnings.</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{demoMetrics.map(([label, value]) => <div key={label} className="rounded-2xl bg-white p-4"><p className="text-xs font-semibold text-slate-500">{label} · demo</p><p className="mt-1 text-2xl font-black">{value}</p></div>)}</div><div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold text-amber-950"><span className="rounded-full bg-white px-3 py-2">Instagram Reels · 54% demo</span><span className="rounded-full bg-white px-3 py-2">YouTube Shorts · 28% demo</span><span className="rounded-full bg-white px-3 py-2">WhatsApp / Telegram · 18% demo</span><a href="https://www.instagram.com/" target="_blank" rel="noreferrer" className="rounded-full bg-white px-3 py-2">Instagram <ArrowUpRight className="inline size-3"/></a><a href="https://t.me/" target="_blank" rel="noreferrer" className="rounded-full bg-white px-3 py-2"><Send className="mr-1 inline size-3"/>Telegram</a></div></section>}
      {me && !affiliate?.joined && !state.isLoading && !state.isError && <section className="rounded-3xl border bg-white p-8 text-center"><h2 className="font-heading text-2xl font-black">Create your Creator ID</h2><p className="mt-2 text-sm text-slate-500">Your account is ready; create the creator profile to unlock tracked links and your public page.</p><button type="button" disabled={join.isPending} onClick={() => join.mutate()} className="mt-5 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-bold text-white disabled:opacity-50">{join.isPending ? "Creating…" : "Create my Creator ID"}</button></section>}
      <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span>Affiliate earnings are estimated until verified by the seller.</span><Link to="/offers" className="inline-flex items-center gap-1 font-bold text-indigo-700">Discover approved deals <ArrowUpRight className="size-3.5"/></Link></footer>
    </div>
  </main>;
}
