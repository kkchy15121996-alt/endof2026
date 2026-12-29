import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, MapPin, Plus, Send, Trash2, Truck } from "lucide-react";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { errDetail, inr } from "@/lib/checkout";
import type { CarrierCatalogue, CarrierInfo, ConnectResult, DeliveryCharge, DeliveryGroup, HyperlocalQuote, ShipCallback, ShippingSettings, TestResult } from "@/lib/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CopyBox, StatusPill, Stat, TextField, Toggle, panel } from "@/components/admin/kit";

type Section = Exclude<keyof ShippingSettings, "stats" | "courier_partners">;
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
const CHARGE_TYPES: [DeliveryCharge["charge_type"], string][] = [["flat", "Flat rate"], ["free", "Free shipping"], ["per_item", "Per item"], ["weight_tier", "Per 500 g"]];

function useSaveSection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Record<Section, unknown>>) => apiPut<ShippingSettings>("/admin/shipping/settings", body),
    onSuccess: (r) => { qc.setQueryData(["admin", "shipping", "settings"], r); toast.success("Shipping settings saved"); },
    onError: (e) => toast.error(errDetail(e, "Could not save")),
  });
}

function SaveBar({ onSave, pending, testId }: { onSave: () => void; pending: boolean; testId: string }) {
  return <button type="button" onClick={onSave} disabled={pending} data-testid={testId} className="mt-5 rounded-full bg-sky-600 px-6 py-2 text-sm font-semibold text-white disabled:opacity-50">{pending ? "Saving…" : "Save"}</button>;
}

