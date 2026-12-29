import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/hooks/useMe";
import { UploadButton } from "@/components/Media";

type Customer = {
  id: string; name: string; email: string; mobile: string; created_at: string;
  last_seen_at?: string; last_active_page?: string; activity_count: number;
  location?: { latitude: number; longitude: number; shared_at: string };
  orders: { order_id: string; total: number; payment: { status: string }; created_at: string; lines: { title: string }[];
    address?: { pincode: string; city: string; state: string; line1: string; line2?: string } }[];
};
type CustomerDetail = {
  profile: Record<string, unknown>;
  activities: { event_type: string; page: string; duration_seconds: number; created_at: string; metadata?: Record<string, unknown> }[];
  orders: Customer["orders"];
  payments: { order_id: string; amount: number; status: string; paid_at?: string; item_name: string; invoice?: { number: string } }[];
};
type GstSettings = {
  legal_name: string; gstin: string; pan: string; address: string; pincode: string; state: string;
  state_code: string; gst_rate: number; hsn_sac: string; invoice_prefix: string;
  signatory_name: string; signatory_image_url: string; terms: string;
};
type StaffRole = { id: string; name: string; permissions: Record<string, Record<string, boolean>>; enabled: boolean };
type Staff = { id: string; name: string; email: string; role_id: string; enabled: boolean };

const panel = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const MODULES = ["overview", "analytics", "customer-360", "current-affairs", "exam-notifications", "tests", "mains-material", "pdf-converter", "gst", "orders", "payments", "courses", "store", "theme", "media", "keys", "shipping"];
const ACTIONS = ["can_view", "can_create", "can_edit", "can_delete", "can_export_bills", "can_manage_keys"];
const blankRole = () => Object.fromEntries(MODULES.map((module) => [module, Object.fromEntries(ACTIONS.map((action) => [action, false]))]));

