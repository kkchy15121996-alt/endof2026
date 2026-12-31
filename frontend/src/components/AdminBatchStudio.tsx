import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import PartnerPageBuilder from "@/components/PartnerPageBuilder";

type Batch = { id: string; partner_id: string; teacher_name: string; title: string; category: string; sub_category: string; mrp: number; offer_price: number; status: string };
type Partner = { id: string; teacher_name: string; brand_name: string; default_batch_commission_pct?: number; payout_details?: { bank_name?: string; account_number?: string; upi_id?: string } };
type Settlement = {
  partner_id: string; teacher_name: string; channel_url: string; enrollments: number;
  gross_sales_inr: number; coins_redeemed: number; coins_used_inr: number;
  platform_commission_inr: number; net_payable_inr: number; pending_inr: number;
  settled_inr: number; settlement_status: string;
  payout_details: { account_holder_name: string; bank_name: string; account_number_masked: string; ifsc_code: string; upi_id: string; pan_optional: string };
};
const input = "h-9 w-full rounded-lg border border-slate-200 px-2 text-sm";

export default function AdminBatchStudio() {
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, Partial<Batch>>>({});
  const [defaultCommission, setDefaultCommission] = useState<number | null>(null);
  const [partnerRates, setPartnerRates] = useState<Record<string, number>>({});
  const [importPartner, setImportPartner] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const batches = useQuery({ queryKey: ["admin", "teacher-batches"], queryFn: () => apiGet<{ batches: Batch[] }>("/admin/batches") });
  const settings = useQuery({ queryKey: ["admin", "batch-settings"], queryFn: () => apiGet<{ default_batch_commission_pct: number }>("/admin/batch-settings") });
  const partners = useQuery({ queryKey: ["admin", "partners"], queryFn: () => apiGet<Partner[]>("/admin/partners") });
  const settlements = useQuery({ queryKey: ["admin", "batch-settlements"], queryFn: () => apiGet<{ rows: Settlement[]; enrollments: Array<Record<string, unknown>> }>("/admin/batch-settlements") });
  const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ["admin", "teacher-batches"] }), qc.invalidateQueries({ queryKey: ["admin", "batch-settlements"] })]); };
  const updateBatch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Batch> }) => apiPut(`/admin/batches/${id}`, body),
    onSuccess: () => { toast.success("Course updated"); void refresh(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update course"),
  });
  const syncUrl = useMutation({
    mutationFn: () => apiPost("/admin/batches/sync-url", { partner_id: importPartner, url: importUrl.trim() }),
    onSuccess: () => { toast.success("Course imported for moderation"); setImportUrl(""); void refresh(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not import this course URL"),
  });
  const saveDefault = useMutation({
    mutationFn: () => apiPut("/admin/batch-settings", { default_batch_commission_pct: defaultCommission }),
    onSuccess: () => { toast.success("Default course commission saved"); void qc.invalidateQueries({ queryKey: ["admin", "batch-settings"] }); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save commission"),
  });
  const savePartnerRate = useMutation({
    mutationFn: ({ id, commission_pct }: { id: string; commission_pct: number }) => apiPut(`/admin/batch-settings/partners/${id}`, { commission_pct }),
    onSuccess: () => { toast.success("Teacher commission override saved"); void refresh(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save teacher commission"),
  });
  const settle = useMutation({
    mutationFn: ({ partnerId, utr }: { partnerId: string; utr: string }) => apiPost(`/admin/batch-settlements/${partnerId}/mark-paid`, { utr }),
    onSuccess: () => { toast.success("Teacher settlement marked paid"); void refresh(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not settle this teacher"),
  });
  const rows = settlements.data?.rows ?? [];
  useEffect(() => {
    if (settings.data && defaultCommission === null) setDefaultCommission(settings.data.default_batch_commission_pct);
  }, [settings.data, defaultCommission]);
  const totals = useMemo(() => rows.reduce((result, row) => ({
    enrollments: result.enrollments + row.enrollments,
    gross: result.gross + row.gross_sales_inr,
    commission: result.commission + row.platform_commission_inr,
    pending: result.pending + row.pending_inr,
  }), { enrollments: 0, gross: 0, commission: 0, pending: 0 }), [rows]);
  const exportCsv = () => {
    const header = ["Teacher", "Partner ID", "Enrollments", "Gross Sales INR", "Coins", "Coins Value INR", "Platform Cut INR", "Net Payable INR", "Pending INR", "Settled INR", "Bank", "Account", "UPI", "Status"];
    const lines = [header, ...rows.map((row) => [
      row.teacher_name, row.partner_id, row.enrollments, row.gross_sales_inr, row.coins_redeemed, row.coins_used_inr,
      row.platform_commission_inr, row.net_payable_inr, row.pending_inr, row.settled_inr,
      row.payout_details.bank_name, row.payout_details.account_number_masked, row.payout_details.upi_id, row.settlement_status,
    ])].map((line) => line.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(","));
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "teacher-course-settlements.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <section className="space-y-5" data-testid="admin-batch-studio">
    <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
      <div className="flex items-center gap-2"><Settings2 className="size-5 text-amber-800"/><h2 className="font-heading text-xl font-black">Teacher Course Sales &amp; Settlements</h2></div>
      <p className="mt-1 text-sm text-amber-900/75">Review imported courses, set platform commissions, and reconcile paid enrolments. The ledger records only server-confirmed payments.</p>
      <div className="mt-4 flex flex-wrap items-end gap-3"><label className="w-56 text-xs font-bold text-amber-950">Default platform commission (%)<input className={`${input} mt-1`} type="number" min="0" max="100" step="0.1" value={defaultCommission ?? settings.data?.default_batch_commission_pct ?? 15} onChange={(event) => setDefaultCommission(Number(event.target.value))}/></label><button type="button" disabled={saveDefault.isPending} onClick={() => saveDefault.mutate()} className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-bold text-white">{saveDefault.isPending ? "Saving…" : "Save default split"}</button></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(partners.data ?? []).map((partner) => <div key={partner.id} className="flex items-end gap-2 rounded-xl border border-amber-200 bg-white p-3"><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold">{partner.teacher_name} · {partner.brand_name}</p><label className="mt-1 block text-[10px] text-slate-500">Partner commission override (%)<input className={`${input} mt-1`} type="number" min="0" max="100" step="0.1" value={partnerRates[partner.id] ?? partner.default_batch_commission_pct ?? ""} placeholder={`Default ${defaultCommission ?? 15}`} onChange={(event) => setPartnerRates((current) => ({ ...current, [partner.id]: Number(event.target.value) }))}/></label></div><button type="button" disabled={savePartnerRate.isPending || partnerRates[partner.id] === undefined} onClick={() => savePartnerRate.mutate({ id: partner.id, commission_pct: partnerRates[partner.id] })} className="rounded-lg bg-slate-950 px-3 py-2 text-xs font-bold text-white">Save</button></div>)}</div>
    </div>

    <div className="grid gap-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-[minmax(180px,.7fr)_minmax(0,1.3fr)_auto]">
      <label className="text-xs font-bold">Course owner<select className={`${input} mt-1`} value={importPartner} onChange={(event) => setImportPartner(event.target.value)}><option value="">Choose teacher</option>{(partners.data ?? []).map((partner) => <option key={partner.id} value={partner.id}>{partner.teacher_name} · {partner.brand_name}</option>)}</select></label>
      <label className="text-xs font-bold">Course website / store URL<input className={`${input} mt-1`} value={importUrl} onChange={(event) => setImportUrl(event.target.value)} placeholder="https://course.example.com/catalog"/></label>
      <button type="button" disabled={!importPartner || !importUrl.trim() || syncUrl.isPending} onClick={() => syncUrl.mutate()} className="self-end rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{syncUrl.isPending ? "Importing…" : "Import URL"}</button>
    </div>

    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
      <div className="border-b p-5"><h3 className="font-heading text-lg font-black">Course moderation queue</h3><p className="text-sm text-slate-500">Approve publishes to the public Teacher Channel; rejected and pending courses stay private.</p></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[920px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Course</th><th className="p-3">Teacher</th><th className="p-3">Category</th><th className="p-3">MRP</th><th className="p-3">Offer price</th><th className="p-3">Status</th><th className="p-3"/></tr></thead><tbody className="divide-y">{(batches.data?.batches ?? []).map((batch) => {
        const row = { ...batch, ...drafts[batch.id] };
        const change = (key: keyof Batch, value: string | number) => setDrafts((current) => ({ ...current, [batch.id]: { ...current[batch.id], [key]: value } }));
        return <tr key={batch.id}><td className="p-3"><input className={input} value={row.title} onChange={(event) => change("title", event.target.value)}/></td><td className="p-3">{batch.teacher_name}</td><td className="p-3"><input className={input} value={row.category} onChange={(event) => change("category", event.target.value)}/></td><td className="p-3"><input className={`${input} w-24`} type="number" min="0" value={row.mrp} onChange={(event) => change("mrp", Number(event.target.value))}/></td><td className="p-3"><input className={`${input} w-24`} type="number" min="0" value={row.offer_price} onChange={(event) => change("offer_price", Number(event.target.value))}/></td><td className="p-3"><select className={input} value={row.status} onChange={(event) => updateBatch.mutate({ id: batch.id, body: { status: event.target.value } })}><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="archived">Archived</option></select></td><td className="p-3"><button type="button" onClick={() => updateBatch.mutate({ id: batch.id, body: { ...drafts[batch.id] } })} disabled={!drafts[batch.id] || updateBatch.isPending} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Save edits</button></td></tr>;
      })}</tbody></table></div>
      {!batches.data?.batches.length && <p className="p-8 text-center text-sm text-slate-500">No teacher courses have been submitted.</p>}
    </div>

    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5"><div><h3 className="font-heading text-lg font-black">Post-settlement ledger</h3><p className="text-sm text-slate-500">Masked bank details are shown here. Enter the bank UTR when a teacher payout is sent.</p></div><button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold"><Download className="size-4"/>Export CSV</button></div>
      <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4"><Kpi label="Enrollments" value={totals.enrollments.toLocaleString("en-IN")}/><Kpi label="Gross sales" value={`₹${totals.gross.toFixed(2)}`}/><Kpi label="Platform cut" value={`₹${totals.commission.toFixed(2)}`}/><Kpi label="Pending net" value={`₹${totals.pending.toFixed(2)}`}/></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[1250px] text-left text-xs"><thead className="bg-slate-50 uppercase text-slate-500"><tr><th className="p-3">Teacher / Channel</th><th className="p-3">Enrollments</th><th className="p-3">Gross sales</th><th className="p-3">Coins redeemed</th><th className="p-3">Platform cut</th><th className="p-3">Net payable</th><th className="p-3">Bank / UPI payout</th><th className="p-3">Status</th><th className="p-3"/></tr></thead><tbody className="divide-y">{rows.map((row) => <tr key={row.partner_id}><td className="p-3"><b>{row.teacher_name}</b><a className="mt-1 block text-indigo-700" href={row.channel_url} target="_blank" rel="noreferrer">{row.channel_url || "Channel not set"}</a></td><td className="p-3">{row.enrollments}</td><td className="p-3">₹{row.gross_sales_inr.toFixed(2)}</td><td className="p-3">{row.coins_redeemed} · ₹{row.coins_used_inr.toFixed(2)}</td><td className="p-3">₹{row.platform_commission_inr.toFixed(2)}</td><td className="p-3">₹{row.net_payable_inr.toFixed(2)}<small className="block text-amber-700">Pending ₹{row.pending_inr.toFixed(2)}</small></td><td className="p-3">{row.payout_details.account_holder_name}<br/>{row.payout_details.bank_name} {row.payout_details.account_number_masked}<br/>{row.payout_details.ifsc_code}<br/>{row.payout_details.upi_id}</td><td className="p-3">{row.settlement_status}</td><td className="p-3">{row.pending_inr > 0 && <button type="button" disabled={settle.isPending} onClick={() => { const utr = window.prompt(`Enter transfer UTR for ${row.teacher_name}`); if (utr) settle.mutate({ partnerId: row.partner_id, utr }); }} className="whitespace-nowrap rounded-full bg-emerald-600 px-3 py-2 font-bold text-white">Mark settled / paid</button>}</td></tr>)}</tbody></table></div>
      {!rows.length && <p className="p-8 text-center text-sm text-slate-500">Completed course sales and teacher settlements will appear here.</p>}
    </div>
    <PartnerPageBuilder mode="admin"/>
  </section>;
}

function Kpi({ label, value }: { label: string; value: string }) {
  return <div className="rounded-2xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">{label}</p><p className="mt-1 font-heading text-lg font-black">{value}</p></div>;
}