function CarrierCard({ info, s }: { info: CarrierInfo; s: ShippingSettings }) {
  const qc = useQueryClient();
  const state = s.courier_partners[info.key];
  const [open, setOpen] = useState(false);
  const [creds, setCreds] = useState<Record<string, string>>(() => Object.fromEntries(info.fields.map((f) => [f.key, String(state?.[f.key] ?? "")])));
  const connect = useMutation({
    mutationFn: () => apiPost<ConnectResult>(`/admin/shipping/connect/${info.key}`, { carrier: info.key, credentials: creds }),
    onSuccess: (r) => { qc.setQueryData(["admin", "shipping", "settings"], r.settings); r.success ? toast.success(r.message) : toast.error(r.message); },
    onError: (e) => toast.error(errDetail(e)),
  });
  const test = useMutation({
    mutationFn: () => apiPost<TestResult>("/admin/shipping/test-connection", { carrier: info.key, credentials: creds }),
    onSuccess: (r) => { r.success ? toast.success(r.message) : toast.error(r.message); void qc.invalidateQueries({ queryKey: ["admin", "shipping", "settings"] }); },
  });
  const disconnect = useMutation({
    mutationFn: () => apiPost<ShippingSettings>(`/admin/shipping/disconnect/${info.key}`),
    onSuccess: (r) => { qc.setQueryData(["admin", "shipping", "settings"], r); toast("Disconnected"); },
  });
  return (
    <div className={`${panel} p-4`} data-testid={`carrier-${info.key}`}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 text-left" data-testid={`carrier-${info.key}-expand`}>
        <Truck className="size-5 text-sky-700" />
        <div className="min-w-0 flex-1"><p className="font-semibold">{info.name}</p><p className="truncate text-xs text-slate-500">{info.blurb}</p></div>
        {state?.connected && <span className="text-[10px] font-bold uppercase text-emerald-700">Connected</span>}
        <StatusPill status={state?.status ?? "disconnected"} testId={`carrier-${info.key}-status`} />
        <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          {info.fields.map((f) => <TextField key={f.key} label={f.label} secret={f.secret} placeholder={f.placeholder} value={creds[f.key] ?? ""} onChange={(v) => setCreds({ ...creds, [f.key]: v })} testId={`carrier-${info.key}-${f.key}`} />)}
          {state?.last_error && <p className="text-xs text-rose-600">{state.last_error}</p>}
          {info.verify === "format" && <p className="text-xs text-slate-400">No public auth endpoint — credentials are format-checked, not verified live.</p>}
          {info.webhook && <CopyBox label="Status webhook URL" value={`${window.location.origin}/api/shipping/webhook/${info.key}`} testId={`carrier-${info.key}-webhook`} />}
          {info.key === "shipday" && <CopyBox label="Webhook token (send as x-webhook-token)" value={String(state?.webhook_token ?? "")} testId="carrier-shipday-token" />}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => connect.mutate()} disabled={connect.isPending} data-testid={`carrier-${info.key}-connect`} className="rounded-full bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white">{state?.connected ? "Update" : "Connect"}</button>
            <button type="button" onClick={() => test.mutate()} disabled={test.isPending} data-testid={`carrier-${info.key}-test`} className="rounded-full border border-slate-300 px-4 py-1.5 text-sm font-semibold">Test</button>
            {state?.connected && <button type="button" onClick={() => disconnect.mutate()} data-testid={`carrier-${info.key}-disconnect`} className="rounded-full border border-rose-300 px-4 py-1.5 text-sm font-semibold text-rose-700">Disconnect</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function ChargesEditor({ s, states }: { s: ShippingSettings; states: string[] }) {
  const [groups, setGroups] = useState<DeliveryGroup[]>(s.delivery_charge_groups);
  const save = useSaveSection();
  const upd = (gi: number, p: Partial<DeliveryGroup>) => setGroups(groups.map((g, i) => (i === gi ? { ...g, ...p } : g)));
  const updC = (gi: number, p: Partial<DeliveryCharge>) => upd(gi, { charges: [{ ...groups[gi].charges[0], ...p }] });
  return (
    <div className="space-y-4" data-testid="delivery-charges">
      {groups.map((g, gi) => {
        const c = g.charges[0];
        return (
          <div key={g.group_id} className={panel} data-testid={`charge-group-${gi}`}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex-1"><TextField label="Group name" value={g.name} onChange={(v) => upd(gi, { name: v })} testId={`charge-group-${gi}-name`} /></div>
              {g.applies_to === "states" && <button type="button" aria-label="Remove group" onClick={() => setGroups(groups.filter((_, i) => i !== gi))} className="mt-6 rounded-md border border-slate-200 p-2 text-rose-600" data-testid={`charge-group-${gi}-remove`}><Trash2 className="size-4" /></button>}
            </div>
            {g.applies_to === "states" ? (
              <div className="mt-4 grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4" data-testid={`charge-group-${gi}-states`}>
                {states.map((st) => (
                  <label key={st} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 ${g.selected_states.includes(st) ? "border-sky-400 bg-sky-50" : "border-slate-200"}`}>
                    <input type="checkbox" checked={g.selected_states.includes(st)} onChange={(e) => upd(gi, { selected_states: e.target.checked ? [...g.selected_states, st] : g.selected_states.filter((x) => x !== st) })} />{st}
                  </label>
                ))}
              </div>
            ) : <p className="mt-2 text-xs text-slate-500">Applies to every state not covered by another group.</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              {CHARGE_TYPES.map(([v, l]) => (
                <button key={v} type="button" onClick={() => updC(gi, { charge_type: v })} data-testid={`charge-group-${gi}-type-${v}`}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${c.charge_type === v ? "border-sky-500 bg-sky-50 text-sky-800" : "border-slate-200"}`}>{l}</button>
              ))}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-5">
              <TextField label="Charge name" value={c.charge_name} onChange={(v) => updC(gi, { charge_name: v })} testId={`charge-group-${gi}-cname`} />
              {c.charge_type !== "free" && <>
                <TextField label="Amount (₹)" type="number" value={c.charge_amount} onChange={(v) => updC(gi, { charge_amount: Number(v) || 0 })} testId={`charge-group-${gi}-amount`} />
                <TextField label="Free above (₹, 0 = never)" type="number" value={c.free_above_order_value} onChange={(v) => updC(gi, { free_above_order_value: Number(v) || 0 })} testId={`charge-group-${gi}-free-above`} />
              </>}
              <TextField label="Min days" type="number" value={c.min_delivery_days} onChange={(v) => updC(gi, { min_delivery_days: Number(v) || 0 })} testId={`charge-group-${gi}-min`} />
              <TextField label="Max days" type="number" value={c.max_delivery_days} onChange={(v) => updC(gi, { max_delivery_days: Number(v) || 0 })} testId={`charge-group-${gi}-max`} />
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => setGroups([{ group_id: uid("grp"), name: "Selected states", applies_to: "states", selected_states: [], charges: [{ charge_id: uid("chg"), charge_name: "Express Delivery", charge_type: "flat", charge_amount: 79, free_above_order_value: 0, min_delivery_days: 2, max_delivery_days: 4 }] }, ...groups])}
          className="flex items-center gap-1 rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold" data-testid="charge-add-group"><Plus className="size-4" /> Add state group</button>
        <SaveBar onSave={() => save.mutate({ delivery_charge_groups: groups })} pending={save.isPending} testId="charges-save-button" />
      </div>
    </div>
  );
}

function HyperlocalTab({ s }: { s: ShippingSettings }) {
  const [h, setH] = useState(s.hyperlocal_shadowfax);
  const [km, setKm] = useState(5);
  const save = useSaveSection();
  const { data: q } = useQuery({ queryKey: ["shipping", "quote", km, s.hyperlocal_shadowfax], queryFn: () => apiGet<HyperlocalQuote>(`/shipping/hyperlocal/quote?distance_km=${km}`) });
  const geo = useMutation({
    mutationFn: () => apiPost<{ latitude: number; longitude: number; display_name: string }>("/admin/shipping/geocode", { query: `${s.pickup_address.address_line_1} ${s.pickup_address.city} ${h.store_pincode}` }),
    onSuccess: (r) => { setH({ ...h, latitude: r.latitude, longitude: r.longitude }); toast.success(r.display_name); },
    onError: (e) => toast.error(errDetail(e)),
  });
  const num = (v: string) => Number(v) || 0;
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]" data-testid="hyperlocal-settings">
      <div className={panel}>
        <Toggle checked={h.enabled} onChange={(v) => setH({ ...h, enabled: v })} label="Same-day hyperlocal delivery (Shadowfax)" testId="hyperlocal-enabled-toggle" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <TextField label="Shadowfax API token" secret value={h.api_token} onChange={(v) => setH({ ...h, api_token: v })} testId="hyperlocal-token" />
          <TextField label="Store code" value={h.store_code} onChange={(v) => setH({ ...h, store_code: v })} testId="hyperlocal-store-code" />
          <TextField label="Store pincode" value={h.store_pincode} onChange={(v) => setH({ ...h, store_pincode: v })} testId="hyperlocal-pincode" />
          <TextField label="Max radius (km)" type="number" value={h.max_radius_km} onChange={(v) => setH({ ...h, max_radius_km: num(v) })} testId="hyperlocal-radius" />
          <TextField label="Latitude" type="number" value={h.latitude} onChange={(v) => setH({ ...h, latitude: num(v) })} testId="hyperlocal-lat" />
          <TextField label="Longitude" type="number" value={h.longitude} onChange={(v) => setH({ ...h, longitude: num(v) })} testId="hyperlocal-lng" />
          <TextField label="Base fare (₹)" type="number" value={h.pricing.base_fare} onChange={(v) => setH({ ...h, pricing: { ...h.pricing, base_fare: num(v) } })} testId="hyperlocal-base-fare" />
          <TextField label="Base covers first km" type="number" value={h.pricing.base_covers_first_km} onChange={(v) => setH({ ...h, pricing: { ...h.pricing, base_covers_first_km: num(v) } })} testId="hyperlocal-base-km" />
          <TextField label="Then per km (₹)" type="number" value={h.pricing.then_per_km} onChange={(v) => setH({ ...h, pricing: { ...h.pricing, then_per_km: num(v) } })} testId="hyperlocal-per-km" />
          <TextField label="COD collection fee (₹)" type="number" value={h.pricing.cod_collection_fee} onChange={(v) => setH({ ...h, pricing: { ...h.pricing, cod_collection_fee: num(v) } })} testId="hyperlocal-cod-fee" />
          <TextField label="Packing time (min)" type="number" value={h.packing_time_mins} onChange={(v) => setH({ ...h, packing_time_mins: num(v) })} testId="hyperlocal-packing" />
          <TextField label="Rider dispatch (min)" type="number" value={h.eta.rider_dispatch_time_mins} onChange={(v) => setH({ ...h, eta: { ...h.eta, rider_dispatch_time_mins: num(v) } })} testId="hyperlocal-dispatch" />
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => geo.mutate()} disabled={geo.isPending} className="mt-5 flex items-center gap-1 rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold" data-testid="hyperlocal-geocode"><MapPin className="size-4" /> Find coordinates from pickup address</button>
          <SaveBar onSave={() => save.mutate({ hyperlocal_shadowfax: h })} pending={save.isPending} testId="hyperlocal-save-button" />
        </div>
      </div>
      <div className={`${panel} h-fit`} data-testid="hyperlocal-calculator">
        <p className="font-heading text-lg">Price calculator</p>
        <p className="text-xs text-slate-500">Uses saved pricing</p>
        <input type="range" min={1} max={25} value={km} onChange={(e) => setKm(Number(e.target.value))} className="mt-4 w-full accent-sky-600" data-testid="hyperlocal-km-slider" />
        <p className="text-sm">{km} km straight-line · {q?.road_km ?? "—"} km by road</p>
        <p className="mt-3 font-mono text-3xl font-bold" data-testid="hyperlocal-quote-total">{q ? inr(q.total) : "—"}</p>
        <p className="text-sm text-slate-500">ETA ≈ {q?.eta_mins ?? "—"} min · incl. GST & COD fee</p>
      </div>
    </div>
  );
}

function ShipCallbacks() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin", "shipping", "callbacks"], queryFn: () => apiGet<ShipCallback[]>("/admin/shipping/webhook-events"), refetchInterval: 5000 });
  const test = useMutation({ mutationFn: (carrier: string) => apiPost<ShipCallback>("/admin/shipping/webhook-events/test", { carrier }), onSuccess: (e) => { toast(`Test update ${e.result}: ${e.status} for ${e.order_id}`); void qc.invalidateQueries(); }, onError: (e) => toast.error(errDetail(e)) });
  const clear = useMutation({ mutationFn: () => apiDelete("/admin/shipping/webhook-events"), onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "shipping", "callbacks"] }) });
  return (
    <div className={panel} data-testid="ship-callback-log">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="flex-1 font-heading text-lg">Courier status callbacks</p>
        <button type="button" onClick={() => test.mutate("shipday")} className="flex items-center gap-1 rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold" data-testid="ship-test-callback"><Send className="size-3" /> Push next status to latest order (demo)</button>
        <button type="button" onClick={() => clear.mutate()} className="flex items-center gap-1 rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold" data-testid="ship-clear-callbacks"><Trash2 className="size-3" /> Clear</button>
      </div>
      {!data?.length ? <p className="text-sm text-slate-400">No courier callbacks yet.</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {data.map((e) => <li key={e.id} className="flex flex-wrap gap-3 py-2"><span className="font-mono text-xs text-slate-400">{new Date(e.received_at).toLocaleString("en-IN")}</span><span>{e.carrier}</span><span className="font-mono">{e.order_id}</span><StatusPill status={e.result === "applied" ? "connected" : "error"} /><span className="text-xs text-slate-500">{e.status} · {e.source}</span></li>)}
        </ul>
      )}
    </div>
  );
}

