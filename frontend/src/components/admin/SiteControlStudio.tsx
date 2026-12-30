import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiGet, apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PORTAL_ACL_ACTIONS,
  PORTAL_ACL_MODULES,
  PORTAL_ACL_ROLES,
  SITE_UI_CONTROLS,
  type PortalAcl,
  type UiControls,
} from "@/lib/siteControls";

type ControlSettings = {
  ui_controls?: UiControls;
  portal_acl?: PortalAcl;
};

const controlDefaults = (): UiControls => Object.fromEntries(
  SITE_UI_CONTROLS.flatMap(({ key, label }) => [[key, true], [`${key}_label`, label]]),
);

export default function SiteControlStudio() {
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ["admin", "site-control-settings"],
    queryFn: () => apiGet<ControlSettings>("/admin/site-settings"),
  });
  const { data } = settings;
  const [controls, setControls] = useState<UiControls>(controlDefaults);
  const [acl, setAcl] = useState<PortalAcl>({});

  useEffect(() => {
    if (!data) return;
    setControls({ ...controlDefaults(), ...data.ui_controls });
    setAcl(data.portal_acl ?? {});
  }, [data]);

  const save = useMutation({
    mutationFn: () => apiPut("/admin/site-settings", { ui_controls: controls, portal_acl: acl }),
    onSuccess: () => {
      toast.success("Site visibility and portal access saved");
      void qc.invalidateQueries({ queryKey: ["admin", "site-control-settings"] });
      void qc.invalidateQueries({ queryKey: ["site-settings"] });
      void qc.invalidateQueries({ queryKey: ["site"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save site controls"),
  });

  const setPermission = (role: string, module: string, action: string, enabled: boolean) => {
    setAcl((current) => ({
      ...current,
      [role]: {
        ...current[role],
        [module]: {
          can_view: false,
          can_create: false,
          can_edit: false,
          can_delete: false,
          ...current[role]?.[module],
          [action]: enabled,
        },
      },
    }));
  };

  if (settings.isError) return (
    <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
      <p>Could not load site visibility and portal permissions: {settings.error instanceof Error ? settings.error.message : "Unknown error"}</p>
      <Button type="button" variant="outline" className="mt-3" onClick={() => void settings.refetch()}>Retry loading settings</Button>
    </div>
  );
  if (settings.isLoading) return <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Loading saved site and portal permissions…</p>;

  return (
    <div className="space-y-5" data-testid="site-control-studio">
      <section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="font-heading text-xl font-bold">Dynamic Site Buttons</h2>
          <p className="mt-1 text-sm text-slate-500">Turn each supported site control on or off, or change its visible label.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead><tr className="border-b text-xs uppercase tracking-wide text-slate-500"><th className="px-3 py-2">Control / Location</th><th className="px-3 py-2">Visible</th><th className="px-3 py-2">Display label</th></tr></thead>
            <tbody>{SITE_UI_CONTROLS.map(({ key, label, area }) => (
              <tr key={key} id={`ui-control-${key}`} className="border-b last:border-0">
                <td className="px-3 py-3"><span className="block font-semibold">{label}</span><span className="text-xs text-slate-500">{area} · <code>{key}</code></span></td>
                <td className="px-3 py-3"><input aria-label={`Show ${label}`} type="checkbox" checked={controls[key] !== false} onChange={(event) => setControls((current) => ({ ...current, [key]: event.target.checked }))} /></td>
                <td className="px-3 py-3"><Input aria-label={`Rename ${label}`} maxLength={80} value={typeof controls[`${key}_label`] === "string" ? controls[`${key}_label`] as string : label} onChange={(event) => setControls((current) => ({ ...current, [`${key}_label`]: event.target.value }))} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-violet-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="font-heading text-xl font-bold">Partner, Seller, Vendor & Affiliate Access</h2>
          <p className="mt-1 text-sm text-slate-500">Set which portal areas each role can view, create, edit, or delete. Account ownership and backend authentication checks remain in force.</p>
        </div>
        <div className="space-y-5">
          {PORTAL_ACL_ROLES.map((role) => (
            <div key={role.key} id={`portal-acl-${role.key}`} className="overflow-hidden rounded-xl border border-slate-200">
              <h3 className="bg-slate-50 px-4 py-3 text-sm font-bold">{role.label}</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-sm">
                  <thead><tr className="border-b text-xs uppercase tracking-wide text-slate-500"><th className="px-3 py-2">Portal function</th>{PORTAL_ACL_ACTIONS.map((action) => <th key={action.key} className="px-3 py-2 text-center">{action.label}</th>)}</tr></thead>
                  <tbody>{PORTAL_ACL_MODULES.map((module) => (
                    <tr key={module.key} id={`portal-acl-${role.key}-${module.key}`} className="border-b last:border-0">
                      <td className="px-3 py-2 font-medium">{module.label}</td>
                      {PORTAL_ACL_ACTIONS.map((action) => (
                        <td key={action.key} className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${role.label}: ${action.label} ${module.label}`}
                            checked={Boolean(acl[role.key]?.[module.key]?.[action.key])}
                            onChange={(event) => setPermission(role.key, module.key, action.key, event.target.checked)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </section>
      <Button type="button" disabled={!data || save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? "Saving…" : "Save Dynamic Controls & Portal Permissions"}
      </Button>
    </div>
  );
}
