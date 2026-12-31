import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, BadgeCheck, Calculator, Cloud, Printer, Send } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { apiGet, apiPost } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import { usePublicSiteSettings } from "@/hooks/useSite";
import { forwardCrmRow } from "@/lib/crmSheets";
import { openRazorpay } from "@/lib/checkout";
import type { PrintCatalog, PrintService } from "@/lib/printCatalog";

type PrintSettings = {
  categories: { name: string; tag: string }[];
  rates: Record<string, { bw_per_page: number; colour_per_page: number }>;
  gsm_multipliers: Record<string, number>;
  binding_cost: Record<string, number>;
  lamination_cost: Record<string, number>;
  quantity_slabs: { min_qty: number; discount_pct: number }[];
  shipping_base: number;
  shipping_per_copy: number;
  gst_pct: number;
  coin_discount_per_coin: number;
  max_coin_discount_pct: number;
  production_whatsapp_number: string;
};

type QuoteInput = {
  service_slug: string;
  size: string;
  pages: number;
  quantity: number;
  print_mode: string;
  paper_gsm: number;
  binding: string;
  lamination: string;
  pincode: string;
  coins_to_redeem: number;
};

type Quote = {
  service_name?: string;
  rate_unit?: string;
  printing_cost: number;
  finishing_cost: number;
  bulk_discount: number;
  shipping: number;
  coins_discount: number;
  gst: number;
  total: number;
  shipping_rule: string;
};

const DEFAULT_QUOTE: QuoteInput = {
  service_slug: "", size: "A5", pages: 100, quantity: 1, print_mode: "bw", paper_gsm: 70,
  binding: "none", lamination: "none", pincode: "", coins_to_redeem: 0,
};
const inputClass = "mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100";

