import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowDownRight, ArrowUpRight, Download, ExternalLink, Flame, MapPin, QrCode, Search, Send, Users, X } from "lucide-react";
import { toast } from "sonner";
import { API_BASE, apiGet, apiPut, getAuthHeaders } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type TimelinePage = { path: string; title: string; entered_at: string; dwell_seconds: number; action_clicked: string };
type Journey = {
  session_id: string; name: string; email: string; phone: string; source_channel: string;
  utm_campaign: string; city_state: string; device_type: string; inferred_intent_reason: string;
  lead_score_0_100: number; department: string; pipeline_stage: string; priority: string;
  team_assignment: string; next_follow_up_at: string | null; call_notes: { id: string; text: string; author: string; created_at: string }[];
  page_timeline: TimelinePage[]; exit_page: string; last_seen_at: string; conversion_status: string;
};
type Dashboard = {
  journeys: Journey[];
  summary: {
    total_sessions: number; active_sessions: number; high_intent: number; converted: number; known_regions: number;
    sources: { source: string; count: number }[]; departments: { department: string; count: number }[];
    pipeline_stages: { stage: string; count: number }[];
    cities: { city_state: string; count: number }[];
    top_engagement_pages: { path: string; visits: number; avg_dwell_seconds: number }[];
    dropoff_pages: { path: string; count: number }[];
    recent_activity: { id: string; name: string; source_channel: string; inferred_intent_reason: string; lead_score_0_100: number; current_page: string; dwell_seconds: number; last_seen_at: string }[];
  };
};