export function ShippingSettingsPanel() {
  const { data: s } = useQuery({ queryKey: ["admin", "shipping", "settings"], queryFn: () => apiGet<ShippingSettings>("/admin/shipping/settings") });
  const { data: cat } = useQuery({ queryKey: ["admin", "shipping", "catalogue"], queryFn: () => apiGet<CarrierCatalogue>("/admin/shipping/catalogue"), staleTime: Infinity });
  const [tab, setTab] = useState("partners");
  const [pickup, setPickup] = useState<ShippingSettings["pickup_address"] | null>(null);
  const [area, setArea] = useState({ restrict: false, pins: "" });
  const [ret, setRet] = useState<ShippingSettings["returns_policy"] | null>(null);
  const save = useSaveSection();
  useEffect(() => {
    if (!s) return;
    setPickup((p) => p ?? s.pickup_address);
    setRet((r) => r ?? s.returns_policy);
    setArea({ restrict: s.serviceable_area.restrict_pincodes, pins: s.serviceable_area.allowed_pincodes.join(", ") });
  }, [s]);
  if (!s || !cat || !pickup || !ret) return <p className="text-sm text-slate-400">Loading shipping settings…</p>;
  const pf = (k: keyof typeof pickup, l: string) => <TextField key={k} label={l} value={pickup[k]} onChange={(v) => setPickup({ ...pickup, [k]: v })} testId={`pickup-${k}`} />;
  return (
    <div className="space-y-6" data-testid="shipping-settings">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Courier partners" value={s.stats.connected_carriers_count} sub="connected" onClick={() => setTab("partners")} testId="ship-stat-carriers" />
        <Stat label="Pickup address" value={s.stats.pickup_address_configured ? "Ready" : "Missing"} sub={`${s.pickup_address.city} ${s.pickup_address.pincode}`} onClick={() => setTab("partners")} testId="ship-stat-pickup" />
        <Stat label="Hyperlocal" value={s.stats.hyperlocal_enabled ? "On" : "Off"} sub="same-day riders" onClick={() => setTab("hyperlocal")} testId="ship-stat-hyperlocal" />
        <Stat label="Shipments booked" value={s.stats.total_shipments_booked} sub="courier assigned" onClick={() => setTab("callbacks")} testId="ship-stat-shipments" />
      </div>
      <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          {[["partners", "Shipping partners"], ["charges", "Delivery charges"], ["area", "Serviceable area"], ["hyperlocal", "Hyperlocal"], ["returns", "Returns"], ["callbacks", "Courier callbacks"]].map(([v, l]) => (
            <TabsTrigger key={v} value={v} data-testid={`ship-tab-${v}`}>{l}</TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="partners" className="mt-5 space-y-5">
          <div className={panel} data-testid="pickup-address">
            <p className="mb-4 font-heading text-lg">Pickup address</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {pf("label", "Label")}{pf("contact_name", "Contact name")}{pf("contact_phone", "Contact phone")}{pf("address_line_1", "Address line 1")}
              {pf("address_line_2", "Address line 2")}{pf("city", "City")}{pf("state", "State")}{pf("pincode", "Pincode")}
            </div>
            <SaveBar onSave={() => save.mutate({ pickup_address: pickup })} pending={save.isPending} testId="pickup-save-button" />
          </div>
          <div className="grid gap-3 xl:grid-cols-2">{cat.carriers.map((c) => <CarrierCard key={c.key} info={c} s={s} />)}</div>
        </TabsContent>
        <TabsContent value="charges" className="mt-5"><ChargesEditor s={s} states={cat.states} /></TabsContent>
        <TabsContent value="area" className="mt-5">
          <div className={panel} data-testid="serviceable-area">
            <Toggle checked={area.restrict} onChange={(v) => setArea({ ...area, restrict: v })} label="Deliver only to the pincodes below" testId="area-restrict-toggle" />
            <textarea value={area.pins} onChange={(e) => setArea({ ...area, pins: e.target.value })} rows={5} placeholder="302001, 302002, 110001…" data-testid="area-pincodes-input"
              className="mt-4 w-full rounded-lg border border-slate-200 p-3 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-sky-300" />
            <p className="text-xs text-slate-400">{s.serviceable_area.allowed_pincodes.length} valid pincodes saved. Separate with commas, spaces or new lines.</p>
            <SaveBar onSave={() => save.mutate({ serviceable_area: { restrict_pincodes: area.restrict, allowed_pincodes: area.pins } })} pending={save.isPending} testId="area-save-button" />
          </div>
        </TabsContent>
        <TabsContent value="hyperlocal" className="mt-5"><HyperlocalTab s={s} /></TabsContent>
        <TabsContent value="returns" className="mt-5">
          <div className={`${panel} space-y-4`} data-testid="returns-policy">
            <Toggle checked={ret.enabled} onChange={(v) => setRet({ ...ret, enabled: v })} label="Accept returns" testId="returns-enabled-toggle" />
            <Toggle checked={ret.accept_damaged_wrong_only} onChange={(v) => setRet({ ...ret, accept_damaged_wrong_only: v })} label="Only damaged or wrong items" testId="returns-damaged-toggle" />
            <div className="max-w-xs"><TextField label="Return window (days)" type="number" value={ret.return_window_days} onChange={(v) => setRet({ ...ret, return_window_days: Number(v) || 0 })} testId="returns-window-input" /></div>
            <p className="text-sm text-slate-500">Customers see this on their order tracking page.</p>
            <SaveBar onSave={() => save.mutate({ returns_policy: ret })} pending={save.isPending} testId="returns-save-button" />
          </div>
        </TabsContent>
        <TabsContent value="callbacks" className="mt-5"><ShipCallbacks /></TabsContent>
      </Tabs>
    </div>
  );
}
