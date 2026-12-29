import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FlaskConical, KeyRound, Rocket, Send, Trash2 } from "lucide-react";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { errDetail, inr } from "@/lib/checkout";
import type { ConfirmRow, GatewaySettings, PaymentCallback, PaymentSettings, PendingSummary, RazorpaySettings, TestResult } from "@/lib/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { CopyBox, StatusPill, Stat, TextField, Toggle, panel, randomSecret } from "@/components/admin/kit";

const DEMO_KEY = { test_key_id: "rzp_test_DEMO00000000", test_key_secret: "demo_secret_not_real" };
type Def = [key: string, label: string, secret?: boolean];
const OTHER_INDIA: { key: string; name: string; blurb: string; fields: Def[] }[] = [
  { key: "cashfree", name: "Cashfree", blurb: "Cards, UPI, netbanking, EMI", fields: [["app_id", "App ID"], ["secret_key", "Secret key", true], ["webhook_secret", "Webhook secret", true]] },
  { key: "phonepe", name: "PhonePe PG", blurb: "PhonePe payment gateway", fields: [["merchant_id", "Merchant ID"], ["client_id", "Client ID"], ["client_secret", "Client secret", true], ["salt_key", "Salt key", true], ["salt_index", "Salt index"]] },
  { key: "paytm", name: "Paytm PG", blurb: "Paytm wallet, UPI, cards", fields: [["mid", "MID"], ["merchant_key", "Merchant key", true], ["website_name", "Website name"], ["industry_type", "Industry type"]] },
  { key: "payu", name: "PayU", blurb: "PayU India", fields: [["merchant_key", "Merchant key"], ["merchant_salt", "Merchant salt", true]] },
  { key: "zoho", name: "Zoho Payments", blurb: "Zoho Payments (OAuth refresh token)", fields: [["account_id", "Account ID"], ["client_id", "Client ID"], ["client_secret", "Client secret", true], ["refresh_token", "Refresh token", true]] },
];
const INTL: { key: string; name: string; blurb: string; fields: Def[] }[] = [
  { key: "stripe", name: "Stripe", blurb: "International cards", fields: [["publishable_key", "Publishable key"], ["secret_key", "Secret key", true], ["webhook_secret", "Webhook secret", true], ["settlement_currency", "Settlement currency"]] },
  { key: "paypal", name: "PayPal", blurb: "PayPal checkout", fields: [["client_id", "Client ID"], ["client_secret", "Client secret", true]] },
];

function useTest() {
  return useMutation({
    mutationFn: (b: { provider: string; mode?: string; credentials: Record<string, unknown> }) => apiPost<TestResult>("/admin/payments/test-connection", b),
    onSuccess: (r) => (r.success ? toast.success(r.message) : toast.error(r.message)),
    onError: (e) => toast.error(errDetail(e)),
  });
}

