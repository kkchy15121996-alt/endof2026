import { useQuery } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { BillingConfig } from "@/lib/types";

// Admin-only readout of the Razorpay setup. Keys are entered in Admin → Payments → Razorpay keys (Test + Live boxes).
export function PaymentStatus() {
  const { data, isError } = useQuery({ queryKey: ["billing", "config"], queryFn: () => apiGet<BillingConfig>("/billing/config") });
  const webhookUrl = `${window.location.origin}/api/razorpay/webhook`;
  const tone = !data?.enabled ? "border-amber-300 bg-amber-50" : data.mode === "live" ? "border-emerald-300 bg-emerald-50" : "border-sky-300 bg-sky-50";
  return (
    <div className={`mb-6 flex flex-col gap-3 rounded-2xl border p-5 sm:flex-row sm:items-start ${tone}`} data-testid="payment-status">
      <CreditCard className="size-6 shrink-0 text-slate-700" />
      <div className="space-y-1 text-sm text-slate-700">
        <p className="font-semibold text-slate-900" data-testid="payment-status-mode">
          {isError ? "Payment status unavailable" : !data ? "Checking payments…" : !data.enabled ? "Razorpay is off or the active mode has no keys — add them in Admin → Payments"
            : data.demo ? "Razorpay DEMO mode (dummy test key) — purchases are simulated, no real money" : data.mode === "live" ? "Razorpay LIVE mode — real money is collected" : "Razorpay TEST mode — no real money moves"}
        </p>
        {data?.enabled && <p data-testid="payment-status-key">Key ID: <span className="font-mono">{data.key_id}</span></p>}
        <p data-testid="payment-status-webhook">Webhook {data?.webhook ? "secret is set" : "secret not set (optional)"} · URL to register in Razorpay: <span className="break-all font-mono">{webhookUrl}</span></p>
      </div>
    </div>
  );
}