export default function PrintPublish() {
  const { data: me } = useMe();
  const { data: siteSettings } = usePublicSiteSettings();
  const [searchParams] = useSearchParams();
  const requestedService = searchParams.get("service") ?? "";
  const [form, setForm] = useState<QuoteInput>(() => ({ ...DEFAULT_QUOTE, service_slug: requestedService }));
  const [quote, setQuote] = useState<Quote | null>(null);
  const [customer, setCustomer] = useState({ customer_name: "", phone: "", institute_name: "", cloud_file_url: "", payment_mode: "bulk_invoice" });
  const [orderResponse, setOrderResponse] = useState<{ order_id: string; whatsapp_url: string; status: string; payment_mode: string } | null>(null);
  const settingsQuery = useQuery({ queryKey: ["print-publish", "settings"], queryFn: () => apiGet<PrintSettings>("/print/settings"), staleTime: 60_000 });
  const catalogQuery = useQuery({ queryKey: ["print-publish", "catalog"], queryFn: () => apiGet<PrintCatalog>("/print/catalog"), staleTime: 60_000 });
  const settings = settingsQuery.data;
  const catalog = catalogQuery.data?.categories ?? [];
  const allServices = catalog.flatMap((category) => category.services);
  const selectedService = allServices.find((service) => service.slug === form.service_slug);
  const startingPageRate = selectedService
    ? selectedService.rate_unit === "item" ? selectedService.base_rate : selectedService.bw_per_page
    : settings ? Math.min(...Object.values(settings.rates).map((rate) => Number(rate.bw_per_page)).filter((rate) => Number.isFinite(rate) && rate > 0)) : Number.NaN;
  useEffect(() => {
    setForm((current) => current.service_slug === requestedService ? current : { ...current, service_slug: requestedService });
    setQuote(null);
  }, [requestedService]);
  const calculate = useMutation({
    mutationFn: () => apiPost<Quote>("/print/calculate-quote", form),
    onSuccess: (result) => { setQuote(result); setOrderResponse(null); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not calculate print quote"),
  });
  const placeOrder = useMutation({
    mutationFn: () => apiPost<{ order_id: string; whatsapp_url: string; status: string; payment_mode: string }>("/print/orders", { quote: form, ...customer }),
    onSuccess: (result) => {
      setOrderResponse(result);
      void forwardCrmRow(siteSettings?.crm_google_webhook_url, {
        kind: "print_order",
        order_id: result.order_id,
        name: customer.customer_name,
        phone: customer.phone,
        organization: customer.institute_name,
        details: `${form.service_slug || "general"} · ${form.quantity} copies · ${form.pages} pages`,
        status: result.status,
        payment_mode: result.payment_mode,
      }).then((sent) => { if (sent) toast.message("A copy was dispatched to the configured Google Sheet."); })
        .catch(() => toast.warning("KapaGlobal received your print request; Google Sheets forwarding could not be completed."));
      if (result.payment_mode === "razorpay") payOrder.mutate(result.order_id);
      else toast.success(`Bulk invoice request ${result.order_id} submitted`);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not submit print request"),
  });
  const payOrder = useMutation({
    mutationFn: async (orderId: string) => {
      const checkout = await apiPost<{ mode: string; key_id?: string; order_id: string; amount: number; name?: string; prefill_name?: string; prefill_email?: string; prefill_contact?: string }>(`/print/orders/${orderId}/checkout`);
      if (checkout.mode === "coins") return { order_id: orderId, status: "paid" };
      if (checkout.mode === "demo") {
        await apiPost(`/print/orders/confirm-demo?order_id=${encodeURIComponent(orderId)}`);
        return { order_id: orderId, status: "paid" };
      }
      if (!checkout.key_id || !checkout.order_id) throw new Error("Payment checkout details are incomplete");
      const payment = await openRazorpay({
        key_id: checkout.key_id,
        order_id: checkout.order_id,
        amount: checkout.amount,
        name: checkout.name || "Print order",
        prefill_name: checkout.prefill_name || "",
        prefill_email: checkout.prefill_email || "",
        prefill_contact: checkout.prefill_contact || "",
      }, "KapaGlobal", "#4F46E5");
      if (!payment) {
        await apiPost(`/print/orders/${orderId}/cancel-checkout`);
        return { order_id: orderId, status: "cancelled" };
      }
      return apiPost<{ order_id: string; status: string }>("/print/orders/verify-payment", payment);
    },
    onSuccess: (result) => {
      setOrderResponse((current) => current ? { ...current, status: result.status } : current);
      if (result.status === "paid") toast.success(`Print order ${result.order_id} paid successfully`);
      else toast.message(`Payment not completed; order ${result.order_id} remains unpaid`);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not complete print payment"),
  });
  const setField = <K extends keyof QuoteInput>(key: K, value: QuoteInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const requestQuote = () => {
    if (form.coins_to_redeem && !me) return toast.error("Sign in before redeeming KapaCoins");
    calculate.mutate();
  };
  const submitOrder = () => {
    if (!quote) return toast.error("Calculate your print quote first");
    if (!customer.customer_name.trim() || !customer.phone.trim()) return toast.error("Add your name and phone number");
    if (!customer.cloud_file_url.trim()) return toast.error("Add a shareable cloud file link");
    if (customer.payment_mode === "razorpay" && !me) return toast.error("Sign in before paying online");
    if (form.coins_to_redeem && !me) return toast.error("Sign in before redeeming KapaCoins");
    placeOrder.mutate();
  };

  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
    <header className="overflow-hidden rounded-[2rem] bg-gradient-to-br from-slate-950 via-indigo-950 to-emerald-900 p-7 text-white shadow-xl md:p-10">
      <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[.18em] text-emerald-200"><Printer className="size-4"/>Print & Publish</p>
      <h1 className="mt-3 max-w-3xl font-heading text-3xl font-black tracking-tight md:text-5xl">Print one copy or publish your next big batch.</h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75">{selectedService ? `Configure a live ${selectedService.name} quote using Admin-managed rates.` : "White-label books, study modules, notebooks, certificates and coaching merchandise. Rates and services are managed by KapaGlobal Admin."}</p>
      <div className="mt-5 flex flex-wrap gap-2"><span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold">{Number.isFinite(startingPageRate) ? `From ₹${startingPageRate.toFixed(2)}/page` : "Live rates"}</span><span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold">White-label</span><span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold">1-copy POD</span></div>
    </header>

    <section className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm md:p-7">
        <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><Calculator className="size-5"/></span><div><h2 className="font-heading text-xl font-black">Live POD price calculator</h2><p className="text-xs text-slate-500">Quote uses the latest Admin rates and quantity slabs.</p></div></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs font-bold sm:col-span-2 lg:col-span-3">Print service<select className={inputClass} value={form.service_slug} onChange={(e) => { setField("service_slug", e.target.value); setQuote(null); }}><option value="">General print quote</option>{catalog.map((category) => <optgroup key={category.id} label={category.name}>{category.services.map((service) => <option key={service.id} value={service.slug}>{service.name} · {service.tag || `₹${service.base_rate}/${service.rate_unit}`}</option>)}</optgroup>)}</select></label>
          {selectedService?.rate_unit !== "item" && <><label className="text-xs font-bold">Print size<select className={inputClass} value={form.size} onChange={(e) => setField("size", e.target.value)}>{["A5", "B5", "A4"].map((size) => <option key={size}>{size}</option>)}</select></label>
          <label className="text-xs font-bold">Pages<input type="number" min={1} max={2000} className={inputClass} value={form.pages} onChange={(e) => setField("pages", Number(e.target.value))}/></label></>}
          <label className="text-xs font-bold">Quantity<input type="number" min={1} max={5000} className={inputClass} value={form.quantity} onChange={(e) => setField("quantity", Number(e.target.value))}/></label>
          {selectedService?.rate_unit !== "item" && <><label className="text-xs font-bold">Print<select className={inputClass} value={form.print_mode} onChange={(e) => setField("print_mode", e.target.value)}><option value="bw">Black & white</option><option value="colour">Colour</option></select></label>
          <label className="text-xs font-bold">Paper GSM<select className={inputClass} value={form.paper_gsm} onChange={(e) => setField("paper_gsm", Number(e.target.value))}>{[70, 80, 90, 100, 300].map((gsm) => <option key={gsm} value={gsm}>{gsm} GSM</option>)}</select></label></>}
          <label className="text-xs font-bold">Binding<select className={inputClass} value={form.binding} onChange={(e) => setField("binding", e.target.value)}><option value="none">No binding</option><option value="staple">Staple</option><option value="perfect">Perfect binding</option><option value="spiral">Spiral</option></select></label>
          <label className="text-xs font-bold">Lamination<select className={inputClass} value={form.lamination} onChange={(e) => setField("lamination", e.target.value)}><option value="none">None</option><option value="cover">Cover</option><option value="both_sides">Both sides</option></select></label>
          <label className="text-xs font-bold">Delivery PIN code<input inputMode="numeric" maxLength={6} className={inputClass} value={form.pincode} onChange={(e) => setField("pincode", e.target.value.replace(/\D/g, ""))} placeholder="Optional"/></label>
          <label className="text-xs font-bold">Payment route<select className={inputClass} value={customer.payment_mode} onChange={(e) => { const payment_mode = e.target.value; setCustomer({ ...customer, payment_mode }); if (payment_mode === "bulk_invoice" && form.coins_to_redeem > 0) { setField("coins_to_redeem", 0); setQuote(null); } }}><option value="bulk_invoice">Request bulk invoice</option><option value="razorpay">Pay online with Razorpay</option></select></label>
          <label className="text-xs font-bold">KapaCoins to redeem<input type="number" min={0} disabled={customer.payment_mode !== "razorpay"} className={`${inputClass} disabled:cursor-not-allowed disabled:bg-slate-100`} value={form.coins_to_redeem} onChange={(e) => setField("coins_to_redeem", Number(e.target.value))}/></label>
        </div>
        <button type="button" onClick={requestQuote} disabled={calculate.isPending || settingsQuery.isLoading} className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-black text-white disabled:opacity-60">{calculate.isPending ? "Calculating…" : "Calculate live price"}<ArrowUpRight className="size-4"/></button>
        {settingsQuery.isError && <p role="alert" className="mt-3 text-sm text-rose-700">Print pricing could not be loaded. Please retry shortly.</p>}
        {quote && <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-center justify-between"><div><p className="text-xs font-black uppercase tracking-wider text-emerald-800">Estimated total incl. GST</p><p className="mt-1 font-heading text-3xl font-black text-slate-950">₹{quote.total.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p></div><BadgeCheck className="size-7 text-emerald-700"/></div>
          <p className="mt-2 text-xs text-slate-600">{quote.service_name ? `${quote.service_name} · ` : ""}Printing ₹{quote.printing_cost} · finishing ₹{quote.finishing_cost} · bulk saving ₹{quote.bulk_discount} · {quote.shipping_rule} shipping ₹{quote.shipping} · coin discount ₹{quote.coins_discount} · GST ₹{quote.gst}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold">Your name<input className={inputClass} value={customer.customer_name} onChange={(e) => setCustomer({ ...customer, customer_name: e.target.value })}/></label><label className="text-xs font-bold">Phone<input type="tel" className={inputClass} value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}/></label><label className="text-xs font-bold sm:col-span-2">School / institute<input className={inputClass} value={customer.institute_name} onChange={(e) => setCustomer({ ...customer, institute_name: e.target.value })}/></label><label className="text-xs font-bold sm:col-span-2">Shareable PDF / artwork link<input type="url" className={inputClass} value={customer.cloud_file_url} onChange={(e) => setCustomer({ ...customer, cloud_file_url: e.target.value })} placeholder="https://drive.google.com/..."/></label></div>
          <p className="mt-2 flex items-start gap-2 text-[11px] leading-relaxed text-slate-600"><Cloud className="mt-0.5 size-4 shrink-0 text-sky-700"/>Upload your PDF to Google Drive, Dropbox or OneDrive, set “Anyone with the link”, then paste the link here. Files are sent directly from your cloud—KapaGlobal does not store uploaded media.</p>
          <button type="button" onClick={submitOrder} disabled={placeOrder.isPending || payOrder.isPending} className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-black text-white disabled:opacity-60">{placeOrder.isPending || payOrder.isPending ? "Processing…" : customer.payment_mode === "razorpay" ? "Submit & pay securely" : "Request bulk invoice"}<Send className="size-4"/></button>
          {orderResponse && <div role="status" className="mt-3 rounded-xl border border-emerald-200 bg-white p-3 text-sm"><strong>{orderResponse.payment_mode === "razorpay" ? `Order ${orderResponse.order_id}: ${orderResponse.status}` : `Invoice request ${orderResponse.order_id}: ${orderResponse.status}`}</strong>{orderResponse.whatsapp_url ? <a href={orderResponse.whatsapp_url} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 font-bold text-emerald-800">Send file details on WhatsApp ↗</a> : <span className="ml-2 text-slate-500">Our team will contact you.</span>}</div>}
        </div>}
      </div>
      <aside className="space-y-4">
        <div className="rounded-3xl border bg-white p-5 shadow-sm"><h2 className="font-heading text-lg font-black">Browse print services</h2><div className="mt-3 space-y-3">{catalog.map((category) => <div key={category.id} className="rounded-xl bg-slate-50 p-3"><div className="flex items-center justify-between gap-2"><span className="text-xs font-black">{category.name}</span><span className="rounded-full bg-white px-2 py-1 text-[10px] font-black text-emerald-700">{category.tag}</span></div><div className="mt-2 flex flex-wrap gap-1">{category.services.map((service: PrintService) => <Link key={service.id} to={`/print-publish?service=${encodeURIComponent(service.slug)}`} className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${selectedService?.slug === service.slug ? "border-emerald-500 bg-emerald-100 text-emerald-900" : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300"}`}>{service.name} · {service.tag || `₹${service.base_rate}/${service.rate_unit}`}</Link>)}</div></div>)}
          {catalogQuery.isError && <p role="alert" className="text-xs text-rose-700">Print catalog could not be loaded.</p>}
        </div></div>
        <div className="rounded-3xl bg-amber-50 p-5"><h2 className="font-heading text-lg font-black">Print & Publish Partner</h2><p className="mt-2 text-sm text-slate-600">For schools, coaching centres, teachers, authors and presses. Apply to offer white-label products and manage print requests.</p><Link to="/print-publish/partner" className="mt-4 inline-flex items-center gap-2 rounded-full bg-slate-950 px-4 py-2.5 text-xs font-black text-white">Partner studio <ArrowUpRight className="size-4"/></Link></div>
      </aside>
    </section>
  </main>;
}