function RazorpayKeys({ rz, set, saved }: { rz: RazorpaySettings; set: (p: Partial<RazorpaySettings>) => void; saved: RazorpaySettings }) {
  const test = useTest();
  const qc = useQueryClient();
  const run = (mode: "test" | "live") => test.mutate({ provider: "razorpay", mode, credentials: { ...rz } as unknown as Record<string, unknown> }, { onSettled: () => void qc.invalidateQueries({ queryKey: ["admin", "payments"] }) });
  const box = (mode: "test" | "live") => {
    const isTest = mode === "test";
    const active = rz.mode === mode;
    const demo = isTest && (!rz.test_key_id || rz.test_key_id.toLowerCase().startsWith("rzp_test_demo"));
    return (
      <div className={`rounded-2xl border-2 p-5 transition-[border-color,box-shadow] ${active ? (isTest ? "border-amber-400 shadow-[0_0_0_4px_rgba(251,191,36,0.15)]" : "border-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.15)]") : "border-slate-200"}`} data-testid={`razorpay-${mode}-box`}>
        <div className="mb-4 flex items-center gap-2">
          {isTest ? <FlaskConical className="size-5 text-amber-600" /> : <Rocket className="size-5 text-emerald-600" />}
          <p className="flex-1 font-heading text-lg">{isTest ? "Test / Demo key" : "Live / Production key"}</p>
          <StatusPill status={saved[`status_${mode}`]} testId={`razorpay-${mode}-status`} />
          {active && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold uppercase text-white" data-testid={`razorpay-${mode}-active`}>Active</span>}
        </div>
        <div className="space-y-3">
          <TextField label="Key ID" value={rz[`${mode}_key_id`]} placeholder={`rzp_${mode}_xxxxxxxxxxxx`} onChange={(v) => set({ [`${mode}_key_id`]: v.trim() })} testId={`razorpay-${mode}-key-id`} />
          <TextField label="Key Secret" secret value={rz[`${mode}_key_secret`]} onChange={(v) => set({ [`${mode}_key_secret`]: v.trim() })} testId={`razorpay-${mode}-key-secret`}
            hint="Shown masked after saving. Leave as-is to keep the saved secret." />
        </div>
        {demo && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="razorpay-demo-note">Dummy test key — checkout runs as a DEMO payment, no real money moves.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => run(mode)} disabled={test.isPending} data-testid={`razorpay-${mode}-test-button`} className="rounded-full border border-slate-300 px-4 py-1.5 text-sm font-semibold hover:bg-slate-50">Test connection</button>
          {isTest && <button type="button" onClick={() => set(DEMO_KEY)} data-testid="razorpay-use-demo-key" className="rounded-full border border-amber-300 px-4 py-1.5 text-sm font-semibold text-amber-700 hover:bg-amber-50">Use dummy demo key</button>}
          {!active && <button type="button" onClick={() => set({ mode })} data-testid={`razorpay-${mode}-activate`} className="rounded-full bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white">Use {mode} mode</button>}
        </div>
      </div>
    );
  };
  return (
    <div className="space-y-5">
      <div className={`${panel} flex flex-wrap items-center gap-4`}>
        <KeyRound className="size-6 text-sky-700" />
        <div className="flex-1">
          <p className="font-heading text-xl">Razorpay — card, UPI, netbanking</p>
          <p className="text-sm text-slate-500">Students pay for courses, books and kits. Switch between the Test key and your Live production key any time.</p>
        </div>
        <Toggle checked={rz.enabled} onChange={(v) => set({ enabled: v })} label="Enabled" testId="razorpay-enabled-toggle" />
      </div>
      <div className="flex gap-2 rounded-full bg-slate-100 p-1 sm:w-fit" data-testid="razorpay-mode-switch">
        {(["test", "live"] as const).map((m) => (
          <button key={m} type="button" onClick={() => set({ mode: m })} data-testid={`razorpay-mode-${m}`}
            className={`flex-1 rounded-full px-5 py-2 text-sm font-semibold transition-colors sm:flex-none ${rz.mode === m ? (m === "live" ? "bg-emerald-600 text-white" : "bg-amber-500 text-white") : "text-slate-600"}`}>
            {m === "test" ? "Test mode (demo)" : "Live mode (real money)"}
          </button>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">{box("test")}{box("live")}</div>
      <div className={`${panel} grid gap-4 md:grid-cols-2`}>
        <CopyBox label="Webhook URL (Razorpay Dashboard → Webhooks)" value={`${window.location.origin}/api/razorpay/webhook`} testId="razorpay-webhook-url" />
        <TextField label="Webhook secret (optional)" secret value={rz.webhook_secret} onChange={(v) => set({ webhook_secret: v.trim() })} testId="razorpay-webhook-secret"
          hint="Events: payment.captured, order.paid, payment.failed, subscription.*" />
      </div>
    </div>
  );
}

function GatewayCard({ def, value, set }: { def: (typeof OTHER_INDIA)[number]; value: GatewaySettings; set: (p: GatewaySettings) => void }) {
  const test = useTest();
  return (
    <div className={panel} data-testid={`gateway-${def.key}`}>
      <div className="mb-4 flex items-center gap-3">
        <div className="flex-1"><p className="font-heading text-lg">{def.name}</p><p className="text-xs text-slate-500">{def.blurb}</p></div>
        <StatusPill status={String(value.status ?? "")} testId={`gateway-${def.key}-status`} />
        <Toggle checked={Boolean(value.enabled)} onChange={(v) => set({ enabled: v })} label="" testId={`gateway-${def.key}-toggle`} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {def.fields.map(([k, l, s]) => <TextField key={k} label={l} secret={s} value={String(value[k] ?? "")} onChange={(v) => set({ [k]: v })} testId={`gateway-${def.key}-${k}`} />)}
      </div>
      <button type="button" onClick={() => test.mutate({ provider: def.key, credentials: value })} disabled={test.isPending} data-testid={`gateway-${def.key}-test`} className="mt-4 rounded-full border border-slate-300 px-4 py-1.5 text-sm font-semibold hover:bg-slate-50">Test connection</button>
    </div>
  );
}

function CallbackLog() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin", "payments", "callbacks"], queryFn: () => apiGet<PaymentCallback[]>("/admin/payments/webhook-events"), refetchInterval: 5000 });
  const send = useMutation({ mutationFn: () => apiPost<PaymentCallback>("/admin/payments/webhook-events/test", {}), onSuccess: (e) => { toast(`Test callback: ${e.result}`); void qc.invalidateQueries({ queryKey: ["admin", "payments"] }); }, onError: (e) => toast.error(errDetail(e)) });
  const clear = useMutation({ mutationFn: () => apiDelete("/admin/payments/webhook-events"), onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "payments", "callbacks"] }) });
  return (
    <div className={panel} data-testid="upi-callback-log">
      <div className="mb-3 flex items-center gap-2">
        <p className="flex-1 font-heading text-lg">Received bank callbacks</p>
        <button type="button" onClick={() => send.mutate()} data-testid="upi-send-test-callback" className="flex items-center gap-1 rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold"><Send className="size-3" /> Send test callback</button>
        <button type="button" onClick={() => clear.mutate()} data-testid="upi-clear-callbacks" className="flex items-center gap-1 rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold"><Trash2 className="size-3" /> Clear</button>
      </div>
      {!data?.length ? <p className="text-sm text-slate-400">No callbacks yet.</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {data.map((e) => <li key={e.id} className="flex flex-wrap gap-3 py-2"><span className="font-mono text-xs text-slate-400">{new Date(e.received_at).toLocaleString("en-IN")}</span><span className="font-mono">{e.order_id}</span><StatusPill status={e.result === "settled" ? "connected" : e.result === "duplicate" ? "unverified" : "error"} /><span className="text-xs text-slate-500">{e.result} · sig {e.signature_status} · {e.source}</span></li>)}
        </ul>
      )}
    </div>
  );
}

