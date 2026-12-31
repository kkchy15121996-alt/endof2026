import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BookOpen, Link2, Plus, Save, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";

type Batch = {
  id: string;
  title: string;
  category: string;
  sub_category: string;
  mrp: number;
  offer_price: number;
  status: string;
  coin_discount_allowed: boolean;
  cover_image_url?: string;
};
type PayoutProfile = {
  account_holder_name: string;
  bank_name: string;
  account_number_masked: string;
  has_account_number: boolean;
  ifsc_code: string;
  upi_id: string;
  pan_optional: string;
};
type PayoutForm = {
  account_holder_name: string;
  bank_name: string;
  account_number: string;
  ifsc_code: string;
  upi_id: string;
  pan_optional: string;
};
const emptyForm: PayoutForm = { account_holder_name: "", bank_name: "", account_number: "", ifsc_code: "", upi_id: "", pan_optional: "" };
const input = "h-10 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100";

export default function PartnerBatchStudio({ canCreate = true, canEdit = true }: { canCreate?: boolean; canEdit?: boolean }) {
  const [courseUrl, setCourseUrl] = useState("");
  const [csv, setCsv] = useState("");
  const [payoutForm, setPayoutForm] = useState<PayoutForm>(emptyForm);
  const [drafts, setDrafts] = useState<Record<string, Partial<Batch>>>({});
  const catalog = useQuery({
    queryKey: ["partner", "teacher-batches"],
    queryFn: () => apiGet<{ batches: Batch[]; pending_settlement_inr: number }>("/partner/batches"),
    staleTime: 15000,
  });
  const payout = useQuery({ queryKey: ["partner", "payout-details"], queryFn: () => apiGet<PayoutProfile>("/partner/payout-details") });
  const settlements = useQuery({
    queryKey: ["partner", "batch-settlements"],
    queryFn: () => apiGet<{ rows: Array<{ id: string; title: string; gross_amount_inr: number; partner_net_payable_inr: number; settled: boolean; settlement_utr?: string }>; pending_settlement_inr: number; settled_inr: number }>("/partner/batch-settlements"),
  });

  useEffect(() => {
    if (!payout.data) return;
    setPayoutForm({
      account_holder_name: payout.data.account_holder_name,
      bank_name: payout.data.bank_name,
      account_number: "",
      ifsc_code: payout.data.ifsc_code,
      upi_id: payout.data.upi_id,
      pan_optional: payout.data.pan_optional,
    });
  }, [payout.data]);

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiPost("/partner/batches", body),
    onSuccess: () => { toast.success("Course added to moderation"); void catalog.refetch(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save course"),
  });
  const syncUrl = useMutation({
    mutationFn: () => apiPost("/partner/batches/sync-url", { url: courseUrl.trim() }),
    onSuccess: () => { toast.success("Course details imported and sent for approval"); setCourseUrl(""); void catalog.refetch(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not import this course URL"),
  });
  const bulkCsv = useMutation({
    mutationFn: () => apiPost<{ created: number }>("/partner/batches/bulk-csv", { csv }),
    onSuccess: (result) => { toast.success(`${result.created} courses added to moderation`); setCsv(""); void catalog.refetch(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not import the CSV"),
  });
  const update = useMutation({
    mutationFn: ({ id, values }: { id: string; values: Partial<Batch> }) => apiPut(`/partner/batches/${id}`, values),
    onSuccess: (_result, variables) => {
      setDrafts((current) => { const next = { ...current }; delete next[variables.id]; return next; });
      toast.success("Course details saved");
      void catalog.refetch();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update course"),
  });
  const savePayout = useMutation({
    mutationFn: () => apiPut("/partner/payout-details", payoutForm),
    onSuccess: () => { toast.success("Settlement details saved securely"); setPayoutForm((current) => ({ ...current, account_number: "" })); void payout.refetch(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save payout details"),
  });

  const downloadCsv = () => {
    const blob = new Blob(["Title,Description,Category,SubCategory,MRP,OfferPrice,CoverImageURL,ValidTill,Modules,Lessons\nSample course,Course overview,Exam Preparation,UPSC,4999,1499,https://example.com/cover.jpg,2027-12-31,Polity|History,\"Lesson 1|https://www.youtube.com/watch?v=abcdefghijk\"\n"], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "kapaglobal-batches-template.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <section className="space-y-5" data-testid="partner-batch-studio">
    <div className="rounded-3xl bg-slate-950 p-5 text-white md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-2xl bg-indigo-400/15 text-indigo-200"><BookOpen className="size-5"/></span><div><p className="text-xs font-bold uppercase tracking-widest text-indigo-200">Teacher marketplace</p><h2 className="font-heading text-2xl font-black">My Courses &amp; Batches Studio</h2></div></div>
        <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3"><p className="text-xs text-white/60">Pending settlement balance</p><p className="mt-1 text-xl font-black">₹{Number(catalog.data?.pending_settlement_inr || 0).toFixed(2)}</p></div>
      </div>
      <p className="mt-3 max-w-3xl text-sm text-white/65">Course images and lessons stay on their original HTTPS hosts. Add your course by URL, CSV, or manual entry; every new course goes to admin review.</p>
    </div>

    {canCreate && <div className="grid gap-4 xl:grid-cols-2">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2"><Link2 className="size-5 text-indigo-600"/><h3 className="font-heading text-lg font-black">Import course URL</h3></div>
        <p className="mt-1 text-sm text-slate-500">We read public OpenGraph and Course/Product JSON-LD only; lesson embeds remain external.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row"><input className={`${input} flex-1`} value={courseUrl} onChange={(event) => setCourseUrl(event.target.value)} placeholder="https://your-course-site.example/course"/><button type="button" disabled={syncUrl.isPending || !courseUrl.trim()} onClick={() => syncUrl.mutate()} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{syncUrl.isPending ? "Importing…" : "Import URL"}</button></div>
      </div>
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-heading text-lg font-black">Bulk course CSV</h3><p className="text-sm text-slate-500">Up to 500 rows per import. Cover image and lesson URLs remain external.</p></div><button type="button" onClick={downloadCsv} className="rounded-full border px-3 py-2 text-xs font-bold">Download template</button></div>
        <textarea className="mt-3 min-h-24 w-full rounded-xl border border-slate-200 p-3 font-mono text-xs" value={csv} onChange={(event) => setCsv(event.target.value)} placeholder="Title,Description,Category,SubCategory,MRP,OfferPrice,CoverImageURL,ValidTill,Modules,Lessons…"/>
        <button type="button" disabled={bulkCsv.isPending || !csv.trim()} onClick={() => bulkCsv.mutate()} className="mt-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{bulkCsv.isPending ? "Importing…" : "Import CSV"}</button>
      </div>
    </div>}

    {canCreate && <ManualBatchForm disabled={create.isPending} onSubmit={(values) => create.mutate(values)}/>}

    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-5"><div><h3 className="font-heading text-lg font-black">Category → Sub-category → Batch catalog</h3><p className="text-sm text-slate-500">Edit course fields inline; approval status is controlled by the Admin.</p></div><span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800">{catalog.data?.batches.length ?? 0} courses</span></div>
      {catalog.isError && <p role="alert" className="p-5 text-sm text-rose-700">Your course catalog could not be loaded.</p>}
      <div className="overflow-x-auto"><table className="w-full min-w-[920px] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="p-3">Course</th><th className="p-3">Category</th><th className="p-3">Sub-category</th><th className="p-3">MRP ₹</th><th className="p-3">Offer ₹</th><th className="p-3">KapaCoins</th><th className="p-3">Status</th><th className="p-3"/></tr></thead>
        <tbody className="divide-y divide-slate-100">{(catalog.data?.batches ?? []).map((batch) => {
          const row = { ...batch, ...drafts[batch.id] };
          const change = (key: keyof Batch, value: string | number | boolean) => setDrafts((current) => ({ ...current, [batch.id]: { ...current[batch.id], [key]: value } }));
          return <tr key={batch.id}>
            <td className="max-w-64 p-3"><input aria-label={`Course title ${batch.id}`} className={`${input} w-full`} value={row.title} disabled={!canEdit} onChange={(event) => change("title", event.target.value)}/><span className="mt-1 block text-[11px] text-slate-500">{row.status}</span></td>
            <td className="p-3"><input aria-label={`Category ${batch.id}`} className={`${input} w-36`} value={row.category} disabled={!canEdit} onChange={(event) => change("category", event.target.value)}/></td>
            <td className="p-3"><input aria-label={`Sub-category ${batch.id}`} className={`${input} w-36`} value={row.sub_category} disabled={!canEdit} onChange={(event) => change("sub_category", event.target.value)}/></td>
            <td className="p-3"><input aria-label={`MRP ${batch.id}`} className={`${input} w-24`} type="number" min="0" value={row.mrp} disabled={!canEdit} onChange={(event) => change("mrp", Number(event.target.value))}/></td>
            <td className="p-3"><input aria-label={`Offer price ${batch.id}`} className={`${input} w-24`} type="number" min="0" value={row.offer_price} disabled={!canEdit} onChange={(event) => change("offer_price", Number(event.target.value))}/></td>
            <td className="p-3"><input aria-label={`Allow KapaCoins ${batch.id}`} type="checkbox" checked={row.coin_discount_allowed} disabled={!canEdit} onChange={(event) => change("coin_discount_allowed", event.target.checked)}/></td>
            <td className="p-3"><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold">{row.status}</span></td>
            <td className="p-3">{canEdit && drafts[batch.id] && <button type="button" disabled={update.isPending} onClick={() => update.mutate({ id: batch.id, values: drafts[batch.id] })} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white"><Save className="size-3.5"/>Save</button>}</td>
          </tr>;
        })}</tbody>
      </table></div>
      {!catalog.data?.batches.length && !catalog.isLoading && <p className="p-8 text-center text-sm text-slate-500">No course batches yet. Import a URL or create one manually.</p>}
    </div>

    <div className="grid gap-5 xl:grid-cols-[1.05fr_.95fr]">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-emerald-600"/><div><h3 className="font-heading text-lg font-black">Bank &amp; UPI Settlement Details</h3><p className="text-xs text-slate-500">Account number is masked after saving; a blank value keeps the existing account.</p></div></div>
        {payout.data?.has_account_number && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">Saved bank account: {payout.data.account_number_masked}</p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">{([
          ["account_holder_name", "Account holder name"], ["bank_name", "Bank name"], ["account_number", "Bank account number"], ["ifsc_code", "IFSC code"], ["upi_id", "UPI ID"], ["pan_optional", "PAN (optional)"],
        ] as [keyof PayoutForm, string][]).map(([key, label]) => <label key={key} className="text-xs font-semibold text-slate-600">{label}<input className={`${input} mt-1 w-full`} type={key === "account_number" ? "password" : "text"} autoComplete="off" disabled={!canEdit} value={payoutForm[key]} onChange={(event) => setPayoutForm((current) => ({ ...current, [key]: event.target.value }))} placeholder={key === "account_number" && payout.data?.account_number_masked ? payout.data.account_number_masked : label}/></label>)}</div>
        {canEdit && <button type="button" disabled={savePayout.isPending} onClick={() => savePayout.mutate()} className="mt-4 inline-flex items-center gap-2 rounded-full bg-slate-950 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Wallet className="size-4"/>{savePayout.isPending ? "Saving…" : "Save settlement details"}</button>}
      </div>
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="font-heading text-lg font-black">Course sales &amp; settlement ledger</h3>
        <div className="mt-3 grid grid-cols-2 gap-3"><div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-amber-800">Pending payout</p><b className="mt-1 block text-xl">₹{Number(settlements.data?.pending_settlement_inr || 0).toFixed(2)}</b></div><div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-800">Settled</p><b className="mt-1 block text-xl">₹{Number(settlements.data?.settled_inr || 0).toFixed(2)}</b></div></div>
        <div className="mt-3 max-h-64 divide-y overflow-y-auto">{(settlements.data?.rows ?? []).map((row) => <div key={row.id} className="flex flex-wrap justify-between gap-2 py-2 text-xs"><span className="min-w-0 flex-1 truncate font-semibold">{row.title}</span><span>₹{Number(row.partner_net_payable_inr || 0).toFixed(2)} · {row.settled ? `Paid · ${row.settlement_utr || "UTR saved"}` : "Pending"}</span></div>)}{!settlements.data?.rows.length && <p className="py-5 text-center text-xs text-slate-500">No completed course sales yet.</p>}</div>
      </div>
    </div>
  </section>;
}

function ManualBatchForm({ disabled, onSubmit }: { disabled: boolean; onSubmit: (body: Record<string, unknown>) => void }) {
  const [values, setValues] = useState({ title: "", description: "", category: "", sub_category: "", mrp: "", offer_price: "", cover_image_url: "", valid_till: "", modules: "", lessons: "" });
  const set = (key: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((current) => ({ ...current, [key]: event.target.value }));
  return <form className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm" onSubmit={(event) => { event.preventDefault(); onSubmit({ ...values, mrp: Number(values.mrp || values.offer_price), offer_price: Number(values.offer_price || values.mrp), modules: values.modules.split(/\r?\n|[|;]/).map((title) => title.trim()).filter(Boolean).map((title) => ({ title })), lessons: values.lessons.split(/\r?\n/).map((line, index) => { const [title, url] = line.split("|"); return { title: title?.trim() || `Lesson ${index + 1}`, url: url?.trim() || title?.trim() || "" }; }).filter((lesson) => lesson.url), coin_discount_allowed: true }); }}>
    <div className="mb-3 flex items-center gap-2"><Plus className="size-5 text-indigo-600"/><h3 className="font-heading text-lg font-black">Add a course manually</h3></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><input required className={input} value={values.title} onChange={set("title")} placeholder="Course title"/><input className={input} value={values.category} onChange={set("category")} placeholder="Category"/><input className={input} value={values.sub_category} onChange={set("sub_category")} placeholder="Sub-category"/><input className={input} type="number" min="0" value={values.mrp} onChange={set("mrp")} placeholder="MRP ₹"/><input className={input} type="number" min="0" value={values.offer_price} onChange={set("offer_price")} placeholder="Offer price ₹"/><input className={`${input} sm:col-span-2`} value={values.cover_image_url} onChange={set("cover_image_url")} placeholder="External cover image URL"/><input className={input} type="date" value={values.valid_till} onChange={set("valid_till")} aria-label="Course validity date"/></div>
    <textarea className="mt-3 min-h-20 w-full rounded-xl border p-3 text-sm" value={values.description} onChange={set("description")} placeholder="Course overview and key details"/>
    <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Syllabus modules<textarea className="mt-1 min-h-20 w-full rounded-xl border p-3 text-sm" value={values.modules} onChange={set("modules")} placeholder={"Polity\nHistory\nEconomics"}/></label><label className="text-xs font-semibold">YouTube lessons · one per line as Title|URL<textarea className="mt-1 min-h-20 w-full rounded-xl border p-3 text-sm" value={values.lessons} onChange={set("lessons")} placeholder={"Introduction|https://www.youtube.com/watch?v=abcdefghijk"}/></label></div>
    <button disabled={disabled || !values.title.trim()} className="mt-3 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{disabled ? "Saving…" : "Add to moderation"}</button>
  </form>;
}
