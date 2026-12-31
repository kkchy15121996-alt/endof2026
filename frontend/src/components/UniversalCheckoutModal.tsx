import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins, CreditCard, LockKeyhole } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiGet } from "@/lib/api";
import { buyTeacherBatch, inr } from "@/lib/checkout";
import { useMe } from "@/hooks/useMe";
import { useSite } from "@/hooks/useSite";

type Batch = { id: string; title: string; offer_price: number; mrp?: number; coin_discount_allowed?: boolean };
type Wallet = { wallet: { balance: number }; rules: { coin_to_inr_rate: number; max_coin_discount_pct: number } };

export default function UniversalCheckoutModal({ batch, onClose }: { batch: Batch | null; onClose: () => void }) {
  const { data: me } = useMe();
  const { data: site } = useSite();
  const queryClient = useQueryClient();
  const [coinsToApply, setCoinsToApply] = useState(0);
  const wallet = useQuery({
    queryKey: ["coins", "wallet", "batch-checkout"],
    queryFn: () => apiGet<Wallet>("/wallet"),
    enabled: !!batch && !!me,
    staleTime: 15000,
  });
  const rate = Math.max(0.01, wallet.data?.rules.coin_to_inr_rate ?? 1);
  const maxDiscountPct = Math.max(0, Math.min(100, wallet.data?.rules.max_coin_discount_pct ?? 50));
  const maxCoins = batch?.coin_discount_allowed === false ? 0 : Math.min(wallet.data?.wallet.balance ?? 0, Math.floor(((batch?.offer_price ?? 0) * maxDiscountPct / 100) / rate));
  const selectedCoins = Math.min(coinsToApply, maxCoins);
  const discount = useMemo(() => Math.min(batch?.offer_price ?? 0, selectedCoins * rate), [batch?.offer_price, rate, selectedCoins]);
  const total = Math.max(0, (batch?.offer_price ?? 0) - discount);
  const enroll = useMutation({
    mutationFn: () => batch ? buyTeacherBatch(batch, queryClient, site?.brand_name ?? "KapaGlobal", site?.primary_color ?? "#4F46E5", selectedCoins) : Promise.resolve(false),
    onSuccess: (enrolled) => { if (enrolled) onClose(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not complete enrollment"),
  });
  return <Dialog open={!!batch} onOpenChange={(open) => { if (!open && !enroll.isPending) onClose(); }}>
    <DialogContent className="max-w-lg" data-testid="batch-checkout-modal">
      <DialogHeader><DialogTitle>Enroll in {batch?.title ?? "course"}</DialogTitle><DialogDescription>Secure on-site checkout. Your course access unlocks after the payment is verified.</DialogDescription></DialogHeader>
      {batch && <div className="space-y-4">
        {!me && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm"><p className="font-bold text-amber-950">Sign in to enroll and access this course later.</p><Link to="/login" onClick={onClose} className="mt-2 inline-flex rounded-full bg-slate-950 px-4 py-2 text-xs font-bold text-white">Sign in / create account</Link></div>}
        <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-4"><div><p className="text-xs font-semibold text-slate-500">Course fee</p><p className="text-lg font-black">{batch.mrp && batch.mrp > batch.offer_price && <span className="mr-2 text-sm font-medium text-slate-400 line-through">{inr(batch.mrp)}</span>}{inr(batch.offer_price)}</p></div><span className="grid size-11 place-items-center rounded-xl bg-indigo-100 text-indigo-700"><CreditCard className="size-5"/></span></div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <label className="flex items-center gap-2 text-sm font-bold text-amber-950"><input type="checkbox" checked={selectedCoins > 0} disabled={!me || maxCoins <= 0} onChange={(event) => setCoinsToApply(event.target.checked ? maxCoins : 0)}/><Coins className="size-4"/>Use KapaCoins · 1 Coin = ₹{rate}</label>
          {selectedCoins > 0 && <div className="mt-3"><input aria-label="KapaCoins to apply" type="range" min="0" max={maxCoins} value={selectedCoins} onChange={(event) => setCoinsToApply(Number(event.target.value))} className="w-full accent-amber-600"/><div className="flex justify-between text-xs text-amber-900"><span>{selectedCoins} coins · saves {inr(discount)}</span><span>{wallet.data?.wallet.balance ?? 0} available</span></div></div>}
          {batch.coin_discount_allowed === false && <p className="mt-2 text-xs text-amber-900">KapaCoins are disabled for this batch.</p>}
          {me && !maxCoins && batch.coin_discount_allowed !== false && <p className="mt-2 text-xs text-amber-900">Your wallet has no coins available to apply.</p>}
        </div>
        <div className="flex items-center justify-between border-t pt-3"><span className="font-semibold">Pay online</span><span className="font-heading text-2xl font-black">{inr(total)}</span></div>
        <button type="button" disabled={!me || enroll.isPending || wallet.isLoading} onClick={() => enroll.mutate()} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-indigo-600 py-3 font-bold text-white disabled:opacity-50"><LockKeyhole className="size-4"/>{enroll.isPending ? "Securing your enrollment…" : total === 0 ? "Enroll with KapaCoins" : `Pay ${inr(total)} with Razorpay`}</button>
      </div>}
    </DialogContent>
  </Dialog>;
}