function ConfirmQueue() {
  const qc = useQueryClient();
  const [resolved, setResolved] = useState(false);
  const [utr, setUtr] = useState<Record<string, string>>({});
  const { data } = useQuery({ queryKey: ["admin", "payments", "queue", resolved], queryFn: () => apiGet<ConfirmRow[]>(`/admin/payments/confirm-queue?include_resolved=${resolved}`), refetchInterval: 8000 });
  const act = useMutation({
    mutationFn: (a: { id: string; kind: "approve" | "reject" }) => apiPost(`/admin/payments/orders/${a.id}/${a.kind}`, a.kind === "approve" ? { utr: utr[a.id] ?? "" } : { reason: "Payment not found in bank statement" }),
    onSuccess: (_d, a) => { toast.success(a.kind === "approve" ? "Payment approved — order confirmed" : "Payment rejected"); void qc.invalidateQueries(); },
    onError: (e) => toast.error(errDetail(e)),
  });
  return (
    <div className={panel} data-testid="confirm-queue">
      <div className="mb-4 flex items-center gap-3">
        <p className="flex-1 font-heading text-lg">UPI payments to confirm</p>
        <Toggle checked={resolved} onChange={setResolved} label="Show resolved" testId="confirm-queue-show-resolved" />
      </div>
      {!data?.length ? <p className="text-sm text-slate-400" data-testid="confirm-queue-empty">Nothing waiting. Customers who scan the QR and enter a UTR appear here.</p> : (
        <div className="space-y-3">
          {data.map((r) => (
            <div key={r.order_id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3" data-testid={`confirm-row-${r.order_id}`}>
              <div className="min-w-40 flex-1"><p className="font-mono text-sm font-semibold">{r.order_id}</p><p className="text-xs text-slate-500">{r.customer_name} · ref {r.txn_ref}</p></div>
              <span className="font-mono font-semibold">{inr(r.amount)}</span>
              <StatusPill status={r.status === "paid" ? "connected" : r.status === "awaiting_review" ? "demo" : r.status === "pending" ? "unverified" : "error"} />
              <span className="text-xs text-slate-500">{r.status.replace("_", " ")}</span>
              {["pending", "awaiting_review"].includes(r.status) && <>
                <Input className="w-40 font-mono text-xs" placeholder="12-digit UTR" value={utr[r.order_id] ?? r.customer_utr} onChange={(e) => setUtr({ ...utr, [r.order_id]: e.target.value.replace(/\D/g, "") })} data-testid={`confirm-utr-${r.order_id}`} />
                <button type="button" onClick={() => act.mutate({ id: r.order_id, kind: "approve" })} data-testid={`confirm-approve-${r.order_id}`} className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white">Approve</button>
                <button type="button" onClick={() => act.mutate({ id: r.order_id, kind: "reject" })} data-testid={`confirm-reject-${r.order_id}`} className="rounded-full border border-rose-300 px-3 py-1 text-xs font-semibold text-rose-700">Reject</button>
              </>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Connection statuses are written by the server's test pings, never by the form. */
function withSavedStatus(d: PaymentSettings, saved: PaymentSettings): PaymentSettings {
  const out = structuredClone(d);
  out.india_gateways.razorpay.status_test = saved.india_gateways.razorpay.status_test;
  out.india_gateways.razorpay.status_live = saved.india_gateways.razorpay.status_live;
  for (const top of ["india_gateways", "international_gateways"] as const) {
    for (const [k, v] of Object.entries(saved[top])) {
      if (k !== "razorpay" && typeof v === "object" && "status" in v) (out[top][k] as GatewaySettings).status = v.status as string;
    }
  }
  out.gokwik.status = saved.gokwik.status ?? "";
  return out;
}

export function PaymentSettingsPanel() {
  const qc = useQueryClient();
  const { data: saved } = useQuery({ queryKey: ["admin", "payments", "settings"], queryFn: () => apiGet<PaymentSettings>("/admin/payments/settings") });
  const { data: pend } = useQuery({ queryKey: ["admin", "payments", "pending"], queryFn: () => apiGet<PendingSummary>("/admin/payments/pending-summary"), refetchInterval: 10_000 });
  const [d, setD] = useState<PaymentSettings | null>(null);
  const [tab, setTab] = useState("razorpay");
  useEffect(() => { if (saved && !d) setD(structuredClone(saved)); }, [saved, d]);  // later refetches (status pings) keep unsaved edits
  const save = useMutation({
    mutationFn: (body: PaymentSettings) => apiPut<PaymentSettings>("/admin/payments/settings", body as unknown as Record<string, unknown>),
    onSuccess: (r) => { qc.setQueryData(["admin", "payments", "settings"], r); setD(structuredClone(r)); void qc.invalidateQueries({ queryKey: ["billing", "config"] }); toast.success("Payment settings saved"); },
    onError: (e) => toast.error(errDetail(e, "Could not save")),
  });
  if (!d || !saved) return <p className="text-sm text-slate-400">Loading payment settings…</p>;
  const dirty = JSON.stringify(withSavedStatus(d, saved)) !== JSON.stringify(saved);
  const rz = d.india_gateways.razorpay;
  const setRz = (p: Partial<RazorpaySettings>) => setD({ ...d, india_gateways: { ...d.india_gateways, razorpay: { ...rz, ...p } } });
  const setGw = (top: "india_gateways" | "international_gateways", key: string) => (p: GatewaySettings) =>
    setD({ ...d, [top]: { ...d[top], [key]: { ...(d[top][key] as GatewaySettings), ...p } } });
  const ways = [d.cod.enabled, rz.enabled, d.upi_direct.enabled, ...OTHER_INDIA.map((g) => Boolean((d.india_gateways[g.key] as GatewaySettings).enabled))].filter(Boolean).length;

  return (
    <div className="space-y-6" data-testid="payment-settings">
      <div className="sticky top-16 z-20 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white/85 p-3 backdrop-blur">
        <p className="flex-1 font-heading text-xl">Payments</p>
        {dirty && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800" data-testid="payments-unsaved">Unsaved changes</span>}
        <button type="button" disabled={!dirty} onClick={() => setD(structuredClone(saved))} className="rounded-full border border-slate-300 px-4 py-1.5 text-sm" data-testid="payments-discard">Discard</button>
        <button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate(withSavedStatus(d, saved))} className="rounded-full bg-sky-600 px-5 py-1.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="payments-save-button">{save.isPending ? "Saving…" : "Save"}</button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ways to get paid" value={ways} sub="enabled methods" onClick={() => setTab("cod")} testId="pay-stat-ways" />
        <Stat label="Razorpay" value={saved.india_gateways.razorpay.mode === "live" ? "LIVE" : "TEST"} sub={saved.india_gateways.razorpay.mode === "live" ? "real money" : "demo / test key"} onClick={() => setTab("razorpay")} testId="pay-stat-razorpay" />
        <Stat label="UPI Direct" value={saved.upi_direct.enabled ? "On" : "Off"} sub={saved.upi_direct.vpa} onClick={() => setTab("upi")} testId="pay-stat-upi" />
        <Stat label="Payments to confirm" value={pend?.pending_orders ?? 0} sub={`${pend?.attention_events ?? 0} callbacks need review`} onClick={() => setTab("confirm")} testId="pay-stat-confirm" />
      </div>
      <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          {[["razorpay", "Razorpay keys"], ["upi", "UPI QR (Direct)"], ["cod", "Cash on Delivery"], ["india", "Other India gateways"], ["intl", "International"], ["gokwik", "GoKwik"], ["confirm", `Payments to confirm${pend?.pending_orders ? ` (${pend.pending_orders})` : ""}`]].map(([v, l]) => (
            <TabsTrigger key={v} value={v} data-testid={`pay-tab-${v}`}>{l}</TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="razorpay" className="mt-5"><RazorpayKeys rz={rz} set={setRz} saved={saved.india_gateways.razorpay} /></TabsContent>
        <TabsContent value="upi" className="mt-5 space-y-5">
          <div className={`${panel} grid gap-4 md:grid-cols-2`} data-testid="upi-settings">
            <div className="md:col-span-2"><Toggle checked={d.upi_direct.enabled} onChange={(v) => setD({ ...d, upi_direct: { ...d.upi_direct, enabled: v } })} label="Show 'Scan UPI QR' at checkout" testId="upi-enabled-toggle" /></div>
            <TextField label="Your UPI ID (VPA)" value={d.upi_direct.vpa} onChange={(v) => setD({ ...d, upi_direct: { ...d.upi_direct, vpa: v.trim() } })} testId="upi-vpa-input" />
            <TextField label="Merchant name on the QR" value={d.upi_direct.merchant_name} onChange={(v) => setD({ ...d, upi_direct: { ...d.upi_direct, merchant_name: v } })} testId="upi-merchant-input" />
            <TextField label="Time to pay (minutes)" type="number" value={d.upi_direct.time_to_pay_mins} onChange={(v) => setD({ ...d, upi_direct: { ...d.upi_direct, time_to_pay_mins: Math.max(2, Number(v) || 15) } })} testId="upi-ttp-input" />
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Who confirms payments?</p>
              <div className="flex gap-2">
                {[["with_confirmation", "Bank callback (auto)"], ["without_confirmation", "I check UTRs (manual)"]].map(([v, l]) => (
                  <button key={v} type="button" onClick={() => setD({ ...d, upi_direct: { ...d.upi_direct, verification_mode: v } })} data-testid={`upi-mode-${v}`}
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${d.upi_direct.verification_mode === v ? "border-sky-500 bg-sky-50 text-sky-800" : "border-slate-200"}`}>{l}</button>
                ))}
              </div>
            </div>
            <CopyBox label="Bank callback URL" value={`${window.location.origin}/api/payments/webhook/upi_direct`} testId="upi-webhook-url" />
            <div className="flex items-end gap-2">
              <div className="flex-1"><TextField label="Signing secret (HMAC-SHA256, header X-HOD-Signature)" secret value={d.upi_direct.webhook_secret} onChange={(v) => setD({ ...d, upi_direct: { ...d.upi_direct, webhook_secret: v } })} testId="upi-secret-input" /></div>
              <button type="button" onClick={() => setD({ ...d, upi_direct: { ...d.upi_direct, webhook_secret: randomSecret() } })} className="mb-0.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold" data-testid="upi-generate-secret">Generate</button>
            </div>
          </div>
          <CallbackLog />
        </TabsContent>
        <TabsContent value="cod" className="mt-5">
          <div className={`${panel} grid gap-4 md:grid-cols-2`} data-testid="cod-settings">
            <Toggle checked={d.cod.enabled} onChange={(v) => setD({ ...d, cod: { ...d.cod, enabled: v } })} label="Offer Cash on Delivery (books & notes only)" testId="cod-enabled-toggle" />
            <Toggle checked={d.cod.allow_customer_cancellation} onChange={(v) => setD({ ...d, cod: { ...d.cod, allow_customer_cancellation: v } })} label="Customers may cancel COD orders before dispatch" testId="cod-cancel-toggle" />
            <TextField label="Extra COD fee (₹)" type="number" value={d.cod.extra_fee} onChange={(v) => setD({ ...d, cod: { ...d.cod, extra_fee: Math.max(0, Number(v) || 0) } })} testId="cod-fee-input" />
          </div>
        </TabsContent>
        <TabsContent value="india" className="mt-5 space-y-4">
          <p className="rounded-xl bg-sky-50 px-4 py-2.5 text-sm text-sky-900" data-testid="other-gateways-note">Keys saved here are stored and connection-tested. Customer checkout currently collects money through Razorpay, UPI QR and COD.</p>
          <div className="grid gap-4 xl:grid-cols-2">{OTHER_INDIA.map((g) => <GatewayCard key={g.key} def={g} value={d.india_gateways[g.key] as GatewaySettings} set={setGw("india_gateways", g.key)} />)}</div>
        </TabsContent>
        <TabsContent value="intl" className="mt-5 grid gap-4 xl:grid-cols-2">
          {INTL.map((g) => <GatewayCard key={g.key} def={g} value={d.international_gateways[g.key] as GatewaySettings} set={setGw("international_gateways", g.key)} />)}
        </TabsContent>
        <TabsContent value="gokwik" className="mt-5">
          <GatewayCard def={{ key: "gokwik", name: "GoKwik", blurb: "Headless checkout & RTO protection", fields: [["mid", "MID"], ["app_id", "App ID"], ["app_secret", "App secret", true], ["environment", "Environment (production / sandbox)"]] }}
            value={d.gokwik} set={(p) => setD({ ...d, gokwik: { ...d.gokwik, ...p } })} />
        </TabsContent>
        <TabsContent value="confirm" className="mt-5"><ConfirmQueue /></TabsContent>
      </Tabs>
    </div>
  );
}
