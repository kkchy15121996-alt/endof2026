import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Check, ExternalLink, Package, Phone, RotateCcw, Truck } from "lucide-react";
import { apiGet } from "@/lib/api";
import { inr } from "@/lib/checkout";
import type { OrderOut, TrackingOut } from "@/lib/types";
import { PageLoader } from "@/components/AppShell";
import { card } from "@/pages/Store";

export const PAY_LABEL: Record<string, string> = {
  pending: "Awaiting payment", awaiting_review: "Payment being verified", paid: "Paid", cod_pending: "Cash on Delivery",
  cod_collected: "COD collected", rejected: "Payment rejected", expired: "QR expired", failed: "Payment failed",
};
export const SHIP_LABEL: Record<string, string> = {
  order_confirmed: "Order confirmed", packed: "Packed", courier_assigned: "Courier assigned", out_for_delivery: "Out for delivery",
  delivered: "Delivered", rto: "Returned to origin", awaiting_payment: "Awaiting payment",
};
const tone = (s: string) => (["paid", "cod_collected", "delivered"].includes(s) ? "bg-emerald-100 text-emerald-800" : ["rejected", "failed", "rto", "expired"].includes(s) ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800");
export const Pill = ({ s, map, testId }: { s: string; map: Record<string, string>; testId?: string }) => (
  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone(s)}`} data-testid={testId}>{map[s] ?? s}</span>
);

export function MyOrders() {
  const { data, isLoading } = useQuery({ queryKey: ["store", "orders"], queryFn: () => apiGet<OrderOut[]>("/store/orders") });
  if (isLoading) return <PageLoader label="Loading your orders" />;
  return (
    <div className="space-y-6" data-testid="my-orders-page">
      <h1 className="font-heading text-4xl tracking-tight">My orders</h1>
      {!data?.length && <div className={`${card} p-8 text-center`} data-testid="orders-empty"><p>No orders yet.</p><Link to="/store" className="text-sky-700 underline">Visit the store</Link></div>}
      <div className="space-y-3">
        {data?.map((o) => (
          <div key={o.order_id} className={`${card} flex flex-wrap items-center gap-3 p-4`} data-testid={`order-row-${o.order_id}`}>
            <Link to={`/orders/${o.order_id}`} className="flex min-w-[250px] flex-1 flex-wrap items-center gap-4 transition-shadow hover:shadow-lg">
              <Package className="size-6 text-sky-700" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm font-semibold">{o.order_id}</p>
                <p className="truncate text-sm text-slate-500">{o.lines.map((l) => l.title).join(", ")}</p>
              </div>
              <Pill s={o.payment.status} map={PAY_LABEL} />
              <Pill s={o.shipping_status} map={SHIP_LABEL} />
              <span className="font-mono font-semibold">{inr(o.total)}</span>
            </Link>
            {["paid", "cod_collected"].includes(o.payment.status) && <a className="rounded-full border border-sky-200 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50" href={`/api/store/orders/${o.order_id}/invoice.pdf`} target="_blank" rel="noreferrer">Download GST bill</a>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function OrderTracking() {
  const { orderId = "" } = useParams();
  const { data: t, isLoading, isError } = useQuery({ queryKey: ["store", "tracking", orderId], queryFn: () => apiGet<TrackingOut>(`/store/orders/${orderId}/tracking`), refetchInterval: 10_000 });
  if (isLoading) return <PageLoader label="Loading tracking" />;
  if (isError || !t) return <div className={`${card} p-8 text-center`} data-testid="tracking-not-found">Order not found.</div>;
  return (
    <div className="space-y-6" data-testid="order-tracking-page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Order {t.order_id}</p>
          <h1 className="mt-2 font-heading text-4xl tracking-tight" data-testid="tracking-status">{SHIP_LABEL[t.status] ?? t.status}</h1>
        </div>
        <div className="flex items-center gap-2"><Pill s={t.payment.status} map={PAY_LABEL} testId="tracking-payment-status" />{t.payment.demo && <span className="rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-white" data-testid="tracking-demo-badge">DEMO</span>}</div>
      </div>
      {t.status === "rto" && <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" data-testid="tracking-rto">This parcel is returning to us. We'll contact you about a refund or re-delivery.</div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className={`${card} p-6`}>
          <ol className="relative space-y-6" data-testid="tracking-steps">
            {t.steps.map((s, i) => (
              <motion.li key={s.key} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }} className="flex items-start gap-4" data-testid={`tracking-step-${s.key}`}>
                <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-2 ${s.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 bg-white"} ${s.current ? "ring-4 ring-emerald-100" : ""}`}>
                  {s.done && <Check className="size-4" />}
                </span>
                <div><p className={`font-semibold ${s.done ? "text-slate-900" : "text-slate-400"}`}>{s.label}</p>{s.current && <p className="text-xs text-emerald-700">Current status</p>}</div>
              </motion.li>
            ))}
          </ol>
          <div className="mt-8 border-t border-slate-100 pt-5">
            <p className="mb-3 text-sm font-semibold text-slate-700">History</p>
            <ul className="space-y-2 text-sm" data-testid="tracking-timeline">
              {[...t.timeline].reverse().map((e, i) => <li key={i} className="flex gap-3"><span className="w-36 shrink-0 font-mono text-xs text-slate-400">{new Date(e.timestamp).toLocaleString("en-IN")}</span><span>{e.description}</span></li>)}
            </ul>
          </div>
        </section>
        <aside className="space-y-4">
          <div className={`${card} space-y-2 p-5 text-sm`} data-testid="tracking-courier">
            <p className="flex items-center gap-2 font-heading text-lg"><Truck className="size-5 text-sky-700" /> Courier</p>
            <p>{t.carrier_name || "Will be assigned once packed"}</p>
            {t.awb && <p>AWB: <span className="font-mono" data-testid="tracking-awb">{t.awb}</span></p>}
            {t.tracking_url && <a href={t.tracking_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-700 underline" data-testid="tracking-courier-link">Courier tracking <ExternalLink className="size-3" /></a>}
            {t.hyperlocal && t.rider_phone && <a href={`tel:${t.rider_phone}`} className="mt-2 flex items-center justify-center gap-2 rounded-full bg-emerald-600 py-2 font-semibold text-white" data-testid="tracking-call-rider"><Phone className="size-4" /> Call {t.rider_name || "rider"}</a>}
          </div>
          <div className={`${card} p-5 text-sm`} data-testid="tracking-items">
            <p className="mb-2 font-heading text-lg">Items</p>
            {t.lines.map((l) => <p key={l.ref_id} className="flex justify-between gap-2"><span>{l.title} × {l.qty}</span><span className="font-mono">{inr(l.amount)}</span></p>)}
            <p className="mt-2 flex justify-between border-t border-slate-100 pt-2 font-semibold"><span>Total</span><span className="font-mono">{inr(t.total)}</span></p>
          </div>
          {t.returns.enabled && (
            <div className={`${card} p-5 text-sm text-slate-600`} data-testid="tracking-returns">
              <p className="mb-1 flex items-center gap-2 font-heading text-lg text-slate-900"><RotateCcw className="size-4" /> Returns</p>
              Returns accepted within {t.returns.return_window_days} days of delivery{t.returns.accept_damaged_wrong_only ? " for damaged or wrong items only" : ""}.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
