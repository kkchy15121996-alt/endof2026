import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPut } from "@/lib/api";
import { DEFAULT_ECOSYSTEM_HUBS, type EcosystemBrand, type EcosystemHubs, type EcosystemLead, type EcosystemProduct, type EcosystemReel } from "@/lib/ecosystem";

type AdminSettings = { ecosystem_hubs?: EcosystemHubs };
type LeadStatus = "New" | "Contacted" | "Approved" | "Partnered";
const statuses: LeadStatus[] = ["New", "Contacted", "Approved", "Partnered"];
const inputClass = "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm";

function csvCell(value: unknown): string {
  const raw = String(value ?? "");
  const text = /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadLeads(leads: EcosystemLead[]) {
  const columns: (keyof EcosystemLead)[] = ["created_at", "brand", "lead_type", "name", "phone", "email", "city", "organization", "details", "status"];
  const content = [columns.join(","), ...leads.map((lead) => columns.map((column) => csvCell(lead[column])).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "booksdom-kapamart-growth-leads.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

function whatsappUrl(phone: string, lead: EcosystemLead): string {
  const digits = phone.replace(/\D/g, "");
  const brandName = lead.brand === "booksdom" ? "Booksdom" : "KapaMart";
  const message = `Hi ${lead.name}, this is the ${brandName} growth team following up on your ${lead.lead_type} enquiry.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export default function EcosystemHubAdmin() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["admin", "ecosystem-settings"],
    queryFn: () => apiGet<AdminSettings>("/admin/site-settings"),
  });
  const leadQuery = useQuery({
    queryKey: ["admin", "ecosystem-leads"],
    queryFn: () => apiGet<{ leads: EcosystemLead[] }>("/admin/ecosystem/leads"),
  });
  const [hubs, setHubs] = useState<EcosystemHubs>(DEFAULT_ECOSYSTEM_HUBS);
  const [brand, setBrand] = useState<EcosystemBrand>("booksdom");

  useEffect(() => {
    if (settings.data?.ecosystem_hubs) {
      setHubs({
        booksdom: { ...DEFAULT_ECOSYSTEM_HUBS.booksdom, ...settings.data.ecosystem_hubs.booksdom },
        kapamart: { ...DEFAULT_ECOSYSTEM_HUBS.kapamart, ...settings.data.ecosystem_hubs.kapamart },
      });
    }
  }, [settings.data]);

  const save = useMutation({
    mutationFn: () => apiPut("/admin/site-settings", { ecosystem_hubs: hubs }),
    onSuccess: () => {
      toast.success("Booksdom & KapaMart hub content saved");
      void queryClient.invalidateQueries({ queryKey: ["admin", "ecosystem-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["site-settings"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save ecosystem content"),
  });
  const updateLead = useMutation({
    mutationFn: ({ lead_id, status }: { lead_id: string; status: LeadStatus }) => apiPut("/admin/ecosystem/leads", { lead_id, status }),
    onSuccess: () => {
      toast.success("Lead status updated");
      void queryClient.invalidateQueries({ queryKey: ["admin", "ecosystem-leads"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update lead status"),
  });

  const config = hubs[brand];
  const updateConfig = (patch: Partial<typeof config>) => setHubs((current) => ({ ...current, [brand]: { ...current[brand], ...patch } }));
  const updateReel = (index: number, patch: Partial<EcosystemReel>) => updateConfig({ reels: config.reels.map((reel, itemIndex) => itemIndex === index ? { ...reel, ...patch } : reel) });
  const updateProduct = (index: number, patch: Partial<EcosystemProduct>) => updateConfig({ products: config.products.map((product, itemIndex) => itemIndex === index ? { ...product, ...patch } : product) });
  const leads = leadQuery.data?.leads ?? [];

  return (
    <div className="space-y-6" data-testid="ecosystem-hub-admin">
      <header className="rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-emerald-950 p-6 text-white sm:p-8">
        <p className="text-xs font-black uppercase tracking-[.18em] text-amber-300">Super Admin · External URL-only media</p>
        <h2 className="mt-2 font-heading text-3xl font-black">Booksdom & KapaMart Growth & Franchise Hub</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-white/65">Edit public headlines, official storefront URLs, YouTube video IDs and product cards. Only text and HTTPS links are stored; uploads and binary media are not accepted here.</p>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {settings.isError && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">Could not load saved ecosystem settings. {settings.error instanceof Error ? settings.error.message : ""}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2" role="tablist" aria-label="Select ecosystem hub">
            {(["booksdom", "kapamart"] as const).map((item) => <button key={item} type="button" role="tab" aria-selected={brand === item} onClick={() => setBrand(item)} className={`rounded-full px-4 py-2 text-sm font-black ${brand === item ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-600"}`}>{item === "booksdom" ? "Booksdom" : "KapaMart"}</button>)}
          </div>
          <a href={`/ecosystem/${brand}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-sky-700">Preview page <ExternalLink className="size-3" /></a>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-600">Hero headline<Input maxLength={180} value={config.headline} onChange={(event) => updateConfig({ headline: event.target.value })} className="mt-1.5" /></label>
          <label className="text-xs font-bold text-slate-600">Official website URL<Input type="url" required value={config.website_url} onChange={(event) => updateConfig({ website_url: event.target.value })} className="mt-1.5" /></label>
          <label className="text-xs font-bold text-slate-600 sm:col-span-2">Subheadline<Textarea maxLength={500} value={config.subheadline} onChange={(event) => updateConfig({ subheadline: event.target.value })} className="mt-1.5 min-h-20" /></label>
        </div>

        <div className="mt-7 flex items-center justify-between gap-3"><div><h3 className="font-heading text-lg font-black">Promo reels & walkthroughs</h3><p className="text-xs text-slate-500">Paste an 11-character YouTube video ID. Video embeds load on click only.</p></div><Button type="button" variant="outline" size="sm" onClick={() => updateConfig({ reels: [...config.reels, { title: "", youtube_id: "", caption: "" }] })}><Plus className="mr-1 size-4" /> Add reel</Button></div>
        <div className="mt-3 space-y-3">
          {config.reels.map((reel, index) => <div key={index} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_180px_1.2fr_auto]">
            <Input aria-label={`Reel ${index + 1} title`} maxLength={120} placeholder="Reel title" value={reel.title} onChange={(event) => updateReel(index, { title: event.target.value })} />
            <Input aria-label={`Reel ${index + 1} YouTube ID`} maxLength={11} placeholder="YouTube ID" value={reel.youtube_id} onChange={(event) => updateReel(index, { youtube_id: event.target.value.trim() })} />
            <Input aria-label={`Reel ${index + 1} caption`} maxLength={500} placeholder="Short caption" value={reel.caption} onChange={(event) => updateReel(index, { caption: event.target.value })} />
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove reel ${index + 1}`} onClick={() => updateConfig({ reels: config.reels.filter((_, itemIndex) => itemIndex !== index) })}><Trash2 className="size-4 text-rose-600" /></Button>
          </div>)}
        </div>

        <div className="mt-7 flex items-center justify-between gap-3"><div><h3 className="font-heading text-lg font-black">Featured product cards</h3><p className="text-xs text-slate-500">Image and product destinations must be HTTPS URLs; no image files are uploaded.</p></div><Button type="button" variant="outline" size="sm" onClick={() => updateConfig({ products: [...config.products, { title: "", category: "", price: 0, image_url: "", url: config.website_url, coin_reward: 0 }] })}><Plus className="mr-1 size-4" /> Add product</Button></div>
        <div className="mt-3 space-y-3">
          {config.products.map((product, index) => <div key={index} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-2 xl:grid-cols-3">
            <Input aria-label={`Product ${index + 1} title`} maxLength={120} placeholder="Product / collection title" value={product.title} onChange={(event) => updateProduct(index, { title: event.target.value })} />
            <Input aria-label={`Product ${index + 1} category`} maxLength={100} placeholder="Category" value={product.category} onChange={(event) => updateProduct(index, { category: event.target.value })} />
            <Input aria-label={`Product ${index + 1} price`} type="number" min="0" max="5000000" placeholder="Price (₹)" value={product.price} onChange={(event) => updateProduct(index, { price: Number(event.target.value) || 0 })} />
            <Input aria-label={`Product ${index + 1} image URL`} type="url" placeholder="External image URL (HTTPS)" value={product.image_url} onChange={(event) => updateProduct(index, { image_url: event.target.value })} />
            <Input aria-label={`Product ${index + 1} destination URL`} type="url" required placeholder="Product URL (HTTPS)" value={product.url} onChange={(event) => updateProduct(index, { url: event.target.value })} />
            <div className="flex gap-2"><Input aria-label={`Product ${index + 1} KapaCoin reward`} type="number" min="0" max="100000" placeholder="KapaCoins" value={product.coin_reward} onChange={(event) => updateProduct(index, { coin_reward: Number(event.target.value) || 0 })} /><Button type="button" variant="ghost" size="icon" aria-label={`Remove product ${index + 1}`} onClick={() => updateConfig({ products: config.products.filter((_, itemIndex) => itemIndex !== index) })}><Trash2 className="size-4 text-rose-600" /></Button></div>
          </div>)}
        </div>
        <Button type="button" className="mt-5" disabled={save.isPending || settings.isLoading || settings.isError} onClick={() => save.mutate()}><Save className="mr-2 size-4" />{save.isPending ? "Saving…" : "Save hub content"}</Button>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5">
          <div><h3 className="font-heading text-xl font-black">Seller & franchise lead CRM</h3><p className="mt-1 text-xs text-slate-500">{leads.length} inquiries · newest first · contact details visible to Super Admin</p></div>
          <Button type="button" variant="outline" disabled={!leads.length} onClick={() => downloadLeads(leads)}><Download className="mr-2 size-4" /> Export CSV</Button>
        </div>
        {leadQuery.isError ? <p role="alert" className="p-5 text-sm text-rose-700">Could not load ecosystem leads. {leadQuery.error instanceof Error ? leadQuery.error.message : ""}</p> : leadQuery.isLoading ? <p role="status" className="p-5 text-sm text-slate-500">Loading leads…</p> : leads.length ? <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-xs">
          <thead><tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><th className="p-3">Lead</th><th className="p-3">Contact</th><th className="p-3">Territory / business</th><th className="p-3">Enquiry</th><th className="p-3">Status</th><th className="p-3">Follow up</th></tr></thead>
          <tbody>{leads.map((lead) => <tr key={lead.id} className="border-t align-top"><td className="p-3"><p className="font-black">{lead.name}</p><p className="mt-1 text-slate-500">{lead.brand === "booksdom" ? "Booksdom" : "KapaMart"} · {lead.lead_type}</p><p className="mt-1 text-[10px] text-slate-400">{new Date(lead.created_at).toLocaleString()}</p></td><td className="p-3"><a className="font-bold text-sky-700" href={`tel:${lead.phone}`}>{lead.phone}</a>{lead.email && <a className="mt-1 block text-slate-600" href={`mailto:${lead.email}`}>{lead.email}</a>}</td><td className="p-3">{lead.city || "—"}<p className="mt-1 text-slate-500">{lead.organization || "—"}</p></td><td className="max-w-xs whitespace-pre-wrap p-3 text-slate-600">{lead.details || "—"}</td><td className="p-3"><select aria-label={`Status for ${lead.name}`} className={inputClass} value={lead.status} disabled={updateLead.isPending} onChange={(event) => updateLead.mutate({ lead_id: lead.id, status: event.target.value as LeadStatus })}>{statuses.map((status) => <option key={status} value={status}>{status}</option>)}</select></td><td className="p-3"><a href={whatsappUrl(lead.phone, lead)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-full bg-emerald-600 px-3 py-2 font-black text-white hover:bg-emerald-700">WhatsApp ↗</a></td></tr>)}</tbody>
        </table></div> : <p className="p-5 text-sm text-slate-500">No seller or franchise inquiries yet.</p>}
      </section>
    </div>
  );
}
