import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, BadgeCheck, Printer } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import TaxVaultPanel from "@/components/TaxVaultPanel";
import HelpSupportLink from "@/components/HelpSupportLink";

export default function PrintPartner() {
  const client = useQueryClient();
  const { data: me } = useMe();
  const profileQuery = useQuery({ queryKey: ["print-partner", "profile", me?.id], queryFn: () => apiGet<{ application: { status: string; institute_name: string; storefront_url: string; upi_id?: string } | null }>("/print/partner/me"), enabled: Boolean(me) });
  const [submitted, setSubmitted] = useState("");
  const [partnerProfile, setPartnerProfile] = useState({ storefront_url: "", upi_id: "" });
  const [form, setForm] = useState({ institute_name: "", contact_name: me?.name ?? "", email: me?.email ?? "", phone: "", storefront_url: "", services: "Books & Study Modules, Notebooks" });
  const apply = useMutation({
    mutationFn: () => apiPost<{ application_id: string }>("/print/partners/apply", {
      ...form,
      services: form.services.split(",").map((value) => value.trim()).filter(Boolean),
    }),
    onSuccess: (result) => { setSubmitted(result.application_id); toast.success("Print partner application submitted"); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not submit application"),
  });
  const saveProfile = useMutation({
    mutationFn: () => apiPut("/print/partner/profile", partnerProfile),
    onSuccess: () => { void profileQuery.refetch(); toast.success("Print partner profile saved"); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save partner profile"),
  });
  useEffect(() => {
    if (profileQuery.data?.application) setPartnerProfile({
      storefront_url: profileQuery.data.application.storefront_url || "",
      upi_id: profileQuery.data.application.upi_id || "",
    });
  }, [profileQuery.data]);
  useEffect(() => {
    if (me) setForm((current) => ({
      ...current,
      contact_name: current.contact_name || me.name,
      email: current.email || me.email,
    }));
  }, [me?.id, me?.email, me?.name]);
  useEffect(() => {
    if (profileQuery.data?.application?.status === "approved") void client.invalidateQueries({ queryKey: ["me"] });
  }, [profileQuery.data?.application?.status, client]);
  const field = "mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-400";
  if (profileQuery.data?.application?.status === "approved") return <main className="mx-auto max-w-4xl space-y-5 px-4 py-8">
    <header className="rounded-3xl bg-gradient-to-r from-indigo-950 to-emerald-900 p-7 text-white"><p className="text-xs font-black uppercase tracking-widest text-emerald-200">Approved print partner</p><h1 className="mt-2 font-heading text-3xl font-black">{profileQuery.data.application.institute_name}</h1><p className="mt-2 text-sm text-white/75">Your print partner application is approved. Keep product media and print files at your external cloud host.</p><div className="mt-4 flex flex-wrap gap-2"><Link to="/partner" className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-xs font-black text-indigo-950">Open Partner Portal<ArrowUpRight className="size-4"/></Link><HelpSupportLink forcedRole="print_partner" className="border border-white/25 bg-white/10 text-white hover:bg-white/20"/></div></header>
    <TaxVaultPanel />
    <form onSubmit={(event) => { event.preventDefault(); saveProfile.mutate(); }} className="grid gap-4 rounded-3xl border bg-white p-6 sm:grid-cols-2"><h2 className="font-heading text-xl font-black sm:col-span-2">Storefront & payout details</h2><label className="text-xs font-bold sm:col-span-2">Public storefront or cloud catalog URL<input type="url" className={field} value={partnerProfile.storefront_url} onChange={(e) => setPartnerProfile({ ...partnerProfile, storefront_url: e.target.value })}/></label><label className="text-xs font-bold">UPI ID for payout requests<input className={field} value={partnerProfile.upi_id} onChange={(e) => setPartnerProfile({ ...partnerProfile, upi_id: e.target.value })} placeholder="name@bank"/></label><button disabled={saveProfile.isPending} className="self-end rounded-xl bg-indigo-700 px-4 py-3 text-sm font-black text-white">{saveProfile.isPending ? "Saving…" : "Save details"}</button><p className="text-xs text-slate-500 sm:col-span-2">Payout account information is restricted to this approved partner and Super Admin. Contact the print team for royalty statements.</p></form>
  </main>;
  if (submitted) return <main className="mx-auto max-w-2xl rounded-3xl border bg-white p-8 text-center shadow-xl"><BadgeCheck className="mx-auto size-12 text-emerald-600"/><h1 className="mt-4 font-heading text-2xl font-black">Application received</h1><p className="mt-2 text-sm text-slate-500">Reference {submitted}. The Super Admin will review your print services and activate your partner access.</p><Link to="/print-publish" className="mt-5 inline-flex items-center gap-2 rounded-full bg-indigo-700 px-5 py-3 text-sm font-black text-white">Back to Print & Publish<ArrowUpRight className="size-4"/></Link></main>;
  return <main className="mx-auto max-w-4xl space-y-5 px-4 py-8">
    <header className="rounded-3xl bg-gradient-to-r from-indigo-950 to-emerald-900 p-7 text-white"><p className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-emerald-200"><Printer className="size-4"/>Partner onboarding</p><h1 className="mt-3 font-heading text-3xl font-black">Print & Publish Partner</h1><p className="mt-2 text-sm text-white/75">For schools, coaching centres, teachers, authors and presses. Submit service and storefront details for review.</p><div className="mt-4 flex flex-wrap gap-2"><Link to="/login?role=print_partner" className="inline-flex rounded-full border border-white/30 px-4 py-2 text-xs font-black text-white">Already approved? Sign in</Link><HelpSupportLink forcedRole="print_partner" className="border border-white/25 bg-white/10 text-white hover:bg-white/20"/></div></header>
    <form onSubmit={(event) => { event.preventDefault(); apply.mutate(); }} className="grid gap-4 rounded-3xl border bg-white p-6 sm:grid-cols-2">
      <label className="text-xs font-bold">Institute / press name<input required className={field} value={form.institute_name} onChange={(e) => setForm({ ...form, institute_name: e.target.value })}/></label>
      <label className="text-xs font-bold">Contact person<input required className={field} value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })}/></label>
      <label className="text-xs font-bold">Email<input required type="email" className={field} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}/></label>
      <label className="text-xs font-bold">Phone<input required type="tel" className={field} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })}/></label>
      <label className="text-xs font-bold sm:col-span-2">Storefront / catalog URL (optional)<input type="url" className={field} value={form.storefront_url} onChange={(e) => setForm({ ...form, storefront_url: e.target.value })} placeholder="https://your-site.example"/></label>
      <label className="text-xs font-bold sm:col-span-2">Services (comma-separated)<input className={field} value={form.services} onChange={(e) => setForm({ ...form, services: e.target.value })}/></label>
      <button type="submit" disabled={apply.isPending} className="h-11 rounded-xl bg-indigo-700 text-sm font-black text-white disabled:opacity-60 sm:col-span-2">{apply.isPending ? "Submitting…" : "Submit for review"}</button>
      <p className="text-xs leading-relaxed text-slate-500 sm:col-span-2">Approved accounts can use the existing Partner Portal. Keep print PDFs and media in your cloud drive; this application accepts only links and text metadata.</p>
    </form>
  </main>;
}
