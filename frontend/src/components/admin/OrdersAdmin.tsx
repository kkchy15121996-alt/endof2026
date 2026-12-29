import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiGet, apiPost } from "@/lib/api";
import { errDetail, inr } from "@/lib/checkout";
import type { CarrierCatalogue, OrderOut } from "@/lib/types";
import { PAY_LABEL, Pill, SHIP_LABEL } from "@/pages/Orders";
import { Input } from "@/components/ui/input";
import { panel } from "@/components/admin/kit";
import { useMe } from "@/hooks/useMe";

const NEXT = ["order_confirmed", "packed", "courier_assigned", "out_for_delivery", "delivered", "rto"];

function OrderRow({ o, carriers, canEdit, canExport }: { o: OrderOut; carriers: CarrierCatalogue["carriers"]; canEdit: boolean; canExport: boolean }) {
  const qc = useQueryClient();
  const idx = NEXT.indexOf(o.shipping_status);
  const [status, setStatus] = useState(NEXT[Math.min(idx + 1, 4)] ?? "packed");
  const [carrier, setCarrier] = useState(o.carrier);
  const [awb, setAwb] = useState(o.awb);
  const ship = useMutation({
    mutationFn: () => apiPost<OrderOut>(`/admin/orders/${o.order_id}/shipping-status`, { status, carrier, awb }),
    onSuccess: () => { toast.success(`Order ${o.order_id}: ${SHIP_LABEL[status]}`); void qc.invalidateQueries(); },
    onError: (e) => toast.error(errDetail(e)),
  });
  const cod = useMutation({ mutationFn: () => apiPost<OrderOut>(`/admin/orders/${o.order_id}/cod-collected`), onSuccess: () => { toast.success("COD marked collected"); void qc.invalidateQueries(); } });
  const payable = ["paid", "cod_pending", "cod_collected"].includes(o.payment.status);
  return (
    <div className="rounded-xl border border-slate-200 p-4" data-testid={`admin-order-${o.order_id}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Link to={`/orders/${o.order_id}`} className="font-mono text-sm font-semibold text-sky-700 hover:underline">{o.order_id}</Link>
        <span className="text-sm">{o.customer_name} · {o.address.city}, {o.address.state} {o.address.pincode}</span>
        <span className="flex-1" />
        <Pill s={o.payment.status} map={PAY_LABEL} testId={`admin-order-${o.order_id}-payment`} />
        {o.payment.demo && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">DEMO</span>}
        <span className="text-xs uppercase text-slate-400">{o.payment.method.replace("_", " ")}</span>
        <Pill s={o.shipping_status} map={SHIP_LABEL} testId={`admin-order-${o.order_id}-shipping`} />
        <span className="font-mono font-semibold">{inr(o.total)}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">{o.lines.map((l) => `${l.title} × ${l.qty}`).join(" · ")} · {o.address.phone}</p>
      {canExport && ["paid", "cod_collected"].includes(o.payment.status) && <a className="mt-2 inline-flex text-xs font-semibold text-sky-700 underline" href={`/api/admin/orders/${o.order_id}/invoice.pdf`} target="_blank" rel="noreferrer">Download GST invoice PDF</a>}
      {payable && canEdit ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value)} data-testid={`admin-order-${o.order_id}-status-select`} className="h-8 rounded-md border border-slate-200 px-2 text-sm">
            {NEXT.map((s) => <option key={s} value={s}>{SHIP_LABEL[s]}</option>)}
          </select>
          <select value={carrier} onChange={(e) => setCarrier(e.target.value)} data-testid={`admin-order-${o.order_id}-carrier-select`} className="h-8 rounded-md border border-slate-200 px-2 text-sm">
            <option value="">Courier…</option>
            {carriers.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
          <Input value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="AWB / tracking no." className="h-8 w-44 font-mono text-xs" data-testid={`admin-order-${o.order_id}-awb`} />
          <button type="button" onClick={() => ship.mutate()} disabled={ship.isPending} data-testid={`admin-order-${o.order_id}-update`} className="rounded-full bg-slate-900 px-4 py-1 text-xs font-semibold text-white">Update status</button>
          {o.payment.status === "cod_pending" && <button type="button" onClick={() => cod.mutate()} data-testid={`admin-order-${o.order_id}-cod-collected`} className="rounded-full border border-emerald-400 px-3 py-1 text-xs font-semibold text-emerald-700">Cash collected</button>}
        </div>
      ) : payable ? <p className="mt-2 text-xs text-slate-500">Order is ready for fulfilment.</p> : <p className="mt-2 text-xs text-amber-700">Waiting for payment — ships after it's confirmed{o.payment.method === "upi_qr" ? " (see Payments → Payments to confirm)" : ""}.</p>}
    </div>
  );
}

export function OrdersAdmin() {
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  const canEdit = me?.role === "admin" || Boolean(access?.permissions?.orders?.can_edit);
  const canExport = me?.role === "admin" || Boolean(access?.permissions?.gst?.can_export_bills);
  const { data } = useQuery({ queryKey: ["admin", "orders"], queryFn: () => apiGet<OrderOut[]>("/admin/orders"), refetchInterval: 15_000 });
  const { data: cat } = useQuery({ queryKey: ["admin", "shipping", "catalogue"], queryFn: () => apiGet<CarrierCatalogue>("/admin/shipping/catalogue"), staleTime: Infinity });
  const [filter, setFilter] = useState("all");
  const rows = (data ?? []).filter((o) => filter === "all" || (filter === "to_ship" ? ["paid", "cod_pending"].includes(o.payment.status) && !["delivered", "rto"].includes(o.shipping_status) : o.payment.status === filter));
  return (
    <div className={`${panel} space-y-4`} data-testid="orders-admin">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 font-heading text-xl">Orders & deliveries</p>
        {[["all", "All"], ["to_ship", "To ship"], ["pending", "Unpaid"], ["awaiting_review", "UTR to check"]].map(([v, l]) => (
          <button key={v} type="button" onClick={() => setFilter(v)} data-testid={`orders-filter-${v}`} className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === v ? "bg-slate-900 text-white" : "border border-slate-200"}`}>{l}</button>
        ))}
      </div>
      {!rows.length ? <p className="text-sm text-slate-400" data-testid="orders-admin-empty">No orders here yet.</p> : rows.map((o) => <OrderRow key={o.order_id} o={o} carriers={cat?.carriers ?? []} canEdit={canEdit} canExport={canExport} />)}
    </div>
  );
}
