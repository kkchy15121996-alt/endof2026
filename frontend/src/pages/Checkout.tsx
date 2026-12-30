import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Banknote, Coins, CreditCard, MapPin, QrCode, ShieldCheck } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { cart, useCart } from "@/lib/cart";
import { errDetail, inr, openRazorpay } from "@/lib/checkout";
import type { Address, OrderOut, PayMethodKey, PlaceOrderOut, QuoteIn, QuoteOut, UpiQr } from "@/lib/types";
import { useMe } from "@/hooks/useMe";
import { useSite } from "@/hooks/useSite";
import { Navigate } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UpiQrModal } from "@/components/UpiQrModal";
import { card } from "@/pages/Store";

const ICON: Record<PayMethodKey, typeof CreditCard> = { razorpay: CreditCard, upi_qr: QrCode, cod: Banknote };
const EMPTY: Address = { name: "", phone: "", line1: "", line2: "", city: "", state: "", pincode: "" };
const ADDR_KEY = "kr_last_address";

export default function Checkout() {
  const [params] = useSearchParams();
  const courseId = params.get("course") ?? "";
  const items = useCart();
  const { data: me, isLoading: meLoading } = useMe();
  const { data: site } = useSite();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [addr, setAddr] = useState<Address>(() => { try { return { ...EMPTY, ...(JSON.parse(localStorage.getItem(ADDR_KEY) ?? "{}") as Partial<Address>) }; } catch { return EMPTY; } });
  const [method, setMethod] = useState<PayMethodKey | null>(null);
  const [upi, setUpi] = useState<UpiQr | null>(null);
  const [demo, setDemo] = useState<OrderOut | null>(null);
  const [coinsToApply,setCoinsToApply]=useState(0);
  const [useCoins,setUseCoins]=useState(false);
  const wallet=useQuery({queryKey:["coins","wallet","checkout"],queryFn:()=>apiGet<{wallet:{balance:number};rules:{coin_to_inr_rate:number;max_coin_discount_pct:number}}>("/wallet"),enabled:!!me,staleTime:30_000});

  const base: QuoteIn = { items: courseId ? [] : items, course_id: courseId, state: addr.state, pincode: /^\d{6}$/.test(addr.pincode) ? addr.pincode : "", coins_to_apply: useCoins?coinsToApply:0 };
  const { data: q, error } = useQuery({
    queryKey: ["store", "quote", base],
    queryFn: () => apiPost<QuoteOut>("/store/quote", base as unknown as Record<string, unknown>),
    enabled: !!me && (!!courseId || items.length > 0),
    placeholderData: (prev) => prev,
  });
  const chosen = q?.methods.find((m) => m.key === method && m.available) ?? null;
  const total = q ? q.total + (chosen?.key === "cod" ? q.cod_fee : 0) : 0;
  const maxCoins=Math.min(wallet.data?.wallet.balance??0,Math.floor(((q?.subtotal??0)+(q?.gst_amount??0))*(wallet.data?.rules.max_coin_discount_pct??50)/100/(wallet.data?.rules.coin_to_inr_rate||1)));
  const set = (k: keyof Address) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setAddr((a) => ({ ...a, [k]: e.target.value }));
  const addrOk = addr.name.trim() && addr.phone.replace(/\D/g, "").length >= 10 && addr.line1.trim() && addr.city.trim() && addr.state && /^\d{6}$/.test(addr.pincode);

  async function done(order: OrderOut, msg: string) {
    toast.success(msg);
    if (!courseId) cart.clear();
    await qc.invalidateQueries();
    navigate(`/orders/${order.order_id}`);
  }

  const place = useMutation({
    mutationFn: () => apiPost<PlaceOrderOut>("/store/orders", { ...base, address: addr, payment_method: method } as unknown as Record<string, unknown>),
    onSuccess: async (r) => {
      localStorage.setItem(ADDR_KEY, JSON.stringify(addr));
      if (r.order.payment.method === "cod") return done(r.order, "Order placed — pay cash on delivery");
      if (r.upi) { setUpi(r.upi); return; }  // cart clears when the QR window closes
      if (r.demo) { setDemo(r.order); return; }
      if (r.razorpay) {
        const resp = await openRazorpay(r.razorpay, site?.brand_name ?? "KalamRobot", site?.primary_color ?? "#0284C7");
        if (!resp) { toast("Payment window closed — your order is saved in My Orders"); return; }
        try {
          const o = await apiPost<OrderOut>(`/store/orders/${r.order.order_id}/razorpay-verify`, resp);
          await done(o, "Payment successful — order confirmed");
        } catch (e) { toast.error(errDetail(e, "We could not confirm the payment yet")); }
      }
    },
    onError: (e) => toast.error(errDetail(e, "Could not place the order")),
  });
  const demoPay = useMutation({
    mutationFn: (id: string) => apiPost<OrderOut>(`/store/orders/${id}/demo-pay`),
    onSuccess: (o) => { setDemo(null); void done(o, "DEMO payment done — order confirmed (no real money moved)"); },
    onError: (e) => toast.error(errDetail(e)),
  });

  if (meLoading) return null;
  if (!me) return <Navigate to="/login" replace />;
  if (!courseId && !items.length) return (
    <div className={`${card} p-8 text-center`} data-testid="checkout-empty"><p className="font-heading text-2xl">Nothing to check out</p>
      <Link to="/store" className="mt-3 inline-block text-sky-700 underline">Browse the store</Link></div>
  );

  return (
    <div className="space-y-6" data-testid="checkout-page">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Checkout</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight">Where should we deliver?</h1>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <section className={`${card} p-6`} data-testid="checkout-address-form">
            <p className="mb-4 flex items-center gap-2 font-heading text-xl"><MapPin className="size-5 text-sky-700" /> Delivery address</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {([["name", "Full name"], ["phone", "Mobile number"], ["line1", "House / street"], ["line2", "Area / landmark (optional)"], ["city", "City"]] as [keyof Address, string][]).map(([k, l]) => (
                <div key={k} className={k === "line1" || k === "line2" ? "sm:col-span-2 space-y-1.5" : "space-y-1.5"}>
                  <Label htmlFor={`addr-${k}`}>{l}</Label>
                  <Input id={`addr-${k}`} value={addr[k]} onChange={set(k)} data-testid={`address-${k}-input`} inputMode={k === "phone" ? "tel" : undefined} />
                </div>
              ))}
              <div className="space-y-1.5">
                <Label htmlFor="addr-state">State</Label>
                <select id="addr-state" value={addr.state} onChange={set("state")} data-testid="address-state-select"
                  className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
                  <option value="">Choose state</option>
                  {(q?.states ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="addr-pincode">Pincode</Label>
                <Input id="addr-pincode" value={addr.pincode} maxLength={6} inputMode="numeric" onChange={(e) => setAddr((a) => ({ ...a, pincode: e.target.value.replace(/\D/g, "") }))} data-testid="address-pincode-input" />
              </div>
            </div>
            {q && !q.serviceable && <p className="mt-3 text-sm text-rose-600" data-testid="checkout-unserviceable">{q.serviceable_message}</p>}
          </section>

          <section className={`${card} p-6`} data-testid="checkout-payment-methods">
            <p className="mb-4 flex items-center gap-2 font-heading text-xl"><ShieldCheck className="size-5 text-emerald-600" /> Payment</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {q?.methods.map((m) => {
                const Icon = ICON[m.key];
                return (
                  <button key={m.key} disabled={!m.available} onClick={() => setMethod(m.key)} data-testid={`pay-method-${m.key}`} aria-pressed={method === m.key}
                    className={`rounded-xl border p-4 text-left transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45 ${method === m.key ? "border-sky-500 shadow-[0_0_0_3px_rgba(14,165,233,0.18)]" : "border-slate-200"}`}>
                    <Icon className="size-5 text-sky-700" />
                    <p className="mt-2 text-sm font-semibold">{m.label}</p>
                    {m.note && <p className={`mt-1 text-xs ${m.note.startsWith("DEMO") ? "font-semibold text-amber-600" : "text-slate-500"}`}>{m.note}</p>}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        <aside className={`${card} h-fit p-6 lg:sticky lg:top-24`} data-testid="checkout-summary">
          <p className="font-heading text-xl">Order summary</p>
          {error && <p className="mt-3 text-sm text-rose-600" data-testid="checkout-error">{errDetail(error)}</p>}
          <ul className="mt-3 space-y-2 text-sm">
            {q?.lines.map((l) => <li key={l.ref_id} className="flex justify-between gap-3"><span>{l.title} × {l.qty}</span><span className="font-mono">{inr(l.amount)}</span></li>)}
          </ul>
          <dl className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-sm">
            <div className="flex justify-between"><dt>Subtotal</dt><dd className="font-mono">{inr(q?.subtotal ?? 0)}</dd></div>
            {q && q.gst_amount > 0 && <div className="flex justify-between"><dt>GST</dt><dd className="font-mono">{inr(q.gst_amount)}</dd></div>}
            {!!q?.coin_discount && <div className="flex justify-between font-semibold text-emerald-700"><dt>KapaCoins discount ({Math.round(q.coin_discount/(wallet.data?.rules.coin_to_inr_rate||1))} coins)</dt><dd className="font-mono">−{inr(q.coin_discount)}</dd></div>}
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3"><label className="flex items-center gap-2 text-xs font-black text-amber-950"><input type="checkbox" checked={useCoins} onChange={e=>setUseCoins(e.target.checked)} disabled={!maxCoins}/><Coins className="size-4"/>Apply KapaCoins (1 Coin = ₹{wallet.data?.rules.coin_to_inr_rate??1})</label>{useCoins&&<div className="mt-2"><input aria-label="Coins to apply at checkout" type="range" min="0" max={maxCoins} value={Math.min(coinsToApply,maxCoins)} onChange={e=>setCoinsToApply(Number(e.target.value))} className="w-full accent-amber-600"/><div className="flex justify-between text-[10px] text-amber-900"><span>{Math.min(coinsToApply,maxCoins)} coins selected</span><span>Up to {maxCoins} available</span></div>{(q?.coin_discount??0)>0&&<p className="mt-1 text-xs font-bold text-emerald-800">Saving ₹{q?.coin_discount.toFixed(2)} with KapaCoins</p>}</div>}</div>
            <div className="flex justify-between"><dt>Delivery {addr.state ? "" : "(choose state)"}</dt><dd className="font-mono" data-testid="checkout-delivery-fee">{inr(q?.delivery_fee ?? 0)}</dd></div>
            {q && <p className="text-xs text-slate-400" data-testid="checkout-delivery-label">{q.delivery_label}</p>}
            {chosen?.key === "cod" && q && q.cod_fee > 0 && <div className="flex justify-between"><dt>COD fee</dt><dd className="font-mono">{inr(q.cod_fee)}</dd></div>}
            <div className="flex justify-between pt-2 text-base font-semibold"><dt>Total</dt><dd className="font-mono" data-testid="checkout-total">{inr(total)}</dd></div>
          </dl>
          <button data-testid="checkout-place-order-button" disabled={!q || !q.serviceable || !addrOk || !chosen || place.isPending} onClick={() => place.mutate()}
            className="mt-5 w-full rounded-full bg-sky-600 py-3 font-semibold text-white transition-[transform,background-color] hover:-translate-y-0.5 hover:bg-sky-700 disabled:opacity-50">
            {place.isPending ? "Placing order…" : chosen?.key === "cod" ? "Place COD order" : `Pay ${inr(total)}`}
          </button>
          {!addrOk && <p className="mt-2 text-center text-xs text-slate-400">Fill the address to continue</p>}
        </aside>
      </div>

      {upi && <UpiQrModal qr={upi} onClose={() => { if (!courseId) cart.clear(); setUpi(null); navigate(`/orders/${upi.order_id}`); }} />}
      <Dialog open={!!demo} onOpenChange={(o) => !o && setDemo(null)}>
        <DialogContent data-testid="demo-pay-dialog">
          <DialogHeader>
            <DialogTitle>Razorpay · DEMO checkout</DialogTitle>
            <DialogDescription>The store is on the dummy test key. This simulates a successful payment — no real money moves.</DialogDescription>
          </DialogHeader>
          <p className="font-mono text-3xl font-bold">{inr(demo?.total ?? 0)}</p>
          <button data-testid="demo-pay-confirm-button" disabled={demoPay.isPending} onClick={() => demo && demoPay.mutate(demo.order_id)}
            className="w-full rounded-full bg-amber-500 py-3 font-semibold text-white hover:bg-amber-600">{demoPay.isPending ? "Paying…" : "Pay (DEMO)"}</button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
