import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Search, Truck } from "lucide-react";
import { toast } from "sonner";
import { apiGet } from "@/lib/api";

type TrackedOrder = {
  order_id: string;
  status: string;
  created_at: string | null;
  quantity: number;
  total: number;
};

export default function PrintOrderTrack() {
  const [orderId, setOrderId] = useState("");
  const [phone, setPhone] = useState("");
  const lookup = useMutation({
    mutationFn: () => apiGet<TrackedOrder>(`/print/orders/track?order_id=${encodeURIComponent(orderId.trim())}&phone=${encodeURIComponent(phone.trim())}`),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not find that print order"),
  });

  return <main className="mx-auto max-w-2xl space-y-5 px-4 py-10">
    <header className="rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-emerald-900 p-7 text-white">
      <p className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-emerald-200"><Truck className="size-4"/>Print & Publish</p>
      <h1 className="mt-3 font-heading text-3xl font-black">Track print order</h1>
      <p className="mt-2 text-sm text-white/70">Enter your order ID and the phone number used when placing the request.</p>
    </header>
    <form className="space-y-4 rounded-3xl border bg-white p-6 shadow-sm" onSubmit={(event) => { event.preventDefault(); lookup.mutate(); }}>
      <label className="block text-xs font-bold">Order ID<input required className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" value={orderId} onChange={(event) => setOrderId(event.target.value)} placeholder="KGPRINT-YYMMDD-XXXXXXXX"/></label>
      <label className="block text-xs font-bold">Phone number<input required inputMode="tel" className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone used for the order"/></label>
      <button type="submit" disabled={lookup.isPending} className="inline-flex h-11 items-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-black text-white disabled:opacity-60"><Search className="size-4"/>{lookup.isPending ? "Checking…" : "Track order"}</button>
      {lookup.isError && <p role="alert" className="text-sm text-rose-700">Order not found. Check the ID and phone number and try again.</p>}
      {lookup.data && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
        <p className="font-black text-emerald-950">{lookup.data.order_id} · {lookup.data.status.replaceAll("_", " ")}</p>
        <p className="mt-1 text-sm text-slate-700">{lookup.data.quantity} copies · ₹{lookup.data.total.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
        {lookup.data.created_at && <p className="mt-1 text-xs text-slate-500">Placed {new Date(lookup.data.created_at).toLocaleString("en-IN")}</p>}
      </div>}
    </form>
  </main>;
}