const departments = [
  ["students", "01. Students & Aspirants CRM"],
  ["vendors", "02. Sellers, Brands & Marketplace Vendors"],
  ["teachers_creators", "03. Teachers, Coaching & YouTubers"],
  ["print_clients", "04. Print & Publish POD Clients"],
  ["social_creators", "05. Instagram & Social Creator Affiliates"],
  ["franchise_delivery", "06. Franchise, Dark-Store & Delivery Drivers"],
] as const;
const stages = ["New", "Contacted", "Quote/Demo Sent", "KYC/Negotiation", "Converted", "Closed"];
const card = "rounded-2xl border border-white/10 bg-slate-900/70 p-5 shadow-xl shadow-black/10 backdrop-blur-xl";
const textInput = "border-white/10 bg-slate-950/60 text-white placeholder:text-slate-500";
const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString() : "Not scheduled";
const duration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const safeCsvCell = (value: unknown) => {
  const text = String(value ?? "");
  const protectedText = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${protectedText.replace(/"/g, '""')}"`;
};

export default function VisitorJourneyCommandCenter() {
  const [days, setDays] = useState(7);
  const [department, setDepartment] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Journey | null>(null);
  const [campaignSource, setCampaignSource] = useState("Instagram");
  const [campaignName, setCampaignName] = useState("");
  const [campaignPath, setCampaignPath] = useState("/");
  const [campaignUrl, setCampaignUrl] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [team, setTeam] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [note, setNote] = useState("");
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "visitor-journeys", days],
    queryFn: () => apiGet<Dashboard>(`/admin/crm/leads?days=${days}`),
    refetchInterval: 15_000,
  });
  const dashboard = query.data;
  useEffect(() => {
    if (!qrDataUrl) return;
    return () => URL.revokeObjectURL(qrDataUrl);
  }, [qrDataUrl]);
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => apiPut(`/admin/crm/leads/${encodeURIComponent(id)}`, body),
    onSuccess: async () => {
      toast.success("Journey record updated");
      await qc.invalidateQueries({ queryKey: ["admin", "visitor-journeys"] });
      setNote("");
    },
    onError: () => toast.error("Could not update this journey record"),
  });
  const filtered = useMemo(() => (dashboard?.journeys ?? []).filter((row) => {
    const matchesDepartment = department === "all" || row.department === department;
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || `${row.name} ${row.email} ${row.phone} ${row.source_channel} ${row.inferred_intent_reason} ${row.city_state} ${row.exit_page}`.toLowerCase().includes(term);
    return matchesDepartment && matchesSearch;
  }), [dashboard?.journeys, department, search]);
  const selectedFresh = selected ? dashboard?.journeys.find((row) => row.session_id === selected.session_id) ?? selected : null;

  const createCampaign = async () => {
    try {
      const url = new URL(campaignPath.startsWith("/") ? campaignPath : `/${campaignPath}`, "https://kapaglobal.in");
      url.searchParams.set("utm_source", campaignSource);
      url.searchParams.set("utm_campaign", campaignName.trim() || "admin-campaign");
      setCampaignUrl(url.toString());
      const headers = await getAuthHeaders();
      const response = await fetch(`${API_BASE}/admin/analytics/campaign-qr?url=${encodeURIComponent(url.toString())}`, { headers });
      if (!response.ok) throw new Error(`QR request returned ${response.status}`);
      setQrDataUrl(URL.createObjectURL(await response.blob()));
    } catch (error) {
      console.error("Could not create campaign QR", error);
      toast.error("Campaign link was created, but QR generation failed");
    }
  };
  const exportCsv = () => {
    const header = ["Name", "Email", "Phone", "Source", "Campaign", "City / State", "Department", "Intent", "Score", "Stage", "Priority", "Last page", "Last seen"];
    const lines = filtered.map((row) => [row.name, row.email, row.phone, row.source_channel, row.utm_campaign, row.city_state, row.department, row.inferred_intent_reason, row.lead_score_0_100, row.pipeline_stage, row.priority, row.exit_page, row.last_seen_at].map(safeCsvCell).join(","));
    const blob = new Blob([[header.map(safeCsvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "kapaglobal-visitor-journeys.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const setField = (id: string, field: string, value: unknown) => update.mutate({ id, body: { [field]: value } });

  if (query.isLoading) return <div className="rounded-3xl bg-slate-950 p-8 text-slate-300">Loading first-party visitor insights…</div>;
  if (query.isError || !dashboard) return <div className="rounded-3xl bg-slate-950 p-8 text-rose-200">Journey data is unavailable. Check Super Admin API access and backend deployment.</div>;
  const summary = dashboard.summary;
  const maxSource = Math.max(1, ...summary.sources.map((row) => row.count));
  const maxCity = Math.max(1, ...summary.cities.map((row) => row.count));
  const dueFollowUps = dashboard.journeys.filter((row) => row.next_follow_up_at && new Date(row.next_follow_up_at).getTime() <= Date.now()).length;

  return (
    <div className="relative space-y-5 overflow-hidden rounded-[2rem] bg-[radial-gradient(ellipse_at_top_right,_rgba(14,165,233,.2),_transparent_40%),linear-gradient(145deg,#020617,#0f172a_60%,#111827)] p-4 text-white sm:p-6" data-testid="visitor-journey-command-center">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-cyan-300/15 bg-slate-950/65 p-5 shadow-lg shadow-cyan-950/30">
        <div><p className="flex items-center gap-2 text-xs font-black uppercase tracking-[.2em] text-cyan-300"><Activity className="size-4 animate-pulse"/> First-party command center</p><h2 className="mt-2 text-2xl font-black">Visitor Journey & CRM</h2><p className="mt-1 text-sm text-slate-400">Pseudonymous web sessions · 90-day retention · no IP-based location inference</p></div>
        <div className="flex items-center gap-3 rounded-xl border border-emerald-300/20 bg-emerald-400/10 px-4 py-3"><span className="size-2 animate-pulse rounded-full bg-emerald-400"/><span className="text-sm font-bold">{summary.active_sessions} active in last 5 min</span></div>
      </header>
      <div className="flex flex-wrap gap-2">{[["Live · All", 0], ["Today", 1], ["Yesterday", -1], ["7 Days", 7], ["30 Days", 30]].map(([label, value]) => <button key={String(label)} type="button" onClick={() => setDays(Number(value))} className={`rounded-full border px-4 py-2 text-xs font-bold ${days === value ? "border-cyan-300 bg-cyan-300 text-slate-950" : "border-white/10 bg-white/5 text-slate-300"}`}>{label}</button>)}</div>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[["Sessions", summary.total_sessions, Users], ["Active now", summary.active_sessions, Activity], ["High-intent", summary.high_intent, Flame], ["CRM converted", summary.converted, ArrowUpRight], ["Known regions", summary.known_regions, MapPin]].map(([label, value]) => <div key={String(label)} className={card}><p className="text-xs font-bold uppercase tracking-wider text-slate-400">{label as string}</p><p className="mt-2 text-3xl font-black text-white">{value as number}</p><div className="mt-3 h-1 rounded bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500"/></div>)}
      </section>
      <section className="overflow-hidden rounded-2xl border border-cyan-300/10 bg-slate-950/50 p-4"><h3 className="text-xs font-black uppercase tracking-widest text-cyan-200">Live activity ticker</h3><div className="mt-3 flex gap-2 overflow-x-auto pb-1">{summary.recent_activity.map((item) => <div key={item.id} className="min-w-[260px] rounded-xl border border-white/10 bg-white/[.04] p-3 text-xs"><p className="font-bold">{item.name} <span className="font-normal text-slate-400">via {item.source_channel}</span></p><p className="mt-1 truncate text-slate-300">{item.inferred_intent_reason} → {item.current_page} ({duration(item.dwell_seconds)})</p><p className="mt-2 text-cyan-200">Score {item.lead_score_0_100}/100 · {formatDate(item.last_seen_at)}</p></div>)}</div></section>
      {dueFollowUps > 0 && <div className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100"><b>{dueFollowUps} follow-up{dueFollowUps === 1 ? "" : "s"} due today or overdue.</b> Review assigned journeys below and record the next action.</div>}
      <section className="grid gap-4 xl:grid-cols-2">
        <div className={card}><h3 className="font-bold">Source → Department flow</h3><div className="mt-4 space-y-3">{summary.sources.map((source) => <div key={source.source} className="grid grid-cols-[90px_1fr_34px] items-center gap-2 text-xs"><span className="truncate text-slate-300">{source.source}</span><div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500" style={{ width: `${Math.max(4, source.count / maxSource * 100)}%` }}/></div><b className="text-right">{source.count}</b></div>)}</div><div className="mt-4 flex flex-wrap gap-2">{summary.departments.map((item) => <span key={item.department} className="rounded-lg border border-violet-300/15 bg-violet-300/10 px-2 py-1 text-[10px] text-violet-100">{item.department.replaceAll("_", " ")} · {item.count}</span>)}</div><div className="mt-2 flex flex-wrap gap-2">{summary.pipeline_stages.map((item) => <span key={item.stage} className="rounded-lg border border-emerald-300/15 bg-emerald-300/10 px-2 py-1 text-[10px] text-emerald-100">{item.stage} · {item.count}</span>)}</div></div>
        <div className={card}><h3 className="font-bold">India regions (from signed-in profile only)</h3><div className="mt-4 space-y-3">{summary.cities.slice(0, 8).map((city) => <div key={city.city_state} className="grid grid-cols-[1fr_1fr_30px] items-center gap-2 text-xs"><span className="truncate text-slate-300">{city.city_state}</span><div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500" style={{ width: `${Math.max(4, city.count / maxCity * 100)}%` }}/></div><b className="text-right">{city.count}</b></div>)}</div></div>
      </section>
      <section className="grid gap-4 xl:grid-cols-2">
        <div className={card}><h3 className="flex items-center gap-2 font-bold"><ArrowUpRight className="size-4 text-emerald-300"/> Top engagement pages</h3><div className="mt-3 space-y-2">{summary.top_engagement_pages.map((page) => <div key={page.path} className="flex items-center justify-between gap-2 rounded-lg bg-white/[.04] px-3 py-2 text-xs"><span className="truncate">{page.path}</span><span className="shrink-0 text-emerald-200">{duration(page.avg_dwell_seconds)} avg · {page.visits} visits</span></div>)}</div></div>
        <div className={card}><h3 className="flex items-center gap-2 font-bold"><ArrowDownRight className="size-4 text-amber-300"/> Exit / drop-off pages</h3><div className="mt-3 space-y-2">{summary.dropoff_pages.map((page) => <div key={page.path} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[.04] px-3 py-2 text-xs"><span className="min-w-0 flex-1 truncate">{page.path}</span><span className="shrink-0 text-amber-200">{page.count} exits</span><button type="button" className="rounded-md border border-emerald-300/20 px-2 py-1 text-[10px] font-bold text-emerald-200" onClick={() => { const lead = dashboard.journeys.find((row) => row.exit_page === page.path && row.phone); if (!lead?.phone) { toast.info("No opted-in contact is available for this exit page"); return; } window.open(`https://wa.me/${lead.phone.replace(/\D/g, "")}?text=${encodeURIComponent(`Hello ${lead.name || ""}, can we help with your KapaGlobal visit?`)}`, "_blank", "noopener,noreferrer"); }}>WhatsApp nudge</button></div>)}</div></div>
      </section>
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold">Campaign link & private QR generator</h3><p className="mt-1 text-xs text-slate-400">QR SVG is generated in memory by this backend; no third-party QR service.</p></div><QrCode className="size-5 text-cyan-300"/></div>
        <div className="mt-3 grid gap-2 sm:grid-cols-4"><select className="rounded-md border border-white/10 bg-slate-950 px-3 text-sm" value={campaignSource} onChange={(event) => setCampaignSource(event.target.value)}>{["Instagram", "YouTube", "IndiaMART", "Flipkart", "Amazon", "Meesho", "Booksdom", "KapaMart", "WhatsApp"].map((item) => <option key={item}>{item}</option>)}</select><Input className={textInput} placeholder="Campaign label" value={campaignName} onChange={(event) => setCampaignName(event.target.value)}/><Input className={textInput} placeholder="Landing path (e.g. /store)" value={campaignPath} onChange={(event) => setCampaignPath(event.target.value)}/><Button onClick={() => void createCampaign()} className="bg-cyan-500 text-slate-950 hover:bg-cyan-400">Create link + QR</Button></div>
        {campaignUrl && <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-slate-950/70 p-3"><a className="min-w-0 flex-1 break-all text-xs text-cyan-200 underline" href={campaignUrl} target="_blank" rel="noreferrer">{campaignUrl}</a>{qrDataUrl && <img src={qrDataUrl} className="size-24 rounded bg-white p-2" alt="Campaign QR code"/>}</div>}
      </section>
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto font-bold">Six departmental CRM folders</h3><Button variant="outline" className="border-white/15 bg-white/5 text-white hover:bg-white/10" onClick={exportCsv}><Download className="mr-2 size-4"/> Export filtered CSV</Button></div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{departments.map(([key, label]) => { const count = dashboard.journeys.filter((row) => row.department === key).length; return <button type="button" key={key} onClick={() => setDepartment(department === key ? "all" : key)} className={`rounded-xl border p-3 text-left text-xs ${department === key ? "border-cyan-300 bg-cyan-300/10" : "border-white/10 bg-white/[.03]"}`}><span className="font-bold">{label}</span><span className="ml-2 rounded-full bg-white/10 px-2 py-0.5">{count}</span></button>; })}</div>
        <label className="mt-4 flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/60 px-3"><Search className="size-4 text-slate-500"/><input className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" placeholder="Search name, source, intent, city or page" value={search} onChange={(event) => setSearch(event.target.value)}/><button type="button" className="text-xs text-slate-400" onClick={() => setDepartment("all")}>All folders</button></label>
        <div className="mt-3 space-y-2">{filtered.slice(0, 150).map((row) => <button key={row.session_id} type="button" onClick={() => { setSelected(row); setTeam(row.team_assignment || ""); setFollowUp(row.next_follow_up_at ? row.next_follow_up_at.slice(0, 16) : ""); }} className="grid w-full gap-2 rounded-xl border border-white/10 bg-white/[.035] p-3 text-left transition hover:border-cyan-300/40 md:grid-cols-[1.4fr_1fr_1fr_100px] md:items-center"><span className="min-w-0"><b className="block truncate text-sm">{row.name || "Guest visitor"}</b><span className="text-[11px] text-slate-400">{row.source_channel} · {row.city_state || "Region unknown"}</span></span><span className="truncate text-xs text-slate-300">{row.inferred_intent_reason}</span><span className="truncate text-xs text-slate-400">{row.exit_page}</span><span className={`text-xs font-black ${row.lead_score_0_100 >= 70 ? "text-orange-300" : "text-cyan-200"}`}>🔥 {row.lead_score_0_100}/100</span></button>)}</div>
      </section>
      {selectedFresh && <div className="fixed inset-0 z-[120] bg-slate-950/70 backdrop-blur-sm" onClick={() => setSelected(null)}><aside role="dialog" aria-modal="true" aria-label="Client journey inspector" className="absolute right-0 top-0 h-full w-full max-w-2xl overflow-y-auto border-l border-white/10 bg-slate-950 p-5 shadow-2xl sm:p-7" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-widest text-cyan-300">360° journey inspector</p><h3 className="mt-1 text-2xl font-black">{selectedFresh.name || "Guest visitor"}</h3><p className="mt-1 text-xs text-slate-400">{selectedFresh.email} {selectedFresh.phone && `· ${selectedFresh.phone}`}</p></div><button type="button" aria-label="Close inspector" onClick={() => setSelected(null)} className="rounded-lg p-2 hover:bg-white/10"><X className="size-5"/></button></div>
        <div className="mt-4 grid grid-cols-2 gap-2 text-xs"><div className="rounded-xl bg-white/5 p-3"><b>Source</b><p className="mt-1 text-cyan-200">{selectedFresh.source_channel} {selectedFresh.utm_campaign && `· ${selectedFresh.utm_campaign}`}</p></div><div className="rounded-xl bg-white/5 p-3"><b>Intent</b><p className="mt-1 text-slate-300">{selectedFresh.inferred_intent_reason}</p></div><div className="rounded-xl bg-white/5 p-3"><b>Location</b><p className="mt-1 text-slate-300">{selectedFresh.city_state || "Unknown"}</p></div><div className="rounded-xl bg-white/5 p-3"><b>Priority / score</b><p className="mt-1 text-orange-200">{selectedFresh.priority} · {selectedFresh.lead_score_0_100}/100</p></div></div>
        <h4 className="mt-6 font-bold">Pipeline</h4><div className="mt-2 flex flex-wrap gap-2">{stages.map((stage) => <button key={stage} type="button" onClick={() => setField(selectedFresh.session_id, "pipeline_stage", stage)} className={`rounded-full border px-3 py-1.5 text-[11px] ${selectedFresh.pipeline_stage === stage ? "border-cyan-300 bg-cyan-300 text-slate-950" : "border-white/10 text-slate-300"}`}>{stage}</button>)}</div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3"><select className="rounded-md border border-white/10 bg-slate-900 px-2 text-sm" value={selectedFresh.priority || "Normal"} onChange={(event) => setField(selectedFresh.session_id, "priority", event.target.value)}><option>Hot</option><option>Warm</option><option>Normal</option></select><Input className={textInput} placeholder="Team / desk" value={team} onChange={(event) => setTeam(event.target.value)}/><Input className={textInput} type="datetime-local" value={followUp} onChange={(event) => setFollowUp(event.target.value)}/></div><Button className="mt-2 bg-cyan-600 hover:bg-cyan-500" onClick={() => update.mutate({ id: selectedFresh.session_id, body: { team_assignment: team, next_follow_up_at: followUp ? new Date(followUp).toISOString() : null } })}>Save assignment & follow-up</Button>
        <h4 className="mt-6 font-bold">Visitor timeline</h4><div className="mt-2 space-y-2">{selectedFresh.page_timeline.map((page, index) => <div key={`${page.entered_at}-${index}`} className="relative rounded-xl border border-white/10 bg-white/[.035] p-3"><p className="truncate text-sm font-bold">{page.title || page.path}</p><p className="mt-1 text-[11px] text-slate-400">{page.path} · {formatDate(page.entered_at)} · {duration(page.dwell_seconds)}</p>{page.action_clicked && <p className="mt-1 text-xs text-cyan-200">Clicked: {page.action_clicked}</p>}</div>)}</div>
        <h4 className="mt-6 font-bold">Timestamped call notes</h4><div className="mt-2 flex gap-2"><Textarea className={textInput} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Write a follow-up note" maxLength={2000}/><Button aria-label="Save call note" disabled={!note.trim()} onClick={() => update.mutate({ id: selectedFresh.session_id, body: { call_note: note } })}><Send className="size-4"/></Button></div><div className="mt-2 space-y-2">{(selectedFresh.call_notes || []).slice().reverse().map((entry) => <div key={entry.id} className="rounded-lg bg-white/5 p-3 text-xs"><p>{entry.text}</p><p className="mt-1 text-slate-500">{entry.author} · {formatDate(entry.created_at)}</p></div>)}</div>
        <div className="mt-5 flex flex-wrap gap-2">{selectedFresh.phone && <a className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950" href={`https://wa.me/${selectedFresh.phone.replace(/\D/g, "")}?text=${encodeURIComponent(`Hello ${selectedFresh.name || ""}, following up from KapaGlobal regarding ${selectedFresh.inferred_intent_reason}.`)}`} target="_blank" rel="noreferrer"><ExternalLink className="size-3"/> WhatsApp follow-up</a>}{selectedFresh.email && <a className="inline-flex items-center gap-2 rounded-lg bg-blue-500 px-3 py-2 text-xs font-bold text-white" href={`mailto:${encodeURIComponent(selectedFresh.email)}?subject=${encodeURIComponent("KapaGlobal follow-up")}`}><ExternalLink className="size-3"/> Email follow-up</a>}</div>
      </aside></div>}
    </div>
  );
}
