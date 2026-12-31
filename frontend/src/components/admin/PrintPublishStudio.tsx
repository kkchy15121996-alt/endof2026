import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ExternalLink, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PrintCatalog, PrintCategory, PrintService } from "@/lib/printCatalog";

type PrintSettings = {
  categories: { name: string; tag: string }[];
  rates: Record<string, { bw_per_page: number; colour_per_page: number }>;
  gsm_multipliers: Record<string, number>;
  binding_cost: Record<string, number>;
  lamination_cost: Record<string, number>;
  quantity_slabs: { min_qty: number; discount_pct: number }[];
  shipping_rules: { label: string; pin_prefix: string; base_fee: number; per_copy_fee: number }[];
  shipping_base: number;
  shipping_per_copy: number;
  gst_pct: number;
  coin_discount_per_coin: number;
  max_coin_discount_pct: number;
  production_whatsapp_number: string;
};
type PrintOrder = { order_id: string; status: string; customer_name: string; institute_name: string; phone: string; cloud_file_url: string; quote: { total: number; quantity: number }; created_at: string };
type PrintPartnerApplication = { id: string; institute_name: string; contact_name: string; email: string; phone: string; storefront_url: string; services: string[]; status: string };

const fieldClass = "h-10 rounded-lg border border-slate-200 px-3 text-sm";

