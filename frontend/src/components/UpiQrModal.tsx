import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Clock, RefreshCw, Smartphone } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { errDetail, inr } from "@/lib/checkout";
import type { OrderOut, UpiQr } from "@/lib/types";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

function useCountdown(expiresAt: number) {
  const [left, setLeft] = useState(() => Math.max(0, Math.round(expiresAt - Date.now() / 1000)));
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.round(expiresAt - Date.now() / 1000))), 1000);
    return () => clearInterval(t);
  }, [expiresAt]);
  return left;
}

/** Dynamic UPI QR to the merchant VPA: polls the order, accepts the 12-digit UTR, regenerates on expiry. */
export function UpiQrModal({ qr: initial, onClose }: { qr: UpiQr; onClose: () => void }) {
  const [qr, setQr] = useState(initial);
  const [utr, setUtr] = useState("");
  const left = useCountdown(qr.expires_at);
  const { data: order } = useQuery({
    queryKey: ["store", "order", qr.order_id],
    queryFn: () => apiGet<OrderOut>(`/store/orders/${qr.order_id}`),
    refetchInterval: (q) => (["paid", "rejected"].includes(q.state.data?.payment.status ?? "") ? false : 3000),
  });
  const status = order?.payment.status ?? "pending";
  const submit = useMutation({
    mutationFn: () => apiPost<OrderOut>(`/store/orders/${qr.order_id}/utr`, { utr: utr.trim() }),
    onSuccess: () => toast.success("UTR received — we'll confirm your payment shortly"),
    onError: (e) => toast.error(errDetail(e, "Could not submit the UTR")),
  });
  const regen = useMutation({
    mutationFn: () => apiPost<UpiQr>(`/store/orders/${qr.order_id}/upi`),
    onSuccess: (d) => setQr(d),
    onError: (e) => toast.error(errDetail(e)),
  });
  const expired = status === "expired" || (status === "pending" && left === 0);
  const mm = String(Math.floor(left / 60)).padStart(2, "0"), ss = String(left % 60).padStart(2, "0");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md" data-testid="upi-qr-modal">
        <DialogHeader>
          <DialogTitle className="font-heading text-2xl">Scan & pay {inr(qr.amount)}</DialogTitle>
          <DialogDescription>Order {qr.order_id} · to {qr.merchant_name}</DialogDescription>
        </DialogHeader>
        {status === "paid" ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center" data-testid="upi-paid">
            <CheckCircle2 className="size-14 animate-[pop_0.4s_ease-out] text-emerald-600" />
            <p className="font-heading text-xl">Payment received</p>
            <Link to={`/orders/${qr.order_id}`} onClick={onClose} className="rounded-full bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white" data-testid="upi-track-order">Track my order</Link>
          </div>
        ) : status === "awaiting_review" ? (
          <div className="space-y-3 py-4 text-center" data-testid="upi-awaiting">
            <Clock className="mx-auto size-12 text-amber-500" />
            <p className="font-heading text-xl">Checking your payment</p>
            <p className="text-sm text-slate-500">UTR {order?.payment.customer_utr} is with our team. Your order moves ahead as soon as it is confirmed.</p>
            <Link to={`/orders/${qr.order_id}`} onClick={onClose} className="inline-block rounded-full bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white" data-testid="upi-view-order">View order</Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="relative mx-auto w-fit">
              {!expired && <span className="absolute inset-0 animate-ping rounded-2xl bg-sky-200/40" />}
              <img src={qr.qr_png} alt="UPI QR code" className={`relative size-56 rounded-2xl border border-slate-200 bg-white p-2 ${expired ? "opacity-20 blur-[2px]" : ""}`} data-testid="upi-qr-image" />
            </div>
            <p className="text-center font-mono text-sm" data-testid="upi-vpa">{qr.vpa}</p>
            {expired ? (
              <button onClick={() => regen.mutate()} disabled={regen.isPending} data-testid="upi-regenerate" className="mx-auto flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2 text-sm font-semibold text-white"><RefreshCw className="size-4" /> New QR code</button>
            ) : (
              <p className="text-center text-sm text-slate-500" data-testid="upi-countdown">QR valid for <span className="font-mono font-semibold text-slate-900">{mm}:{ss}</span></p>
            )}
            <div className="grid grid-cols-3 gap-2 sm:hidden">
              {Object.entries(qr.deep_links).map(([k, href]) => (
                <a key={k} href={href} className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 py-2 text-xs font-semibold capitalize" data-testid={`upi-app-${k}`}><Smartphone className="size-3" />{k === "gpay" ? "GPay" : k}</a>
              ))}
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-700">Paid already? Enter the 12-digit UTR / reference from your UPI app</p>
              <div className="mt-2 flex gap-2">
                <Input value={utr} inputMode="numeric" maxLength={12} placeholder="e.g. 412345678901" onChange={(e) => setUtr(e.target.value.replace(/\D/g, ""))} data-testid="upi-utr-input" />
                <button onClick={() => submit.mutate()} disabled={utr.length !== 12 || submit.isPending} data-testid="upi-utr-submit" className="shrink-0 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white disabled:opacity-50">I've paid</button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
