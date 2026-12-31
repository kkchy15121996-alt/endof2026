import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save, Smartphone, Store } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPut } from "@/lib/api";
import { DEFAULT_FOOTER_ECOSYSTEM_BADGES, mergeFooterEcosystemBadges, type FooterBadge, type FooterBadgeId, type FooterEcosystemBadges } from "@/lib/footerBadges";

type SettingsResponse = { footer_ecosystem_badges?: FooterEcosystemBadges };
const badgeLabels: Record<FooterBadgeId, string> = {
  booksdom: "Booksdom.com Official Badge",
  kapamart: "KapaMart.in Official Badge",
  kapaglobal: "KapaGlobal Mobile & Web App Badge",
};
const inputClass = "mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm";

export default function FooterEcosystemBadgeStudio() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["admin", "footer-ecosystem-badges"],
    queryFn: () => apiGet<SettingsResponse>("/admin/site-settings"),
  });
  const [draft, setDraft] = useState(DEFAULT_FOOTER_ECOSYSTEM_BADGES);

  useEffect(() => {
    if (settings.data?.footer_ecosystem_badges) {
      setDraft(mergeFooterEcosystemBadges(settings.data.footer_ecosystem_badges));
    }
  }, [settings.data]);

  const save = useMutation({
    mutationFn: async () => {
      const saved = await apiPut<SettingsResponse>("/admin/site-settings", { footer_ecosystem_badges: draft });
      if (!saved.footer_ecosystem_badges) {
        throw new Error("The backend deployment does not yet support footer ecosystem badge settings. Try again after the API deploy completes.");
      }
      return saved;
    },
    onSuccess: () => {
      toast.success("Footer ecosystem badges and spotlight saved");
      void queryClient.invalidateQueries({ queryKey: ["admin", "footer-ecosystem-badges"] });
      void queryClient.invalidateQueries({ queryKey: ["site-settings"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save footer ecosystem badges"),
  });

  const updateBadge = (id: FooterBadgeId, patch: Partial<FooterBadge>) => setDraft((current) => ({
    ...current,
    badges: { ...current.badges, [id]: { ...current.badges[id], ...patch } },
  }));
  const badgeIcon = (id: FooterBadgeId) => id === "kapaglobal" ? <Smartphone className="size-5 text-sky-600" /> : <Store className={`size-5 ${id === "booksdom" ? "text-amber-600" : "text-lime-600"}`} />;

  if (settings.isLoading) return <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Loading saved footer badge settings…</p>;
  if (settings.isError) return <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800"><p>Could not load footer badge settings. {settings.error instanceof Error ? settings.error.message : ""}</p><Button type="button" variant="outline" className="mt-3" onClick={() => void settings.refetch()}>Retry</Button></div>;

  return (
    <div className="space-y-5" data-testid="footer-ecosystem-badge-studio">
      <section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-black uppercase tracking-[.16em] text-sky-700">01 · Branding & Promotional Showcase</p>
        <h2 className="mt-2 font-heading text-2xl font-black">Footer App-Store & Play-Store Style Badge Bar</h2>
        <p className="mt-2 max-w-3xl text-sm text-slate-500">Edit the official brand/app badge content and colors. Logos are loaded directly from HTTPS URLs; this studio never uploads or stores image binaries.</p>
        {!settings.data?.footer_ecosystem_badges && <p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">The current API has not deployed footer badge settings yet. You can preview/edit this draft, but saving is disabled until the backend update is live.</p>}
        <label className="mt-5 flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm font-bold">
          <input type="checkbox" checked={draft.spotlight_enabled} onChange={(event) => setDraft((current) => ({ ...current, spotlight_enabled: event.target.checked }))} />
          Show the top promotional spotlight banner
        </label>
        <label className="mt-3 block text-xs font-bold text-slate-600">Spotlight / marquee copy<Textarea maxLength={500} value={draft.spotlight_text} onChange={(event) => setDraft((current) => ({ ...current, spotlight_text: event.target.value }))} className="mt-1.5 min-h-20" /></label>
      </section>

      <div className="grid gap-4 xl:grid-cols-3">
        {(Object.entries(draft.badges) as [FooterBadgeId, FooterBadge][]).map(([id, badge]) => <section key={id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" style={{ borderTopWidth: 4, borderTopColor: badge.accent_color }}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">{badgeIcon(id)}<h3 className="font-heading text-base font-black">{badgeLabels[id]}</h3></div>
            <label className="flex shrink-0 items-center gap-2 text-xs font-bold"><input type="checkbox" checked={badge.enabled} onChange={(event) => updateBadge(id, { enabled: event.target.checked })} />Visible</label>
          </div>
          <div className="mt-4 space-y-3">
            <label className="block text-xs font-bold text-slate-600">Logo URL (external HTTPS)<Input type="url" maxLength={2000} value={badge.logo_url} onChange={(event) => updateBadge(id, { logo_url: event.target.value })} className={inputClass} /></label>
            <label className="block text-xs font-bold text-slate-600">Eyebrow subtitle<Input maxLength={100} value={badge.eyebrow} onChange={(event) => updateBadge(id, { eyebrow: event.target.value })} className={inputClass} /></label>
            <label className="block text-xs font-bold text-slate-600">Brand title<Input maxLength={80} value={badge.title} onChange={(event) => updateBadge(id, { title: event.target.value })} className={inputClass} /></label>
            <label className="block text-xs font-bold text-slate-600">Promotional offer pill<Input maxLength={160} value={badge.offer} onChange={(event) => updateBadge(id, { offer: event.target.value })} className={inputClass} /></label>
            <label className="block text-xs font-bold text-slate-600">{id === "kapaglobal" ? "KapaGlobal website destination" : "Official store destination URL"}<Input type="url" required maxLength={2000} value={badge.destination_url} onChange={(event) => updateBadge(id, { destination_url: event.target.value })} className={inputClass} /></label>
            <label className="block text-xs font-bold text-slate-600">Card gradient / border accent color<div className="mt-1.5 flex h-10 items-center gap-3 rounded-xl border border-slate-200 px-3"><input aria-label={`${badge.title} accent color`} type="color" value={badge.accent_color} onChange={(event) => updateBadge(id, { accent_color: event.target.value })} className="size-7 cursor-pointer rounded border-0 bg-transparent p-0" /><span className="font-mono text-xs uppercase">{badge.accent_color}</span></div></label>
            {id !== "kapaglobal" && <label className="block text-xs font-bold text-slate-600">Growth hub action label<Input maxLength={80} value={badge.hub_label} onChange={(event) => updateBadge(id, { hub_label: event.target.value })} className={inputClass} /></label>}
          </div>
          {id === "kapaglobal" && <p className="mt-3 rounded-xl bg-sky-50 p-3 text-xs leading-relaxed text-sky-800">This card uses the existing PWA install prompt and a quick share link. The destination website is included for browser fallbacks.</p>}
        </section>)}
      </div>
      <Button type="button" disabled={save.isPending || !settings.data?.footer_ecosystem_badges} onClick={() => save.mutate()}><Save className="mr-2 size-4" />{save.isPending ? "Saving…" : "Save Footer Badge Bar"}</Button>
    </div>
  );
}