export function Customer360({ liveOnly = false }: { liveOnly?: boolean }) {
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  const canExport = me?.role === "admin" || Boolean(access?.permissions?.gst?.can_export_bills);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [region, setRegion] = useState<"world" | "india">("world");
  const { data: customers = [], isLoading } = useQuery({
    queryKey: ["admin", "customers", search],
    queryFn: () => apiGet<Customer[]>(`/admin/customers?q=${encodeURIComponent(search)}`),
    refetchInterval: 30_000,
  });
  const { data: detail } = useQuery({
    queryKey: ["admin", "customer", selected],
    queryFn: () => apiGet<CustomerDetail>(`/admin/customers/${selected}`),
    enabled: Boolean(selected),
  });
  return (
    <div className="space-y-5" data-testid="customer-360">
      <section className={panel}>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="flex-1"><h2 className="font-heading text-2xl">{liveOnly ? "Live visitor activity" : "Customer 360°"}</h2><p className="text-sm text-slate-500">Profiles, recent engagement, and purchase history</p></div>
          <Input className="max-w-sm" placeholder="Search name, email, phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {liveOnly && <div className="mb-5 space-y-3">
          <div className="flex items-center justify-between gap-3"><div><h3 className="font-semibold">Opt-in location radar</h3><p className="text-xs text-slate-500">Only shows coordinates users explicitly share from their dashboard.</p></div>
            <div className="flex rounded-full border p-1 text-xs"><button className={`rounded-full px-3 py-1 ${region === "world" ? "bg-slate-900 text-white" : ""}`} onClick={() => setRegion("world")}>World</button><button className={`rounded-full px-3 py-1 ${region === "india" ? "bg-slate-900 text-white" : ""}`} onClick={() => setRegion("india")}>India</button></div>
          </div>
          <div className="relative h-64 overflow-hidden rounded-xl border border-sky-900 bg-slate-950 sm:h-80" data-testid="visitor-radar-map">
            <svg viewBox="0 0 1000 500" preserveAspectRatio="none" className="absolute inset-0 size-full">
              <defs><pattern id="radar-grid" width="100" height="50" patternUnits="userSpaceOnUse"><path d="M 100 0 L 0 0 0 50" fill="none" stroke="#164e63" strokeWidth="1" /></pattern></defs>
              <rect width="1000" height="500" fill="url(#radar-grid)" />
              <g fill="#0e7490" opacity=".28" stroke="#22d3ee" strokeWidth="2">
                <path d="M90 95l45-35 70 8 34 36-25 34-48 4-22 41-37-4-26-50zM230 210l48 18 18 57-23 96-33 34-30-66 8-65-22-38zM440 100l62-35 72 12 48 36-39 34-55-3-29 31-50-14zM485 190l63-14 40 36-8 76-35 71-45-37-28-70zM620 105l87-38 93 21 79 56-16 51-65 3-36 37-54-29-52 10-48-45zM760 275l83-18 77 40-29 71-70 26-65-43z" />
              </g>
              {customers.filter((c) => c.location && (!liveOnly || (c.last_seen_at && Date.now() - new Date(c.last_seen_at).getTime() < 5 * 60_000))).filter((c) => region !== "india" || (c.location!.latitude >= 5 && c.location!.latitude <= 38 && c.location!.longitude >= 67 && c.location!.longitude <= 98)).map((c) => {
                const loc = c.location!;
                const x = region === "world" ? (loc.longitude + 180) / 360 * 1000 : (loc.longitude - 67) / 31 * 1000;
                const y = region === "world" ? (90 - loc.latitude) / 180 * 500 : (38 - loc.latitude) / 33 * 500;
                return <g key={c.id} onClick={() => setSelected(c.id)} className="cursor-pointer">
                  <circle cx={x} cy={y} r="12" fill="#38bdf8" opacity=".25"><animate attributeName="r" values="6;18;6" dur="2.4s" repeatCount="indefinite" /></circle>
                  <circle cx={x} cy={y} r="5" fill="#67e8f9" stroke="#ecfeff" strokeWidth="2"><title>{c.name || c.email} | {c.orders[0]?.address?.city || ""}, {c.orders[0]?.address?.state || ""} PIN {c.orders[0]?.address?.pincode || "—"} | {c.last_active_page || "active"}</title></circle>
                </g>;
              })}
            </svg>
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-[140%] w-px origin-top bg-gradient-to-b from-cyan-300/0 via-cyan-300/70 to-cyan-300/0 animate-[spin_6s_linear_infinite]" />
            <span className="absolute bottom-3 left-3 rounded bg-black/50 px-2 py-1 text-[10px] text-cyan-100">Live shared locations · updates every 30s</span>
          </div>
        </div>}
        {isLoading ? <p className="text-sm text-slate-500">Loading customers…</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="p-2">Customer</th><th className="p-2">Contact</th><th className="p-2">Joined</th><th className="p-2">Last activity</th><th className="p-2">Status</th><th className="p-2">Events</th><th /></tr></thead>
              <tbody>{customers.map((c) => <tr key={c.id} className="border-b last:border-0">
                <td className="p-2 font-semibold">{c.name || "—"}</td><td className="p-2">{c.email}<br /><span className="text-xs text-slate-500">{c.mobile || "No phone on file"}</span></td>
                <td className="p-2">{c.created_at ? new Date(c.created_at).toLocaleDateString() : "—"}</td>
                <td className="p-2">{c.last_seen_at ? new Date(c.last_seen_at).toLocaleString() : "—"}<br /><span className="text-xs text-slate-500">{c.last_active_page || ""}</span></td>
                <td className="p-2"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${c.last_seen_at && Date.now() - new Date(c.last_seen_at).getTime() < 5 * 60_000 ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"}`}>{c.last_seen_at && Date.now() - new Date(c.last_seen_at).getTime() < 5 * 60_000 ? "ONLINE" : "OFFLINE"}</span>{c.location && <p className="mt-1 text-[10px] text-slate-500">{c.location.latitude.toFixed(2)}, {c.location.longitude.toFixed(2)}</p>}</td>
                <td className="p-2">{c.activity_count}</td><td className="p-2"><Button size="sm" variant="outline" onClick={() => setSelected(c.id)}>Profile</Button></td>
              </tr>)}</tbody>
            </table>
            {!customers.length && <p className="py-6 text-center text-sm text-slate-500">No customer records found.</p>}
          </div>
        )}
      </section>
      {detail && (
        <section className={`${panel} space-y-5`} data-testid="customer-profile-detail">
          <div><h3 className="font-heading text-xl">{String(detail.profile.name || "Customer profile")}</h3>
            <p className="text-sm text-slate-600">{String(detail.profile.email || "")} · {String(detail.profile.mobile || "Phone not provided")}</p>
            <p className="text-xs text-slate-500">Signup source: {String(detail.profile.signup_source || "Not recorded")} · Registered: {detail.profile.created_at ? new Date(String(detail.profile.created_at)).toLocaleString() : "—"}</p>
            <p className="text-xs text-slate-500">Most recent shipping address: {detail.orders[0]?.address?.line1 || "Not on file"} {detail.orders[0]?.address?.line2 || ""} · {detail.orders[0]?.address?.city || ""}, {detail.orders[0]?.address?.state || ""} PIN {detail.orders[0]?.address?.pincode || "—"} · {String((detail.profile.address as { country?: string } | undefined)?.country || "")}</p>
            {Boolean(detail.profile.location) && <p className="text-xs text-slate-500">Shared coordinates: {String((detail.profile.location as { latitude: number }).latitude)}, {String((detail.profile.location as { longitude: number }).longitude)}</p>}</div>
          <div><h4 className="mb-2 font-semibold">Recent activity</h4>
            <div className="max-h-64 space-y-2 overflow-auto">{detail.activities.map((a, i) => <div key={`${a.created_at}-${i}`} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 p-2 text-sm"><span>{a.event_type} · {a.page || "—"}<br /><span className="text-[10px] text-slate-500">{String(a.metadata?.device_browser || "")}</span></span><span className="text-xs text-slate-500">{a.duration_seconds}s · {new Date(a.created_at).toLocaleString()}</span></div>)}
              {!detail.activities.length && <p className="text-sm text-slate-500">No tracked activity yet.</p>}</div>
          </div>
          <div><h4 className="mb-2 font-semibold">Store orders</h4>
            <div className="space-y-2">{detail.orders.map((o) => <div key={o.order_id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm"><span className="font-mono">{o.order_id}</span><span className="flex-1">{o.lines.map((l) => l.title).join(", ")}</span><span>₹{o.total}</span><span>{o.payment.status}</span>{canExport && <a className="text-sky-700 underline" href={`/api/admin/orders/${o.order_id}/invoice.pdf`} target="_blank" rel="noreferrer">Download GST invoice</a>}</div>)}
              {!detail.orders.length && <p className="text-sm text-slate-500">No store orders.</p>}</div>
          </div>
          <div><h4 className="mb-2 font-semibold">Course purchases</h4>
            <div className="space-y-2">{detail.payments.map((p) => <div key={p.order_id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm"><span className="flex-1">{p.item_name} · {p.invoice?.number || p.order_id}</span><span>₹{(p.amount / 100).toFixed(2)}</span><span>{p.paid_at ? new Date(p.paid_at).toLocaleDateString() : "Paid"}</span>{canExport && <a className="text-sky-700 underline" href={`/api/admin/orders/${encodeURIComponent(p.order_id)}/invoice.pdf`} target="_blank" rel="noreferrer">Download GST invoice</a>}</div>)}
              {!detail.payments.length && <p className="text-sm text-slate-500">No course purchases.</p>}</div>
          </div>
        </section>
      )}
    </div>
  );
}

type BusinessData = {
  daily_revenue: { date: string; amount: number }[];
  active_users: { date: string; count: number }[];
  top_courses: { name: string; purchases: number }[];
  most_read_news: { name: string; reads: number }[];
  score_trend: { date: string; average_percent: number }[];
  time_spent: { page: string; minutes: number }[];
};

export function BusinessAnalytics() {
  const [period, setPeriod] = useState<"daily" | "weekly">("daily");
  const { data } = useQuery({ queryKey: ["admin", "business-analytics"], queryFn: () => apiGet<BusinessData>("/admin/analytics/business"), refetchInterval: 60_000 });
  if (!data) return <p className="p-6 text-sm text-slate-500">Loading business analytics…</p>;
  const weekly = Object.values(data.daily_revenue.reduce<Record<string, { date: string; amount: number }>>((acc, point) => {
    const date = new Date(`${point.date}T00:00:00`);
    const monday = new Date(date);
    monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    const key = monday.toISOString().slice(0, 10);
    acc[key] ??= { date: key, amount: 0 };
    acc[key].amount += point.amount;
    return acc;
  }, {}));
  const chart = (title: string, rows: { [key: string]: string | number }[], key: string, color: string) => <section className={`${panel} h-80`}><h3 className="mb-3 font-heading text-lg">{title}</h3>
    <ResponsiveContainer width="100%" height="90%"><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey={rows[0] && "date" in rows[0] ? "date" : "name"} tick={{ fontSize: 10 }} /><YAxis /><Tooltip /><Bar dataKey={key} fill={color} radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer>
  </section>;
  return <div className="space-y-4" data-testid="business-analytics">
    <div className="flex items-center justify-between"><div><h2 className="font-heading text-2xl">Business & student analytics</h2><p className="text-sm text-slate-500">Revenue, engagement, purchases and learning trends</p></div>
      <div className="rounded-full border p-1 text-xs"><button className={`rounded-full px-3 py-1 ${period === "daily" ? "bg-slate-900 text-white" : ""}`} onClick={() => setPeriod("daily")}>Daily</button><button className={`rounded-full px-3 py-1 ${period === "weekly" ? "bg-slate-900 text-white" : ""}`} onClick={() => setPeriod("weekly")}>Weekly</button></div></div>
    <div className="grid gap-4 lg:grid-cols-2">{chart(`${period === "daily" ? "Daily" : "Weekly"} revenue (INR)`, period === "daily" ? data.daily_revenue : weekly, "amount", "#0284c7")}
      <section className={`${panel} h-80`}><h3 className="mb-3 font-heading text-lg">Active students</h3><ResponsiveContainer width="100%" height="90%"><LineChart data={data.active_users}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fontSize: 10 }} /><YAxis /><Tooltip /><Line type="monotone" dataKey="count" stroke="#10b981" strokeWidth={2} /></LineChart></ResponsiveContainer></section>
      {chart("Top purchased courses / tests", data.top_courses, "purchases", "#7c3aed")}
      {chart("Most-read news stories", data.most_read_news, "reads", "#f59e0b")}
      <section className={`${panel} h-80`}><h3 className="mb-3 font-heading text-lg">Student score trend (%)</h3><ResponsiveContainer width="100%" height="90%"><LineChart data={data.score_trend}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fontSize: 10 }} /><YAxis domain={[0, 100]} /><Tooltip /><Line type="monotone" dataKey="average_percent" stroke="#e11d48" strokeWidth={2} /></LineChart></ResponsiveContainer></section>
      {chart("Time spent per module (minutes)", data.time_spent, "minutes", "#0891b2")}
    </div>
  </div>;
}

const defaultGst: GstSettings = { legal_name: "", gstin: "", pan: "", address: "", pincode: "", state: "", state_code: "", gst_rate: 0, hsn_sac: "", invoice_prefix: "INV/", signatory_name: "", signatory_image_url: "", terms: "" };

export function GstInvoiceStudio() {
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  const canEdit = me?.role === "admin" || Boolean(access?.permissions?.gst?.can_edit);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin", "gst-settings"], queryFn: () => apiGet<GstSettings>("/admin/gst-settings") });
  const [draft, setDraft] = useState<GstSettings | null>(null);
  useEffect(() => { if (data && !draft) setDraft(data); }, [data, draft]);
  const save = useMutation({
    mutationFn: (body: GstSettings) => apiPut<GstSettings>("/admin/gst-settings", body),
    onSuccess: (saved) => { setDraft(saved); toast.success("GST invoice settings saved"); void qc.invalidateQueries({ queryKey: ["admin", "gst-settings"] }); },
    onError: () => toast.error("Could not save GST settings"),
  });
  const value = draft ?? data ?? defaultGst;
  const textFields: [keyof GstSettings, string][] = [
    ["legal_name", "Legal company/brand name"], ["gstin", "GSTIN"], ["pan", "PAN"], ["pincode", "Registered office PIN code"],
    ["state", "State"], ["state_code", "State code"], ["hsn_sac", "HSN/SAC code"], ["invoice_prefix", "Invoice prefix"], ["signatory_name", "Authorized signatory"],
  ];
  return <section className={`${panel} space-y-4`} data-testid="gst-invoice-studio">
    <div><h2 className="font-heading text-2xl">GST & invoice settings</h2><p className="text-sm text-slate-500">GST is added to listed course and store prices at checkout. Each new purchase stores its tax rate for the invoice; older orders are not repriced.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{textFields.map(([key, label]) => <label key={key} className="space-y-1 text-xs font-semibold">{label}<Input disabled={!canEdit} value={String(value[key] ?? "")} onChange={(e) => setDraft({ ...value, [key]: e.target.value })} /></label>)}
      <label className="space-y-1 text-xs font-semibold">GST percentage<Input disabled={!canEdit} type="number" min="0" max="100" step="0.1" value={value.gst_rate} onChange={(e) => setDraft({ ...value, gst_rate: Number(e.target.value) })} /></label>
    </div>
    <label className="block space-y-1 text-xs font-semibold">Registered office address<Textarea disabled={!canEdit} value={value.address} onChange={(e) => setDraft({ ...value, address: e.target.value })} /></label>
    <div className="space-y-2"><label className="block space-y-1 text-xs font-semibold">Authorized signatory image</label><div className="flex flex-wrap items-center gap-3"><Input disabled={!canEdit} value={value.signatory_image_url} onChange={(e) => setDraft({ ...value, signatory_image_url: e.target.value })} placeholder="Upload an image or paste its media URL" />{canEdit && <UploadButton accept="image/*" label="Upload signature" onUploaded={(file) => setDraft({ ...value, signatory_image_url: file.url })} />}</div></div>
    <label className="block space-y-1 text-xs font-semibold">Invoice terms and notes<Textarea disabled={!canEdit} value={value.terms} onChange={(e) => setDraft({ ...value, terms: e.target.value })} /></label>
    {canEdit && <Button disabled={save.isPending} onClick={() => save.mutate(value)}>Save invoice settings</Button>}
  </section>;
}

export function StaffRolesManager() {
  const qc = useQueryClient();
  const { data: roles = [] } = useQuery({ queryKey: ["admin", "roles"], queryFn: () => apiGet<StaffRole[]>("/admin/roles") });
  const { data: staff = [] } = useQuery({ queryKey: ["admin", "staff"], queryFn: () => apiGet<Staff[]>("/admin/staff") });
  const [roleName, setRoleName] = useState("");
  const [permissions, setPermissions] = useState<Record<string, Record<string, boolean>>>(blankRole);
  const [editingRole, setEditingRole] = useState("");
  const [account, setAccount] = useState({ name: "", email: "", password: "", role_id: "" });
  const saveRole = useMutation({
    mutationFn: () => editingRole
      ? apiPut(`/admin/roles/${editingRole}`, { name: roleName, permissions, enabled: true })
      : apiPost("/admin/roles", { name: roleName, permissions }),
    onSuccess: () => { setRoleName(""); setPermissions(blankRole()); setEditingRole(""); toast.success(editingRole ? "Role updated" : "Role created"); void qc.invalidateQueries({ queryKey: ["admin", "roles"] }); },
    onError: () => toast.error("Could not save role"),
  });
  const addStaff = useMutation({
    mutationFn: () => apiPost("/admin/staff", account),
    onSuccess: () => { setAccount({ name: "", email: "", password: "", role_id: "" }); toast.success("Staff account created"); void qc.invalidateQueries({ queryKey: ["admin", "staff"] }); },
    onError: () => toast.error("Could not create staff account"),
  });
  const updateStaff = useMutation({
    mutationFn: ({ id, roleId, enabled }: { id: string; roleId: string; enabled: boolean }) =>
      apiPut(`/admin/staff/${id}?role_id=${encodeURIComponent(roleId)}&enabled=${enabled}`, {}),
    onSuccess: () => { toast.success("Staff permissions updated"); void qc.invalidateQueries({ queryKey: ["admin", "staff"] }); },
    onError: () => toast.error("Could not update staff account"),
  });
  return <div className="space-y-5" data-testid="staff-roles-manager">
    <section className={`${panel} space-y-4`}><div><h2 className="font-heading text-2xl">Role-based access</h2><p className="text-sm text-slate-500">Permissions are checked by the API on every admin request.</p></div>
      <div className="flex flex-wrap gap-2"><Input className="max-w-xs" placeholder="Role name" value={roleName} onChange={(e) => setRoleName(e.target.value)} /><Button disabled={!roleName.trim() || saveRole.isPending} onClick={() => saveRole.mutate()}>{editingRole ? "Update role" : "Create role"}</Button>{editingRole && <Button variant="outline" onClick={() => { setEditingRole(""); setRoleName(""); setPermissions(blankRole()); }}>Cancel</Button>}</div>
      <div className="max-h-96 overflow-auto rounded-xl border"><table className="w-full min-w-[680px] text-left text-xs"><thead className="sticky top-0 bg-slate-50"><tr><th className="p-2">Module</th>{ACTIONS.map((a) => <th key={a} className="p-2">{a.replace("can_", "")}</th>)}</tr></thead><tbody>
        {MODULES.map((module) => <tr key={module} className="border-t"><td className="p-2 font-semibold">{module}</td>{ACTIONS.map((action) => <td key={action} className="p-2"><input aria-label={`${module} ${action}`} type="checkbox" checked={Boolean(permissions[module]?.[action])} onChange={(e) => setPermissions({ ...permissions, [module]: { ...permissions[module], [action]: e.target.checked } })} /></td>)}</tr>)}
      </tbody></table></div>
      <div className="space-y-1">{roles.map((role) => <button key={role.id} type="button" onClick={() => { setEditingRole(role.id); setRoleName(role.name); setPermissions(role.permissions); }} className="block w-full rounded-lg bg-slate-50 px-3 py-2 text-left text-sm hover:bg-sky-50">{role.name} · {role.enabled ? "enabled" : "disabled"} · edit</button>)}</div>
    </section>
    <section className={`${panel} space-y-3`}><h3 className="font-heading text-xl">Add staff or manager</h3>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><Input placeholder="Full name" value={account.name} onChange={(e) => setAccount({ ...account, name: e.target.value })} /><Input type="email" placeholder="Email" value={account.email} onChange={(e) => setAccount({ ...account, email: e.target.value })} /><Input type="password" placeholder="Initial password (8+ chars)" value={account.password} onChange={(e) => setAccount({ ...account, password: e.target.value })} />
        <select className="h-9 rounded-md border px-2 text-sm" value={account.role_id} onChange={(e) => setAccount({ ...account, role_id: e.target.value })}><option value="">Select role…</option>{roles.filter((r) => r.enabled).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      <Button disabled={!account.name || !account.email || account.password.length < 8 || !account.role_id || addStaff.isPending} onClick={() => addStaff.mutate()}>Create staff login</Button>
      <div className="space-y-2">{staff.map((member) => <div key={member.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="min-w-[220px] flex-1">{member.name} · {member.email} · {member.enabled ? "enabled" : "disabled"}</span><select className="h-8 rounded-md border px-2 text-xs" value={member.role_id} onChange={(e) => updateStaff.mutate({ id: member.id, roleId: e.target.value, enabled: member.enabled })}>{roles.filter((r) => r.enabled).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select><Button size="sm" variant="outline" disabled={!member.role_id || updateStaff.isPending} onClick={() => updateStaff.mutate({ id: member.id, roleId: member.role_id, enabled: !member.enabled })}>{member.enabled ? "Disable" : "Enable"}</Button></div>)}</div>
    </section>
  </div>;
}