export default function PrintPublishStudio() {
  const client = useQueryClient();
  const settingsQuery = useQuery({ queryKey: ["admin", "print-publish", "settings"], queryFn: () => apiGet<PrintSettings>("/print/settings") });
  const ordersQuery = useQuery({ queryKey: ["admin", "print-publish", "orders"], queryFn: () => apiGet<PrintOrder[]>("/admin/print-publish/orders") });
  const partnersQuery = useQuery({ queryKey: ["admin", "print-publish", "partners"], queryFn: () => apiGet<PrintPartnerApplication[]>("/admin/print-publish/partners") });
  const catalogQuery = useQuery({ queryKey: ["admin", "print-publish", "catalog"], queryFn: () => apiGet<PrintCatalog>("/admin/print-publish/catalog") });
  const [settings, setSettings] = useState<PrintSettings | null>(null);
  const [catalogDraft, setCatalogDraft] = useState<PrintCatalog | null>(null);
  const draft = settings ?? settingsQuery.data ?? null;
  const catalog = catalogDraft ?? catalogQuery.data ?? null;
  const refresh = () => {
    setSettings(null);
    void client.invalidateQueries({ queryKey: ["admin", "print-publish"] });
    void client.invalidateQueries({ queryKey: ["print-publish", "settings"] });
  };
  const save = useMutation({
    mutationFn: (payload: PrintSettings) => apiPut<PrintSettings>("/admin/print-publish/settings", payload),
    onSuccess: (result) => { setSettings(result); refresh(); toast.success("Print services and rates saved"); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save print settings"),
  });
  const saveCatalog = useMutation({
    mutationFn: (payload: PrintCatalog) => apiPut<PrintCatalog>("/admin/print-publish/catalog", payload),
    onSuccess: (result) => {
      setCatalogDraft(result);
      void client.invalidateQueries({ queryKey: ["admin", "print-publish", "catalog"] });
      void client.invalidateQueries({ queryKey: ["print-publish", "catalog"] });
      toast.success("Print catalog saved");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save print catalog"),
  });
  const approve = useMutation({
    mutationFn: (id: string) => apiPost(`/admin/print-publish/partners/${id}/approve`),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ["admin", "print-publish", "partners"] }); toast.success("Partner application approved"); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not approve partner"),
  });
  const reviewOrder = useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: "approved" | "rejected" }) => apiPost(`/admin/print-publish/orders/${orderId}/status`, { status }),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ["admin", "print-publish", "orders"] }); toast.success("Print order status updated"); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update print order"),
  });
  if (!draft) return <div className="rounded-2xl border bg-white p-6 text-sm text-slate-500">{settingsQuery.isError ? "Print settings failed to load. Refresh and try again." : "Loading print settings…"}</div>;
  const updateRate = (size: string, key: "bw_per_page" | "colour_per_page", value: number) => setSettings({
    ...draft,
    rates: { ...draft.rates, [size]: { ...draft.rates[size], [key]: value } },
  });
  const updateRateMap = (mapKey: "gsm_multipliers" | "binding_cost" | "lamination_cost", key: string, value: number) => setSettings({
    ...draft,
    [mapKey]: { ...draft[mapKey], [key]: value },
  });
  const updateCatalogCategory = (categoryId: string, patch: Partial<PrintCategory>) => {
    if (!catalog) return;
    setCatalogDraft({ categories: catalog.categories.map((category) => category.id === categoryId ? { ...category, ...patch } : category) });
  };
  const updateCatalogService = (categoryId: string, serviceId: string, patch: Partial<PrintService>) => {
    if (!catalog) return;
    setCatalogDraft({ categories: catalog.categories.map((category) => category.id === categoryId ? {
      ...category,
      services: category.services.map((service) => service.id === serviceId ? { ...service, ...patch } : service),
    } : category) });
  };
  const moveCatalogItem = <T,>(items: T[], index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= items.length) return items;
    const result = [...items];
    [result[index], result[target]] = [result[target], result[index]];
    return result;
  };
  const addCatalogCategory = () => {
    if (!catalog) return;
    const id = `new-category-${Date.now()}`;
    setCatalogDraft({ categories: [...catalog.categories, { id, slug: id, name: "New category", icon: "FileText", thumbnail_url: "", tag: "", active: true, base_rate: 0, services: [] }] });
  };
  const addCatalogService = (categoryId: string) => {
    if (!catalog) return;
    const id = `new-service-${Date.now()}`;
    setCatalogDraft({ categories: catalog.categories.map((category) => category.id === categoryId ? {
      ...category,
      services: [...category.services, { id, slug: id, name: "New print service", icon: category.icon, thumbnail_url: "", rate_unit: "page", base_rate: 0, bw_per_page: 0, colour_per_page: 0, tag: "", active: true }],
    } : category) });
  };

  return <div className="space-y-6">
    <section className="rounded-2xl border bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-heading text-xl font-black">06 · Print & Publish POD Studio</h2><p className="mt-1 text-sm text-slate-500">Edit services, Chaitanya-style rate inputs, delivery charges and production contact. Uploaded files are never accepted or stored.</p></div><Button onClick={() => save.mutate(draft)} disabled={save.isPending}><Save className="mr-2 size-4"/>{save.isPending ? "Saving…" : "Save print settings"}</Button></div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(["A5", "B5", "A4"] as const).map((size) => <div key={size} className="rounded-xl border bg-slate-50 p-3"><h3 className="font-bold">{size} printing rate per page (₹)</h3><div className="mt-2 grid grid-cols-2 gap-2"><label className="text-[11px] font-semibold">B&W<Input className="mt-1" type="number" min={0} step="0.01" value={draft.rates[size]?.bw_per_page ?? 0} onChange={(e) => updateRate(size, "bw_per_page", Number(e.target.value))}/></label><label className="text-[11px] font-semibold">Colour<Input className="mt-1" type="number" min={0} step="0.01" value={draft.rates[size]?.colour_per_page ?? 0} onChange={(e) => updateRate(size, "colour_per_page", Number(e.target.value))}/></label></div></div>)}
        <label className="text-xs font-bold">Default shipping base (₹)<Input className="mt-1" type="number" min={0} value={draft.shipping_base} onChange={(e) => { const value = Number(e.target.value); setSettings({ ...draft, shipping_base: value, shipping_rules: draft.shipping_rules.map((rule, index) => index === 0 && !rule.pin_prefix ? { ...rule, base_fee: value } : rule) }); }}/></label>
        <label className="text-xs font-bold">Default shipping per copy (₹)<Input className="mt-1" type="number" min={0} value={draft.shipping_per_copy} onChange={(e) => { const value = Number(e.target.value); setSettings({ ...draft, shipping_per_copy: value, shipping_rules: draft.shipping_rules.map((rule, index) => index === 0 && !rule.pin_prefix ? { ...rule, per_copy_fee: value } : rule) }); }}/></label>
        <label className="text-xs font-bold">GST (%)<Input className="mt-1" type="number" min={0} max={100} value={draft.gst_pct} onChange={(e) => setSettings({ ...draft, gst_pct: Number(e.target.value) })}/></label>
        <label className="text-xs font-bold sm:col-span-2">Production WhatsApp number<Input className="mt-1" type="tel" value={draft.production_whatsapp_number} onChange={(e) => setSettings({ ...draft, production_whatsapp_number: e.target.value })} placeholder="Country code + number"/></label>
        <label className="text-xs font-bold">₹ discount per KapaCoin<Input className="mt-1" type="number" min={0} step="0.01" value={draft.coin_discount_per_coin} onChange={(e) => setSettings({ ...draft, coin_discount_per_coin: Number(e.target.value) })}/></label>
        <label className="text-xs font-bold">Maximum coin discount (%)<Input className="mt-1" type="number" min={0} max={100} value={draft.max_coin_discount_pct} onChange={(e) => setSettings({ ...draft, max_coin_discount_pct: Number(e.target.value) })}/></label>
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border p-3"><h3 className="font-bold">Paper GSM multipliers</h3><div className="mt-2 grid grid-cols-2 gap-2">{["70", "80", "90", "100", "300"].map((gsm) => <label key={gsm} className="text-[11px] font-semibold">{gsm} GSM<Input className="mt-1" type="number" min={0.01} step="0.01" value={draft.gsm_multipliers[gsm] ?? 1} onChange={(e) => updateRateMap("gsm_multipliers", gsm, Number(e.target.value))}/></label>)}</div></div>
        <div className="rounded-xl border p-3"><h3 className="font-bold">Binding price per copy (₹)</h3><div className="mt-2 space-y-2">{Object.entries({ none: "None", staple: "Staple", perfect: "Perfect", spiral: "Spiral" }).map(([key, label]) => <label key={key} className="flex items-center justify-between gap-2 text-[11px] font-semibold">{label}<Input className="max-w-28" type="number" min={0} value={draft.binding_cost[key] ?? 0} onChange={(e) => updateRateMap("binding_cost", key, Number(e.target.value))}/></label>)}</div><h3 className="mt-4 font-bold">Lamination per copy (₹)</h3><div className="mt-2 space-y-2">{Object.entries({ none: "None", cover: "Cover", both_sides: "Both sides" }).map(([key, label]) => <label key={key} className="flex items-center justify-between gap-2 text-[11px] font-semibold">{label}<Input className="max-w-28" type="number" min={0} value={draft.lamination_cost[key] ?? 0} onChange={(e) => updateRateMap("lamination_cost", key, Number(e.target.value))}/></label>)}</div></div>
        <div className="rounded-xl border p-3"><div className="flex items-center justify-between gap-2"><h3 className="font-bold">Quantity discount slabs</h3><Button variant="outline" size="sm" onClick={() => setSettings({ ...draft, quantity_slabs: [...draft.quantity_slabs, { min_qty: 25, discount_pct: 5 }] })}><Plus className="size-4"/></Button></div><div className="mt-2 space-y-2">{draft.quantity_slabs.map((slab, index) => <div key={index} className="grid grid-cols-[1fr_1fr_auto] gap-1"><Input aria-label="Minimum quantity" type="number" min={1} value={slab.min_qty} onChange={(e) => setSettings({ ...draft, quantity_slabs: draft.quantity_slabs.map((row, i) => i === index ? { ...row, min_qty: Number(e.target.value) } : row) })}/><Input aria-label="Discount percent" type="number" min={0} max={100} value={slab.discount_pct} onChange={(e) => setSettings({ ...draft, quantity_slabs: draft.quantity_slabs.map((row, i) => i === index ? { ...row, discount_pct: Number(e.target.value) } : row) })}/><Button variant="outline" size="sm" onClick={() => setSettings({ ...draft, quantity_slabs: draft.quantity_slabs.filter((_, i) => i !== index) })}>×</Button></div>)}</div><p className="mt-2 text-[10px] text-slate-500">Each row is minimum copies and discount percentage.</p></div>
      </div>
      <div className="mt-5 rounded-xl border p-3"><div className="flex items-center justify-between gap-2"><div><h3 className="font-bold">PIN-prefix shipping rules</h3><p className="text-[10px] text-slate-500">The longest matching PIN prefix is applied; leave blank for the default zone.</p></div><Button variant="outline" size="sm" onClick={() => setSettings({ ...draft, shipping_rules: [...draft.shipping_rules, { label: "New zone", pin_prefix: "", base_fee: 60, per_copy_fee: 4 }] })}><Plus className="mr-1 size-4"/>Add zone</Button></div><div className="mt-3 space-y-2">{draft.shipping_rules.map((rule, index) => <div key={index} className="grid gap-2 sm:grid-cols-4"><Input aria-label="Shipping zone label" value={rule.label} onChange={(e) => setSettings({ ...draft, shipping_rules: draft.shipping_rules.map((row, i) => i === index ? { ...row, label: e.target.value } : row) })} placeholder="Zone name"/><Input aria-label="PIN prefix" inputMode="numeric" value={rule.pin_prefix} onChange={(e) => setSettings({ ...draft, shipping_rules: draft.shipping_rules.map((row, i) => i === index ? { ...row, pin_prefix: e.target.value.replace(/\D/g, "") } : row) })} placeholder="PIN prefix or blank"/><Input aria-label="Base shipping fee" type="number" min={0} value={rule.base_fee} onChange={(e) => setSettings({ ...draft, shipping_rules: draft.shipping_rules.map((row, i) => i === index ? { ...row, base_fee: Number(e.target.value) } : row) })} placeholder="Base fee"/><div className="flex gap-2"><Input aria-label="Per copy shipping fee" type="number" min={0} value={rule.per_copy_fee} onChange={(e) => setSettings({ ...draft, shipping_rules: draft.shipping_rules.map((row, i) => i === index ? { ...row, per_copy_fee: Number(e.target.value) } : row) })} placeholder="Per copy"/><Button variant="outline" size="sm" onClick={() => setSettings({ ...draft, shipping_rules: draft.shipping_rules.filter((_, i) => i !== index) })}>×</Button></div></div>)}</div></div>
    </section>
    <section className="rounded-2xl border bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-heading text-xl font-black">Print catalog · 7 service categories</h2><p className="mt-1 text-sm text-slate-500">Manage menu order, service links, visible rates and external thumbnails. Only HTTPS image links are accepted; files are never uploaded here.</p></div><div className="flex gap-2"><Button variant="outline" onClick={addCatalogCategory} disabled={!catalog}><Plus className="mr-1 size-4"/>Add category</Button><Button onClick={() => catalog && saveCatalog.mutate(catalog)} disabled={!catalog || saveCatalog.isPending}><Save className="mr-1 size-4"/>{saveCatalog.isPending ? "Saving…" : "Save catalog"}</Button></div></div>
      {catalogQuery.isError ? <p role="alert" className="mt-4 text-sm text-rose-700">Print catalog failed to load. Refresh and try again.</p> : !catalog ? <p className="mt-4 text-sm text-slate-500">Loading catalog…</p> : <div className="mt-5 space-y-4">
        {catalog.categories.map((category, categoryIndex) => <article key={category.id} className="rounded-2xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-start gap-2"><div className="grid flex-1 gap-2 sm:grid-cols-2">
            <label className="text-[11px] font-bold">Category name<Input className="mt-1" value={category.name} onChange={(e) => updateCatalogCategory(category.id, { name: e.target.value })}/></label>
            <label className="text-[11px] font-bold">Category slug<Input className="mt-1" value={category.slug} onChange={(e) => updateCatalogCategory(category.id, { slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}/></label>
            <label className="text-[11px] font-bold">Category badge / starting rate<Input className="mt-1" value={category.tag} onChange={(e) => updateCatalogCategory(category.id, { tag: e.target.value })} placeholder="From ₹..."/></label>
            <label className="text-[11px] font-bold">Category base rate (₹)<Input className="mt-1" type="number" min={0} step="0.01" value={category.base_rate ?? 0} onChange={(e) => updateCatalogCategory(category.id, { base_rate: Number(e.target.value) })}/></label>
            <label className="text-[11px] font-bold">Icon name<Input className="mt-1" value={category.icon} onChange={(e) => updateCatalogCategory(category.id, { icon: e.target.value })} placeholder="FileText, BookOpen, Gift..."/></label>
            <label className="text-[11px] font-bold">External thumbnail HTTPS URL<Input className="mt-1" value={category.thumbnail_url} onChange={(e) => updateCatalogCategory(category.id, { thumbnail_url: e.target.value })} placeholder="https://..."/></label>
          </div><div className="flex items-center gap-1 pt-5">
            <Button aria-label="Move category up" variant="outline" size="sm" disabled={categoryIndex === 0} onClick={() => setCatalogDraft({ categories: moveCatalogItem(catalog.categories, categoryIndex, -1) })}><ArrowUp className="size-4"/></Button>
            <Button aria-label="Move category down" variant="outline" size="sm" disabled={categoryIndex === catalog.categories.length - 1} onClick={() => setCatalogDraft({ categories: moveCatalogItem(catalog.categories, categoryIndex, 1) })}><ArrowDown className="size-4"/></Button>
            <Button aria-label="Remove category" variant="outline" size="sm" onClick={() => setCatalogDraft({ categories: catalog.categories.filter((item) => item.id !== category.id) })}><Trash2 className="size-4"/></Button>
            <label className="ml-1 flex items-center gap-1 text-[10px] font-bold"><input type="checkbox" checked={category.active} onChange={(e) => updateCatalogCategory(category.id, { active: e.target.checked })}/>Active</label>
          </div></div>
          <div className="mt-4 flex items-center justify-between"><h3 className="font-bold">{category.services.length} services</h3><Button variant="outline" size="sm" onClick={() => addCatalogService(category.id)}><Plus className="mr-1 size-4"/>Add service</Button></div>
          <div className="mt-2 space-y-2">{category.services.map((service, serviceIndex) => <div key={service.id} className="rounded-xl bg-slate-50 p-3">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-[10px] font-bold">Service name<Input className="mt-1 h-9" value={service.name} onChange={(e) => updateCatalogService(category.id, service.id, { name: e.target.value })}/></label>
              <label className="text-[10px] font-bold">Service slug<Input className="mt-1 h-9" value={service.slug} onChange={(e) => updateCatalogService(category.id, service.id, { slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}/></label>
              <label className="text-[10px] font-bold">Rate unit<select className={`${fieldClass} mt-1 w-full`} value={service.rate_unit} onChange={(e) => updateCatalogService(category.id, service.id, { rate_unit: e.target.value as "page" | "item" })}><option value="page">Per page</option><option value="item">Per item</option></select></label>
              <label className="text-[10px] font-bold">Icon name<Input className="mt-1 h-9" value={service.icon} onChange={(e) => updateCatalogService(category.id, service.id, { icon: e.target.value })}/></label>
              <label className="text-[10px] font-bold">Base rate (₹)<Input className="mt-1 h-9" type="number" min={0} step="0.01" value={service.base_rate} onChange={(e) => updateCatalogService(category.id, service.id, { base_rate: Number(e.target.value) })}/></label>
              {service.rate_unit === "page" && <><label className="text-[10px] font-bold">B&W / page (₹)<Input className="mt-1 h-9" type="number" min={0} step="0.01" value={service.bw_per_page} onChange={(e) => updateCatalogService(category.id, service.id, { bw_per_page: Number(e.target.value) })}/></label><label className="text-[10px] font-bold">Colour / page (₹)<Input className="mt-1 h-9" type="number" min={0} step="0.01" value={service.colour_per_page} onChange={(e) => updateCatalogService(category.id, service.id, { colour_per_page: Number(e.target.value) })}/></label></>}
              <label className="text-[10px] font-bold">Rate label / tag<Input className="mt-1 h-9" value={service.tag} onChange={(e) => updateCatalogService(category.id, service.id, { tag: e.target.value })} placeholder="From ₹..."/></label>
              <label className="text-[10px] font-bold">External image URL<Input className="mt-1 h-9" value={service.thumbnail_url} onChange={(e) => updateCatalogService(category.id, service.id, { thumbnail_url: e.target.value })} placeholder="https://..."/></label>
            </div>
            <div className="mt-2 flex items-center gap-1"><Button aria-label={`Move ${service.name} up`} variant="outline" size="sm" disabled={serviceIndex === 0} onClick={() => setCatalogDraft({ categories: catalog.categories.map((item) => item.id === category.id ? { ...item, services: moveCatalogItem(item.services, serviceIndex, -1) } : item) })}><ArrowUp className="size-4"/></Button><Button aria-label={`Move ${service.name} down`} variant="outline" size="sm" disabled={serviceIndex === category.services.length - 1} onClick={() => setCatalogDraft({ categories: catalog.categories.map((item) => item.id === category.id ? { ...item, services: moveCatalogItem(item.services, serviceIndex, 1) } : item) })}><ArrowDown className="size-4"/></Button><Button aria-label={`Delete ${service.name}`} variant="outline" size="sm" onClick={() => setCatalogDraft({ categories: catalog.categories.map((item) => item.id === category.id ? { ...item, services: item.services.filter((entry) => entry.id !== service.id) } : item) })}><Trash2 className="size-4"/></Button><label className="ml-2 flex items-center gap-1 text-[10px] font-bold"><input type="checkbox" checked={service.active} onChange={(e) => updateCatalogService(category.id, service.id, { active: e.target.checked })}/>Active</label></div>
          </div>)}</div>
        </article>)}
      </div>}
    </section>
    <section className="rounded-2xl border bg-white p-5 shadow-sm"><h2 className="font-heading text-lg font-black">Print orders · {ordersQuery.data?.length ?? 0}</h2>{ordersQuery.isError ? <p className="mt-3 text-sm text-rose-700">Could not load print orders.</p> : <div className="mt-3 space-y-2">{(ordersQuery.data ?? []).map((order) => <article key={order.order_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm"><div><p className="font-black">{order.order_id} · {order.institute_name || order.customer_name}</p><p className="text-xs text-slate-500">{order.phone} · {order.quote?.quantity} copies · ₹{order.quote?.total} · {order.status}</p></div><div className="flex flex-wrap gap-2"><a href={order.cloud_file_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-bold text-indigo-700">Open cloud PDF <ExternalLink className="size-3.5"/></a>{["pending_review", "pending_invoice"].includes(order.status) && <><Button size="sm" disabled={reviewOrder.isPending} onClick={() => reviewOrder.mutate({ orderId: order.order_id, status: "approved" })}>Approve</Button><Button variant="outline" size="sm" disabled={reviewOrder.isPending} onClick={() => reviewOrder.mutate({ orderId: order.order_id, status: "rejected" })}>Reject</Button></>}</div></article>)}</div>}</section>
    <section className="rounded-2xl border bg-white p-5 shadow-sm"><h2 className="flex items-center gap-2 font-heading text-lg font-black"><ShieldCheck className="size-5 text-emerald-700"/>Print partner applications</h2>{partnersQuery.isError ? <p className="mt-3 text-sm text-rose-700">Could not load partner applications.</p> : <div className="mt-3 space-y-2">{(partnersQuery.data ?? []).map((partner) => <article key={partner.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm"><div><p className="font-black">{partner.institute_name} · {partner.status}</p><p className="text-xs text-slate-500">{partner.contact_name} · {partner.email} · {partner.phone}</p><p className="text-xs text-slate-500">{partner.services.join(", ")}</p></div><div className="flex gap-2">{partner.storefront_url && <a href={partner.storefront_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-bold">Store <ExternalLink className="size-3.5"/></a>}{partner.status !== "approved" && <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate(partner.id)}>Approve</Button>}</div></article>)}{!partnersQuery.data?.length && <p className="text-sm text-slate-500">No applications yet.</p>}</div>}</section>
  </div>;
}
