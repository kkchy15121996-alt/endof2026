import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import { Activity, ArrowUpRight, ChevronDown, ChevronRight, FileUp, Folder, Loader2, Plus, Rocket, Search, Server, Sparkles, Trash2, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { API_BASE, ApiError, apiDelete, apiGet, apiPost, apiPut, apiUpload, getAuthHeaders } from "@/lib/api";
import type { AdminOverview, BrandHeaderConfig, MediaFile, PdfDraft, PdfDraftQuestion, SiteSettings, TestSeriesOut, TestUiConfig } from "@/lib/types";
import { useMe } from "@/hooks/useMe";
import { PaymentStatus } from "@/components/PaymentStatus";
import { Logo, PageLoader } from "@/components/AppShell";
import CrudSection from "@/components/CrudSection";
import type { Field } from "@/components/CrudSection";
import { MediaView, UploadButton, kindFromType } from "@/components/Media";
import { BOARD_FIELDS, COURSE_FIELDS, BlocksEditor, BrandThemeEditor, DuplicateBoardButton, LiveUpdatesButton, postFields } from "@/components/AdminExtras";
import type { Board } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChangePasswordForm } from "@/components/ChangePasswordDialog";
import { PaymentSettingsPanel } from "@/components/admin/PaymentSettings";
import { ShippingSettingsPanel } from "@/components/admin/ShippingSettings";
import YoutubeReelImporter from "@/components/YoutubeReelImporter";
import CreatorChannelEditor from "@/components/CreatorChannelEditor";
import AdminReelsAnalytics from "@/components/AdminReelsAnalytics";
import SaasTenantAdmin from "@/components/SaasTenantAdmin";
import CreatorFolderManager from "@/components/CreatorFolderManager";
import SectionGuideDock from "@/components/SectionGuideDock";
import { OrdersAdmin } from "@/components/admin/OrdersAdmin";
import { BusinessAnalytics, Customer360, GstInvoiceStudio, StaffRolesManager } from "@/components/admin/EnterpriseAdmin";
import { ExamEligibilityRulesAdmin } from "@/components/ExamEligibility";
import MarketplaceAffiliateStudio from "@/components/admin/MarketplaceAffiliateStudio";
import { DEFAULT_TEST_UI_CONFIG } from "@/lib/testUi";
import { DEFAULT_AUTH_STAGE, type AuthStageSettings } from "@/lib/authStage";
import { DEFAULT_AUTH_INTEGRATIONS, type AdminAuthIntegrationsSettings, type AuthIntegrationsSettings } from "@/lib/authIntegrations";
import { APPEARANCE_THEMES } from "@/lib/appearanceThemes";
import { SITE_UI_CONTROLS, PORTAL_ACL_MODULES, PORTAL_ACL_ROLES } from "@/lib/siteControls";
import AdminCoins from "@/components/AdminCoins";
import AdminCommerce from "@/components/AdminCommerce";
import AdminTaxFilingCenter from "@/components/AdminTaxFilingCenter";
import AdminTrustCenter from "@/components/AdminTrustCenter";
import HelpSupportStudio from "@/components/admin/HelpSupportStudio";
import AdminBatchStudio from "@/components/AdminBatchStudio";
import { canAccessAdmin, isControlPanelUser } from "@/lib/persistedUser";
import SiteControlStudio from "@/components/admin/SiteControlStudio";
import PrintPublishStudio from "@/components/admin/PrintPublishStudio";
import ExamRulePresetEditor from "@/components/ExamRulePresetEditor";
import { EXAM_PRESETS, type ExamRules } from "@/lib/examPresets";
import EcosystemHubAdmin from "@/components/admin/EcosystemHubAdmin";
import FooterEcosystemBadgeStudio from "@/components/admin/FooterEcosystemBadgeStudio";
import VisitorJourneyCommandCenter from "@/components/admin/VisitorJourneyCommandCenter";

const PRODUCT_FIELDS: Field[] = [
  { key: "title", label: "Title", type: "text", required: true },
  { key: "subtitle", label: "Subtitle", type: "text" },
  { key: "kind", label: "Type", type: "select", choices: ["book", "notes", "kit"] },
  { key: "description", label: "Description", type: "textarea" },
  { key: "price", label: "Price (₹)", type: "number" },
  { key: "mrp", label: "MRP / strike-through price (₹)", type: "number" },
  { key: "weight_grams", label: "Weight (grams, for per-500 g delivery charges)", type: "number" },
  { key: "image_url", label: "Image", type: "file" },
  { key: "published", label: "Published", type: "bool" },
];

const SUBJECTS = ["Polity", "History", "Geography", "Economy", "Environment", "Science & Technology", "CSAT", "General", "Mixed"];
const TEST_SUBJECTS = [
  "Polity", "History", "Geography", "Economy", "Science & Technology", "Environment",
  "Quantitative Aptitude", "Reasoning", "English", "Current Affairs", "General Awareness",
  "State Special", "Banking Awareness", "Data Interpretation", "General Science", "Static GK",
  "Defence GK", "General", "Mixed",
];
const card = "rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]";

function authIntegrationDraft(source?: AdminAuthIntegrationsSettings): AuthIntegrationsSettings {
  return {
    ...DEFAULT_AUTH_INTEGRATIONS,
    mode: source?.mode === "test" ? "test" : "live",
    google_client_id: source?.google_client_id || "",
    google_client_secret: "",
    google_login_enabled: Boolean(source?.google_login_enabled),
    otp_provider: source?.otp_provider || DEFAULT_AUTH_INTEGRATIONS.otp_provider,
    whatsapp_provider: source?.whatsapp_provider || DEFAULT_AUTH_INTEGRATIONS.whatsapp_provider,
    whatsapp_api_key: "",
    whatsapp_template_id: source?.whatsapp_template_id || "",
    whatsapp_phone_number_id: source?.whatsapp_phone_number_id || "",
    whatsapp_sender_id: source?.whatsapp_sender_id || "",
    whatsapp_otp_enabled: Boolean(source?.whatsapp_otp_enabled),
    sms_api_key: "",
    sms_sender_id: source?.sms_sender_id || "",
    dlt_template_id: source?.dlt_template_id || "",
    sms_otp_enabled: Boolean(source?.sms_otp_enabled),
    twilio_account_sid: source?.twilio_account_sid || "",
    email_otp_enabled: source?.email_otp_enabled !== false,
    email_provider: source?.email_provider || DEFAULT_AUTH_INTEGRATIONS.email_provider,
    smtp_host: source?.smtp_host || "",
    smtp_port: typeof source?.smtp_port === "number" ? source.smtp_port : DEFAULT_AUTH_INTEGRATIONS.smtp_port,
    smtp_user: source?.smtp_user || "",
    smtp_pass: "",
    smtp_from_email: source?.smtp_from_email || "",
    smtp_from_name: source?.smtp_from_name || DEFAULT_AUTH_INTEGRATIONS.smtp_from_name,
    resend_api_key: "",
  };
}

const CA_FIELDS: Field[] = [
  { key: "title", label: "Title", type: "text", required: true },
  { key: "date", label: "Date (YYYY-MM-DD)", type: "text", required: true },
  { key: "category", label: "Category (GS-1/2/3/4, Prelims Pointer)", type: "text", required: true },
  { key: "priority", label: "Priority", type: "select", choices: ["must_read", "important", "useful", "low"] },
  { key: "section", label: "News section", type: "select", choices: ["National", "International", "Economy", "Polity & Governance", "Environment", "Science & Tech", "Sports & Awards", "Editorial"] },
  { key: "is_live", label: "LIVE story (blinking red tag on the news desk)", type: "bool" },
  { key: "summary", label: "Summary", type: "textarea", required: true },
  { key: "body", label: "Full article (blank line = new paragraph)", type: "textarea", required: true },
  { key: "key_points", label: "Key points", type: "lines" },
  { key: "gs_tags", label: "GS tags", type: "lines" },
  { key: "source", label: "Source", type: "text" },
  { key: "media", label: "Images / video / audio", type: "media" },
];
const Q_FIELDS: Field[] = [
  { key: "kind", label: "Type", type: "select", choices: ["pyq", "ca", "ai"] },
  { key: "question_text", label: "Question", type: "textarea", required: true },
  { key: "options", label: "Options", type: "options" },
  { key: "answer_key", label: "Correct option", type: "select", choices: ["A", "B", "C", "D"] },
  { key: "explanation", label: "Explanation", type: "textarea", required: true },
  { key: "trap_note", label: "Trap note (examiner's lens)", type: "textarea" },
  { key: "subject", label: "Subject", type: "select", choices: TEST_SUBJECTS },
  { key: "topic", label: "Topic", type: "text" },
  { key: "difficulty", label: "Difficulty", type: "select", choices: ["easy", "medium", "hard"] },
  { key: "year", label: "Year", type: "number" },
  { key: "exam", label: "Exam label (e.g. UPSC Prelims 2024)", type: "text" },
  { key: "source", label: "Source / book reference", type: "text" },
  { key: "ca_id", label: "Linked current-affair id (optional)", type: "text" },
  { key: "image_url", label: "Question image / diagram", type: "file" },
];
const TEST_FIELDS: Field[] = [
  { key: "title", label: "Title", type: "text", required: true },
  { key: "description", label: "Description", type: "textarea" },
  { key: "subject", label: "Subject", type: "select", choices: TEST_SUBJECTS },
  { key: "exam_category", label: "Exam category", type: "select", choices: ["UPSC CSE (IAS/IPS)", "State PCS (RAS/UPPSC/BPSC/MPPSC)", "SSC (CGL/CHSL/CPO)", "Banking (IBPS/SBI/RBI)", "Defence (CDS/NDA/AFCAT)", "Railways (RRB NTPC/Group D)"] },
  { key: "kind", label: "Type", type: "select", choices: ["full", "sectional", "pyq", "current_affairs"] },
  { key: "difficulty", label: "Difficulty", type: "select", choices: ["easy", "medium", "hard"] },
  { key: "duration_mins", label: "Duration (minutes)", type: "number" },
  { key: "marks_per_q", label: "Marks per question", type: "number" },
  { key: "negative", label: "Negative per wrong", type: "number" },
  { key: "question_ids", label: "Question ids (one per line — copy from Questions tab)", type: "ids" },
  { key: "exam_template", label: "Exam template", type: "select", choices: ["NTA_JEE_NEET", "SSC_TCS", "BANKING_IBPS"] },
  { key: "marks_correct", label: "Marks correct", type: "number" },
  { key: "marks_wrong", label: "Marks wrong / negative", type: "number" },
  { key: "sectional_timer_enabled", label: "Sectional timer enabled", type: "bool" },
  { key: "section_durations", label: "Section durations JSON (PART-A:20)", type: "text" },
  { key: "sectional_switching_allowed", label: "Free section switching", type: "bool" },
  { key: "shuffle_sections", label: "Shuffle sections", type: "bool" },
  { key: "shuffle_questions", label: "Shuffle questions", type: "bool" },
  { key: "shuffle_options", label: "Shuffle options", type: "bool" },
  { key: "enable_onscreen_calculator", label: "On-screen calculator", type: "bool" },
  { key: "enforce_fullscreen", label: "Enforce fullscreen", type: "bool" },
  { key: "cbt_enabled", label: "CBT enabled", type: "bool" },
  { key: "allow_pause_test", label: "Allow pause test", type: "bool" },
  { key: "allow_early_submit", label: "Allow early submit", type: "bool" },
];
const MAINS_FIELDS: Field[] = [
  { key: "date", label: "Date (YYYY-MM-DD)", type: "text", required: true },
  { key: "paper", label: "Paper", type: "select", choices: ["GS-1", "GS-2", "GS-3", "GS-4", "Essay"] },
  { key: "subject", label: "Subject", type: "text" },
  { key: "topic", label: "Topic", type: "text" },
  { key: "directive", label: "Directive (Examine, Discuss…)", type: "text" },
  { key: "question_text", label: "Question", type: "textarea", required: true },
  { key: "marks", label: "Marks", type: "number" },
  { key: "word_limit", label: "Word limit", type: "number" },
];
const MAT_FIELDS: Field[] = [
  { key: "title", label: "Title", type: "text", required: true },
  { key: "kind", label: "Type", type: "select", choices: ["video", "audio", "pdf", "image", "article"] },
  { key: "subject", label: "Subject", type: "select", choices: SUBJECTS },
  { key: "description", label: "Short description", type: "textarea" },
  { key: "url", label: "File (upload) or YouTube / external link", type: "file" },
  { key: "thumbnail_url", label: "Thumbnail image", type: "file" },
  { key: "body", label: "Notes / article text", type: "textarea" },
];

function CoverButton({ id, hasImage }: { id: string; hasImage: boolean }) {
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  const qc = useQueryClient();
  const gen = useMutation({
    mutationFn: () => apiPost<{ url: string }>(`/admin/current-affairs/${id}/cover`),
    onSuccess: () => { toast.success("AI cover added to the story"); qc.invalidateQueries(); },
    onError: (err) => toast.error((err instanceof ApiError && (err.body as { detail?: string } | null)?.detail) || "Cover generation failed"),
  });
  if (me?.role === "manager" && !access?.permissions?.["current-affairs"]?.can_edit) return null;
  return (
    <button data-testid={`admin-ai-cover-${id}`} disabled={gen.isPending} onClick={() => gen.mutate()}
      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${hasImage ? "text-slate-500 hover:bg-slate-100" : "bg-violet-50 text-violet-700 hover:bg-violet-100"}`}>
      {gen.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} {gen.isPending ? "Painting…" : hasImage ? "New AI cover" : "AI cover"}
    </button>
  );
}

function QuizRegenerate() {
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  const qc = useQueryClient();
  const regen = useMutation({
    mutationFn: () => apiPost<{ test_id: string }>("/admin/news-quiz/regenerate"),
    onSuccess: () => { toast.success("Today's News Quiz rebuilt from the latest stories"); qc.invalidateQueries(); },
    onError: () => toast.error("Could not rebuild the quiz"),
  });
  if (me?.role === "manager" && !access?.permissions?.["current-affairs"]?.can_edit) return null;
  return (
    <Button data-testid="admin-regenerate-quiz" variant="outline" className="rounded-full" disabled={regen.isPending} onClick={() => regen.mutate()}>
      {regen.isPending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Rebuild today's News Quiz
    </Button>
  );
}

type DrillItem = Record<string, unknown>;
type DrillResult = { metric_key: string; count: number; items: DrillItem[] };
type ActivityEvent = { id: string; title: string; author_name: string; author_role: string; target_url: string; folder_path: string; created_at?: string; metrics: Record<string, unknown> };

const ADMIN_METRICS = [
  ["Students", "students"], ["New This Week", "new_this_week"], ["MCQ Attempts", "mcq_attempts"], ["Tests Taken", "tests_taken"], ["Mains Evaluated", "mains_evaluated"],
  ["Current Affairs", "current_affairs"], ["Questions", "questions"], ["Tests", "tests"], ["Mains Questions", "mains_questions"], ["Materials", "materials"],
  ["Boards", "boards"], ["Board Posts", "board_posts"], ["Courses", "courses"], ["Products", "products"], ["Reels", "reels"], ["Partner Vendors", "partner_vendors"], ["SaaS Tenants", "saas_tenants"],
] as const;
const metricCount = (label: string, data: AdminOverview) => {
  const direct: Record<string, number> = { Students: data.users, "New This Week": data.new_users_7d, "MCQ Attempts": data.attempts, "Tests Taken": data.tests_taken, "Mains Evaluated": data.mains_answers };
  const aliases: Record<string, string> = { "Current Affairs": "current_affairs", Questions: "questions", Tests: "tests", "Mains Questions": "mains_questions", Materials: "materials", Boards: "boards", "Board Posts": "board_posts", Courses: "courses", Products: "products", Reels: "reels", "Partner Vendors": "partner_vendors", "SaaS Tenants": "saas_tenants" };
  return direct[label] ?? data.content[aliases[label] ?? ""] ?? 0;
};

function AdminMetricExplorer({ metricKey, title, onClose }: { metricKey: string; title: string; onClose: () => void }) {
  const [search, setSearch] = useState(""); const [selected, setSelected] = useState<DrillItem | null>(null);
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ["admin", "drilldown", metricKey], queryFn: () => apiGet<DrillResult>(`/admin/drilldown/${metricKey}`), refetchInterval: 10_000 });
  const profileId = metricKey === "students" || metricKey === "new_this_week" ? String(selected?.id ?? "") : "";
  const profileQuery = useQuery({ queryKey: ["admin", "drilldown-profile", profileId], queryFn: () => apiGet<DrillItem>(`/admin/users/${profileId}/profile`), enabled: Boolean(profileId) });
  const rows = (data?.items ?? []).filter((row) => JSON.stringify(row).toLowerCase().includes(search.toLowerCase()));
  const columns = metricKey === "students" || metricKey === "new_this_week" ? [["Student", "name"], ["Email", "email"], ["City / State", "city"], ["Target Exams", "target_exams"], ["Tests", "tests_taken"], ["Avg Score %", "avg_score_pct"], ["Saved", "reels_saved"], ["Last Active", "last_active_at"]] : metricKey === "tests" ? [["Test", "title"], ["Folder", "folder_path"], ["Created By", "author_name"], ["Questions", "question_count"], ["Attempts", "attempts_count"], ["Avg Score", "avg_score"]] : metricKey === "questions" ? [["Question", "question_text"], ["Source", "created_by"], ["Topic", "topic"], ["Wrong %", "wrong_attempt_pct"], ["Attempts", "attempts_count"]] : metricKey === "tests_taken" ? [["Test", "test_title"], ["Student", "user_name"], ["Score", "score"], ["Submitted", "submitted_at"]] : metricKey === "mcq_attempts" ? [["Question", "question_title"], ["Student", "user_name"], ["Result", "is_correct"], ["Date", "created_at"]] : metricKey === "mains_evaluated" ? [["Student", "student_name"], ["Question", "question_text"], ["Submitted", "submitted_at"], ["Evaluator Status", "evaluator_status"], ["Score", "score"]] : [["Name / Content", "title"], ["Creator", "author_name"], ["Role / Source", "author_role"], ["Folder / Category", "folder_path"], ["Status", "status"], ["Created", "created_at"]];
  const value = (row: DrillItem, key: string) => { const v = row[key]; if (Array.isArray(v)) return v.map((x) => typeof x === "string" ? x : JSON.stringify(x)).join(", "); if (typeof v === "object" && v) return JSON.stringify(v); if (typeof v === "boolean") return v ? "Correct / Yes" : "Wrong / No"; return v == null || v === "" ? "—" : String(v); };
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`${title} explorer`}>
    <div className="flex max-h-[92dvh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border bg-white shadow-2xl">
      <header className="flex items-start justify-between gap-4 border-b bg-slate-50 px-5 py-4"><div><p className="text-xs font-semibold uppercase tracking-widest text-sky-700">Live Admin Explorer · {data?.count ?? 0} records</p><h2 className="mt-1 font-heading text-2xl">{title}</h2></div><div className="flex gap-2"><Button type="button" variant="outline" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? <Loader2 className="size-4 animate-spin"/> : <Activity className="size-4"/>} Refresh</Button><Button type="button" variant="outline" onClick={onClose} aria-label="Close explorer"><X className="size-4"/></Button></div></header>
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3"><label className="relative min-w-52 flex-1"><Search className="absolute left-3 top-2.5 size-4 text-slate-400"/><input className="h-10 w-full rounded-lg border pl-9 pr-3 text-sm" placeholder="Search live records…" value={search} onChange={(event)=>setSearch(event.target.value)}/></label><span className="text-xs text-slate-500">Showing {rows.length} of {data?.items.length ?? 0}. Refreshes every 30 seconds.</span></div>
      {isLoading ? <div className="grid min-h-56 place-items-center"><Loader2 className="size-7 animate-spin text-sky-700"/></div> : error ? <div className="p-8 text-center text-rose-700">Could not load this live drill-down. {error instanceof Error ? error.message : ""}</div> : <div className="min-h-0 overflow-auto"><table className="min-w-full text-left text-sm"><thead className="sticky top-0 bg-white shadow-sm"><tr>{columns.map(([label])=><th key={label} className="whitespace-nowrap px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-500">{label}</th>)}<th className="px-4 py-3 text-xs font-bold uppercase text-slate-500">Actions</th></tr></thead><tbody>{rows.map((row,index)=><tr key={String(row.id ?? row._id ?? index)} className="border-t hover:bg-sky-50/60">{columns.map(([,key])=><td key={key} className={`max-w-72 px-4 py-3 ${key === "question_text" || key === "title" || key === "test_title" ? "min-w-56" : "whitespace-nowrap"}`}><span className={key === "question_text" ? "line-clamp-2" : ""}>{value(row,key)}</span></td>)}<td className="whitespace-nowrap px-4 py-3"><div className="flex gap-2">{(metricKey === "students" || metricKey === "new_this_week") && <Button type="button" size="sm" variant="outline" onClick={()=>setSelected(row)}>Profile & Log</Button>}<a className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-50" href={String(row.target_url ?? "#")} target={String(row.target_url ?? "").startsWith("http") ? "_blank" : undefined}>Open ↗</a>{["tests","questions","current_affairs","boards","board_posts","courses","products","mains_questions","mains_evaluated"].includes(metricKey) && <a className="rounded-md border px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50" href={`/admin?tab=${metricKey === "mains_evaluated" ? "mains" : metricKey}&item=${encodeURIComponent(String(row.id ?? ""))}`}>{metricKey === "mains_evaluated" ? "Inspect / Grade" : metricKey === "courses" || metricKey === "products" ? "Approve / Edit" : metricKey === "tests" ? "Edit / Questions" : "Edit / Inspect"}</a>}</div></td></tr>)}{rows.length===0&&<tr><td colSpan={columns.length+1} className="p-10 text-center text-slate-500">No matching records found.</td></tr>}</tbody></table></div>}
      {selected && <div className="absolute inset-0 z-10 flex justify-end bg-slate-950/40" onClick={()=>setSelected(null)}><section className="h-full w-full max-w-xl overflow-y-auto bg-white p-5 shadow-2xl" onClick={(event)=>event.stopPropagation()}><div className="flex justify-between"><div><p className="text-xs font-bold uppercase tracking-widest text-sky-700">Student profile & movement</p><h3 className="mt-1 font-heading text-2xl">{String(selected.name ?? selected.email ?? "Student")}</h3></div><Button type="button" variant="outline" onClick={()=>setSelected(null)}><X className="size-4"/></Button></div>{profileQuery.isLoading?<div className="p-8"><Loader2 className="size-5 animate-spin"/></div>:profileQuery.error?<p className="mt-5 text-sm text-rose-700">Profile endpoint unavailable for this account.</p>:<pre className="mt-5 whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-4 text-xs">{JSON.stringify(profileQuery.data,null,2)}</pre>}</section></div>}
    </div>
  </div>;
}

function Overview() {
  const { data } = useQuery({ queryKey: ["admin", "overview"], queryFn: () => apiGet<AdminOverview>("/admin/overview"), refetchInterval: 10_000 });
  const [metric, setMetric] = useState<(typeof ADMIN_METRICS)[number] | null>(null);
  const activity = useQuery({ queryKey: ["admin", "activity-stream"], queryFn: () => apiGet<{ events: ActivityEvent[] }>("/admin/activity-stream"), refetchInterval: 10_000 });
  if (!data) return <PageLoader label="Crunching platform stats" />;
  return <div className="space-y-6" data-testid="admin-overview"><div className="flex justify-end"><QuizRegenerate /></div>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">{ADMIN_METRICS.map(([label,key])=><button type="button" key={key} onClick={()=>setMetric([label,key] as (typeof ADMIN_METRICS)[number])} className={`${card} group cursor-pointer text-left transition duration-200 hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 active:ring-2 active:ring-sky-600`} data-testid={`admin-stat-${label.replace(/\s+/g,"-").toLowerCase()}`}><p className="font-mono text-3xl font-bold text-sky-700">{metricCount(label,data).toLocaleString()}</p><p className="mt-1 text-xs font-semibold text-slate-600">{label}</p><span className="mt-3 inline-flex rounded-full bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-800 opacity-80 group-hover:opacity-100">Click to Inspect →</span></button>)}</div>
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3"><div className={card}><h3 className="font-heading text-xl">Signups — last 14 days</h3><div className="mt-4 h-56"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.signups}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0"/><XAxis dataKey="label" tick={{fontSize:10,fill:"#64748B"}} axisLine={false} tickLine={false}/><Tooltip/><Bar dataKey="value" name="Signups" fill="#0284C7" radius={[6,6,0,0]}/></BarChart></ResponsiveContainer></div></div>
      <div className={card}><h3 className="font-heading text-xl">Most-missed questions</h3><div className="mt-4 space-y-3">{data.most_missed.map((b,i)=><button type="button" key={i} onClick={()=>setMetric(["Questions","questions"])} className="block w-full rounded-lg p-2 text-left text-sm hover:bg-rose-50"><p className="truncate text-slate-700">{b.label}</p><p className="font-mono text-xs text-rose-600">{b.accuracy}% correct · {b.attempted} attempts · Inspect question bank →</p></button>)}</div></div>
      <div className={card}><div className="flex items-center justify-between gap-2"><h3 className="font-heading text-xl">Who Posted & Did What</h3><span className="flex items-center gap-1 text-[10px] font-bold text-emerald-700"><span className="size-2 animate-pulse rounded-full bg-emerald-500"/> LIVE</span></div><p className="mt-1 text-xs text-slate-500">Real-time platform pulse · auto-refresh 15s</p><div className="mt-3 max-h-72 space-y-2 overflow-y-auto">{activity.data?.events.map((event)=><a key={event.id} href={event.target_url} className="block rounded-xl border p-3 transition hover:border-sky-300 hover:bg-sky-50"><p className="line-clamp-2 text-sm font-semibold text-slate-800">{event.title}</p><p className="mt-1 text-xs text-slate-500">{event.author_name} · {event.author_role} · {event.folder_path}</p><p className="mt-1 text-[10px] text-slate-400">{event.created_at ? new Date(event.created_at).toLocaleString() : "Recently"} <ArrowUpRight className="ml-1 inline size-3"/></p></a>)}{activity.isLoading&&<p className="text-sm text-slate-500">Loading activity…</p>}{!activity.isLoading&&!activity.data?.events.length&&<p className="text-sm text-slate-500">No recent activity records yet.</p>}</div></div>
    </div>{metric&&<AdminMetricExplorer metricKey={metric[1]} title={`${metric[0]} · Live Drill-Down`} onClose={()=>setMetric(null)}/>}
  </div>;
}

function SiteEditor() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site") });
  const [s, setS] = useState<SiteSettings | null>(null);
  useEffect(() => { if (data && !s) setS(data); }, [data, s]);
  const save = useMutation({
    mutationFn: (body: SiteSettings) => apiPut<SiteSettings>("/admin/site", body),
    onSuccess: () => { toast.success("Landing page updated"); qc.invalidateQueries({ queryKey: ["site"] }); },
    onError: () => toast.error("Could not save site settings"),
  });
  if (!s) return <PageLoader />;
  const set = <K extends keyof SiteSettings>(k: K, v: SiteSettings[K]) => setS({ ...s, [k]: v });
  return (
    <div className="space-y-6" data-testid="admin-site-editor">
      <BrandThemeEditor s={s} set={set} />
      <BlocksEditor blocks={s.blocks} onChange={(b) => set("blocks", b)} />
      <div className={card + " space-y-4"}>
        <h3 className="font-heading text-xl">Hero section</h3>
        <Input data-testid="site-hero-title" value={s.hero_title} onChange={(e) => set("hero_title", e.target.value)} />
        <Textarea data-testid="site-hero-subtitle" value={s.hero_subtitle} onChange={(e) => set("hero_subtitle", e.target.value)} />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input data-testid="site-hero-badge" placeholder="Badge" value={s.hero_badge} onChange={(e) => set("hero_badge", e.target.value)} />
          <Input data-testid="site-cta-label" placeholder="CTA label" value={s.cta_label} onChange={(e) => set("cta_label", e.target.value)} />
          <Input data-testid="site-announcement" placeholder="Announcement bar (optional)" value={s.announcement} onChange={(e) => set("announcement", e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Input data-testid="site-hero-image" className="flex-1" value={s.hero_image_url} onChange={(e) => set("hero_image_url", e.target.value)} />
          <UploadButton testid="site-hero-image-upload" accept="image/*" label="Upload hero image" onUploaded={(f) => set("hero_image_url", f.url)} />
        </div>
        {s.hero_image_url && <img src={s.hero_image_url} alt="hero preview" className="h-40 rounded-xl object-cover" />}
      </div>

      <div className={card + " space-y-3"}>
        <div className="flex items-center justify-between"><h3 className="font-heading text-xl">Banners (carousel)</h3>
          <Button size="sm" variant="outline" data-testid="site-add-banner" onClick={() => set("banners", [...s.banners, { title: "New banner", subtitle: "", image_url: "", link: "" }])}><Plus className="size-4" /> Banner</Button></div>
        {s.banners.map((b, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-12" data-testid={`site-banner-${i}`}>
            <Input className="md:col-span-3" placeholder="Title" value={b.title} onChange={(e) => set("banners", s.banners.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} />
            <Input className="md:col-span-4" placeholder="Subtitle" value={b.subtitle} onChange={(e) => set("banners", s.banners.map((x, j) => j === i ? { ...x, subtitle: e.target.value } : x))} />
            <Input className="md:col-span-2" placeholder="Link (/test-series)" value={b.link} onChange={(e) => set("banners", s.banners.map((x, j) => j === i ? { ...x, link: e.target.value } : x))} />
            <div className="flex items-center gap-2 md:col-span-3">
              <UploadButton accept="image/*" label={b.image_url ? "Replace" : "Image"} onUploaded={(f) => set("banners", s.banners.map((x, j) => j === i ? { ...x, image_url: f.url } : x))} />
              <button onClick={() => set("banners", s.banners.filter((_, j) => j !== i))} className="text-rose-500"><Trash2 className="size-4" /></button>
            </div>
          </div>
        ))}
      </div>

      <div className={card + " space-y-3"}>
        <div className="flex items-center justify-between"><h3 className="font-heading text-xl">Stats strip & testimonials</h3>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => set("stats", [...s.stats, { value: "0", label: "label" }])}><Plus className="size-4" /> Stat</Button>
            <Button size="sm" variant="outline" onClick={() => set("testimonials", [...s.testimonials, { name: "Name", air: "", quote: "" }])}><Plus className="size-4" /> Testimonial</Button>
          </div></div>
        {s.stats.map((st, i) => (
          <div key={`st${i}`} className="flex gap-2">
            <Input className="w-32" value={st.value} onChange={(e) => set("stats", s.stats.map((x, j) => j === i ? { ...x, value: e.target.value } : x))} />
            <Input value={st.label} onChange={(e) => set("stats", s.stats.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
            <button onClick={() => set("stats", s.stats.filter((_, j) => j !== i))} className="text-rose-500"><X className="size-4" /></button>
          </div>
        ))}
        {s.testimonials.map((t, i) => (
          <div key={`t${i}`} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-12">
            <Input className="md:col-span-2" value={t.name} onChange={(e) => set("testimonials", s.testimonials.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
            <Input className="md:col-span-3" placeholder="AIR / tagline" value={t.air} onChange={(e) => set("testimonials", s.testimonials.map((x, j) => j === i ? { ...x, air: e.target.value } : x))} />
            <Input className="md:col-span-6" placeholder="Quote" value={t.quote} onChange={(e) => set("testimonials", s.testimonials.map((x, j) => j === i ? { ...x, quote: e.target.value } : x))} />
            <button onClick={() => set("testimonials", s.testimonials.filter((_, j) => j !== i))} className="text-rose-500 md:col-span-1"><X className="size-4" /></button>
          </div>
        ))}
      </div>
      <Button data-testid="site-save-button" size="lg" className="w-full rounded-full bg-emerald-600 hover:bg-emerald-700" disabled={save.isPending} onClick={() => save.mutate(s)}>
        {save.isPending ? "Saving…" : "Publish landing page"}
      </Button>
    </div>
  );
}

function PdfImporter() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<PdfDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState({ title: "", subject: "Mixed", exam_category: "UPSC CSE (IAS/IPS)", difficulty: "medium", duration_mins: 30, marks_per_q: 2, negative: 0.66 });

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setDraft(null);
    try {
      const d = await apiUpload<PdfDraft>("/admin/pdf-import", f);
      setDraft(d);
      setMeta((m) => ({ ...m, title: m.title || f.name.replace(/\.pdf$/i, ""), duration_mins: Math.max(10, Math.round(d.questions.length * 1.2)) }));
      toast.success(`${d.questions.length} questions extracted — review below`);
    } catch (err) {
      toast.error((err instanceof ApiError && (err.body as { detail?: string } | null)?.detail) || "PDF import failed");
    } finally { setBusy(false); }
  };

  const save = useMutation({
    mutationFn: () => apiPost("/admin/pdf-import/save", { ...meta, questions: draft!.questions }),
    onSuccess: () => { toast.success("Test published to Test Series"); setDraft(null); qc.invalidateQueries(); },
    onError: () => toast.error("Could not save the test"),
  });

  const upd = (i: number, patch: Partial<PdfDraftQuestion>) =>
    setDraft((d) => d && { ...d, questions: d.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) });

  return (
    <div className="space-y-6" data-testid="admin-pdf-importer">
      <div className={card + " text-center"}>
        <FileUp className="mx-auto size-10 text-sky-500" />
        <h3 className="mt-3 font-heading text-2xl">PDF → Test converter</h3>
        <p className="mx-auto mt-1 max-w-lg text-sm text-slate-500">Upload a question paper or notes — text PDF, scanned PDF, or a phone photo (jpg/png, ≤20 MB). AI reads it (OCR for scans) and extracts MCQs with answers & explanations — review, edit, then publish as a timed test.</p>
        <label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-full bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-sky-700">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />} {busy ? "Reading PDF with AI (up to a minute)…" : "Choose PDF or photo"}
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" data-testid="pdf-import-input" disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
      </div>
      {draft && (
        <>
          <div className={card + " grid grid-cols-1 gap-3 md:grid-cols-4"}>
            <Input data-testid="pdf-test-title" className="md:col-span-2" placeholder="Test title" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />
            <select className="h-9 rounded-lg border border-slate-200 px-2 text-sm" value={meta.subject} onChange={(e) => setMeta({ ...meta, subject: e.target.value })}>{TEST_SUBJECTS.map((x) => <option key={x}>{x}</option>)}</select>
            <select className="h-9 rounded-lg border border-slate-200 px-2 text-sm" value={meta.exam_category} onChange={(e) => setMeta({ ...meta, exam_category: e.target.value })}>{["UPSC CSE (IAS/IPS)", "State PCS (RAS/UPPSC/BPSC/MPPSC)", "SSC (CGL/CHSL/CPO)", "Banking (IBPS/SBI/RBI)", "Defence (CDS/NDA/AFCAT)", "Railways (RRB NTPC/Group D)"].map((x) => <option key={x}>{x}</option>)}</select>
            <Input type="number" title="Minutes" value={meta.duration_mins} onChange={(e) => setMeta({ ...meta, duration_mins: Number(e.target.value) })} />
            <select className="h-9 rounded-lg border border-slate-200 px-2 text-sm" value={meta.difficulty} onChange={(e) => setMeta({ ...meta, difficulty: e.target.value })}>{["easy", "medium", "hard"].map((x) => <option key={x}>{x}</option>)}</select>
            <Input type="number" step="0.01" title="Negative" value={meta.negative} onChange={(e) => setMeta({ ...meta, negative: Number(e.target.value) })} />
          </div>
          <p className="text-sm text-slate-500" data-testid="pdf-draft-count">{draft.questions.length} questions from {draft.filename} ({draft.pages} pages)</p>
          {draft.questions.map((q, i) => (
            <div key={i} className={card + " space-y-2"} data-testid={`pdf-draft-q-${i}`}>
              <div className="flex items-center justify-between"><span className="font-mono text-xs font-bold text-slate-400">Q{i + 1} · {q.subject}</span>
                <button onClick={() => setDraft({ ...draft, questions: draft.questions.filter((_, j) => j !== i) })} className="text-rose-500"><Trash2 className="size-4" /></button></div>
              <Textarea value={q.question_text} onChange={(e) => upd(i, { question_text: e.target.value })} />
              {q.options.map((o, oi) => (
                <div key={o.key} className="flex items-center gap-2">
                  <button onClick={() => upd(i, { answer_key: o.key })} className={`size-7 shrink-0 rounded-full border text-xs font-bold ${q.answer_key === o.key ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300"}`}>{o.key}</button>
                  <Input value={o.text} onChange={(e) => upd(i, { options: q.options.map((x, j) => (j === oi ? { ...x, text: e.target.value } : x)) })} />
                </div>
              ))}
              <Textarea className="text-xs" value={q.explanation} placeholder="Detailed explanation" onChange={(e) => upd(i, { explanation: e.target.value })} />
              <Textarea className="text-xs" value={q.trap_note ?? ""} placeholder="Examiner trap and elimination insight" onChange={(e) => upd(i, { trap_note: e.target.value })} />
            </div>
          ))}
          <Button data-testid="pdf-publish-button" size="lg" className="w-full rounded-full bg-emerald-600 hover:bg-emerald-700" disabled={save.isPending || !meta.title} onClick={() => save.mutate()}>
            {save.isPending ? "Publishing…" : `Publish test (${draft.questions.length} questions)`}
          </Button>
        </>
      )}
    </div>
  );
}

type BulkQuestionDraft = {
  question_text: string;
  statements: string[];
  options: { key: string; text: string }[];
  answer_key: string;
  explanation: string;
  heavy_explanation: string;
  trap_note?: string | null;
  trap_analysis?: string | null;
  subject: string;
  topic?: string | null;
  topic_tag?: string | null;
  difficulty: string;
  year?: number | null;
  exam?: string | null;
  source?: string | null;
  pyq_source?: string | null;
  source_url?: string | null;
  kind: string;
};
type BulkTestDraft = {
  title: string; description: string; subject: string; exam_category: string; kind: string; difficulty: string;
  duration_mins: number; marks_per_q: number; negative: number; questions: BulkQuestionDraft[]; exam_preset?: string; exam_template?: string; timer_mode?: "overall" | "sectional" | "untimed"; sectional_timer_enabled?: boolean; sectional_lock?: boolean; sectional_switching_allowed?: boolean; sections?: string[]; section_durations?: Record<string, number>; allow_pause_test?: boolean;
};

const TEST_CATEGORIES = ["UPSC CSE (IAS/IPS)", "State PCS (RAS/UPPSC/BPSC/MPPSC)", "SSC (CGL/CHSL/CPO)", "Banking (IBPS/SBI/RBI)", "Defence (CDS/NDA/AFCAT)", "Railways (RRB NTPC/Group D)"];
type TestOptionListKey = "category_options" | "subject_options" | "type_options" | "difficulty_options";
const FILTER_OPTION_GROUPS: [TestOptionListKey, string][] = [
  ["category_options", "Exam categories"],
  ["subject_options", "Subjects"],
  ["type_options", "Test types"],
  ["difficulty_options", "Difficulty levels"],
];
const TEST_COPY_FIELDS = [
  ["catalog_eyebrow", "Catalog eyebrow"], ["catalog_title", "Catalog heading"], ["catalog_description", "Catalog description"], ["loading_catalog", "Catalog loading message"], ["loading_analytics", "Analytics loading message"], ["filters_title", "Filter section heading"], ["reset_filters", "Reset filters button"],
  ["category_filter", "Exam category filter"], ["type_filter", "Test type filter"], ["subject_filter", "Subject filter"],
  ["difficulty_filter", "Difficulty filter"], ["all_tests", "All filters option"], ["attempts_title", "Attempt history heading"],
  ["analytics_title", "Analytics heading"], ["question_label", "Question counter"], ["palette_title", "Palette heading"],
  ["previous", "Previous button"], ["mark_review_next", "Review button"], ["clear_response", "Clear answer button"],
  ["save_next", "Save and next button"], ["submit_test", "Submit button"], ["submit_prompt", "Submit confirmation heading"],
  ["solutions_title", "Solutions heading"], ["explanation_label", "Explanation label"], ["trap_label", "Examiner trap label"],
  ["source_label", "Source label"], ["source_link", "Source link label"], ["original_practice_badge", "Original practice badge"],
  ["authorized_import_badge", "Authorized import badge"], ["study_window_label", "Study window label"], ["start_test", "Start test button"], ["view_analysis", "View analysis button"],
  ["total_marks", "Total marks label"], ["negative_marking", "Negative marking label"], ["time_taken", "Time taken label"],
  ["subject_breakdown", "Subject breakdown heading"], ["tests_attempted", "Tests attempted metric"], ["average_accuracy", "Average accuracy metric"],
  ["submit_description", "Submit confirmation details"], ["average_score", "Average score metric"], ["best_score", "Best score metric"], ["average_time", "Average time metric"],
  ["practice_time", "Practice time metric"], ["recent_score_trend", "Score trend heading"], ["no_subject_analysis", "Empty subject analysis copy"],
  ["answered_label", "Answered palette label"], ["marked_label", "Marked palette label"], ["visited_unanswered_label", "Visited palette label"],
  ["not_visited_label", "Not visited palette label"], ["attempted_status", "Attempted badge"], ["correct_label", "Correct status"],
  ["wrong_label", "Wrong status"], ["unattempted_label", "Unattempted status"], ["correct_answer_label", "Correct answer label"],
  ["keep_writing", "Keep writing button"], ["no_filter_results", "No filter results message"], ["catalog_error", "Catalog error message"],
  ["sign_in_history", "Sign-in message"], ["no_attempts", "Empty attempt history message"], ["report_prompt", "Question report prompt"],
  ["report_success", "Question report success"], ["report_error", "Question report error"], ["your_average", "Average time marker"],
  ["time_remaining", "Timer accessibility label"], ["saving_submission", "Submitting button label"],
  ["category_upsc", "UPSC category label"], ["category_state_pcs", "State PCS category label"], ["category_ssc", "SSC category label"],
  ["category_banking", "Banking category label"], ["category_defence", "Defence category label"], ["category_railways", "Railway category label"],
  ["type_full", "Full-length mock label"], ["type_sectional", "Subject-wise label"], ["type_pyq", "Official PYQ label"],
  ["type_current_affairs", "Current affairs test label"], ["difficulty_easy", "Easy label"], ["difficulty_medium", "Moderate label"], ["difficulty_hard", "Hard label"],
  ["subject_polity", "Polity subject label"], ["subject_history", "History subject label"], ["subject_geography", "Geography subject label"],
  ["subject_economy", "Economy subject label"], ["subject_science", "Science subject label"], ["subject_environment", "Environment subject label"],
  ["subject_quant", "Quantitative aptitude label"], ["subject_reasoning", "Reasoning label"], ["subject_english", "English label"],
  ["subject_current_affairs", "Current affairs subject label"], ["subject_mixed", "Mixed subject label"],
  ["score_label", "Score label"], ["table_test", "Attempt table test heading"], ["table_score", "Attempt table score heading"],
  ["table_accuracy", "Attempt table accuracy heading"], ["table_time", "Attempt table time heading"], ["table_correct", "Attempt table correct heading"],
  ["table_wrong", "Attempt table wrong heading"], ["table_date", "Attempt table date heading"], ["unlock_course", "Locked test action"],
  ["answered_count", "Answered count template"], ["chart_score", "Chart score label"], ["percent_accuracy", "Accuracy suffix"],
  ["questions_count", "Question count suffix"], ["minutes_unit", "Minutes suffix"], ["marks_per_question", "Marks-per-question suffix"],
  ["sign_in_submit", "Sign-in error"], ["submission_error", "Submission error"], ["loading_saved_analysis", "Saved analysis loading label"],
  ["setting_paper", "New test loading label"], ["saved_analysis_error", "Saved analysis error"], ["test_load_error", "Test loading error"],
  ["toggle_language", "Language toggle accessibility label"], ["english_label", "English label"], ["hindi_label", "Hindi label"],
  ["remove_bookmark", "Remove bookmark label"], ["bookmark_question", "Bookmark label"], ["report_question", "Report button label"],
  ["question_figure_alt", "Question image alternative text"], ["answered_and_marked", "Answered and marked label"],
  ["result_back", "Result back button"], ["retake_test", "Retake button"], ["rank_score", "Rank score label"],
] as const;

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(cell); cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += character;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function recordValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Each question must be an object");
  return value as Record<string, unknown>;
}

function normalizeBulkQuestions(rows: unknown[], defaultSubject = "General"): BulkQuestionDraft[] {
  return rows.map((raw) => {
    const item = recordValue(raw);
    let rawOptions = item.options;
    if (typeof rawOptions === "string" && rawOptions.trim()) rawOptions = JSON.parse(rawOptions);
    const options = Array.isArray(rawOptions)
      ? rawOptions.map((rawOption, index) => {
        const option = recordValue(rawOption);
        return { key: String(option.key ?? String.fromCharCode(65 + index)).toUpperCase(), text: String(option.text ?? "") };
      })
      : ["A", "B", "C", "D"].map((key) => ({ key, text: String(item[`option_${key.toLowerCase()}`] ?? item[key] ?? "") }));
    let normalizedStatements: string[] = [];
    if (Array.isArray(item.statements)) {
      normalizedStatements = item.statements.map(String).filter(Boolean);
    } else if (typeof item.statements === "string" && item.statements.trim()) {
      try {
        const parsed: unknown = JSON.parse(item.statements);
        normalizedStatements = Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : item.statements.split(/\r?\n/).filter(Boolean);
      } catch {
        normalizedStatements = item.statements.split(/\r?\n/).filter(Boolean);
      }
    }
    const explanation = String(item.explanation ?? item.heavy_explanation ?? "");
    const trap = String(item.trap_note ?? item.trap_analysis ?? item.examiner_trap ?? "");
    const topic = String(item.topic ?? item.topic_tag ?? "");
    const source = String(item.pyq_source ?? item.source ?? "");
    return {
      question_text: String(item.question_text ?? item.question ?? item.stem ?? ""),
      statements: normalizedStatements,
      options,
      answer_key: String(item.answer_key ?? item.correct_option ?? item.correct_answer ?? "").trim().toUpperCase(),
      explanation,
      heavy_explanation: explanation,
      trap_note: trap,
      trap_analysis: trap,
      subject: item.subject ? String(item.subject) : defaultSubject,
      topic,
      topic_tag: topic,
      difficulty: String(item.difficulty ?? "medium").toLowerCase(),
      year: item.year ? Number(item.year) : null,
      exam: item.exam ? String(item.exam) : null,
      source,
      pyq_source: source,
      source_url: item.source_url ? String(item.source_url) : null,
      kind: String(item.kind ?? "pyq"),
    };
  });
}

function ExamCatalogManager() {
  const qc = useQueryClient();
  const [kind, setKind] = useState("sliders");
  const [jsonText, setJsonText] = useState("{}");
  const [ingestTab, setIngestTab] = useState("ai");
  const [base, setBase] = useState({ category_id: "cat-ssc", exam_id: "exam-ssc-cgl", subfolder_id: "exam-ssc-cgl-sf-1", node_id: "", title: "SSC CGL AI Mock", duration_mins: 60, marks_per_q: 2, negative: 0.5, cutoffs: { UR: 0, OBC: 0, EWS: 0, SC: 0, ST: 0 }, source_url: "", pyq_source: "", content_provenance: "original_practice", sectional_timer_enabled: false, section_durations: { "PART-A": 20, "PART-B": 20, "PART-C": 20, "PART-D": 20 }, sectional_switching_allowed: true, shuffle_sections: false, shuffle_questions: false, shuffle_options: false, enable_onscreen_calculator: false, enforce_fullscreen: true });
  const [ai, setAi] = useState({ topic: "SSC CGL General Intelligence", subject: "Mixed", difficulty: "Moderate", count: 25 });
  const [bulk, setBulk] = useState({ format: "json", payload: '[{"question_en":"Sample?","question_hi":"उदाहरण?","options_en":[{"key":"A","text":"One"},{"key":"B","text":"Two"},{"key":"C","text":"Three"},{"key":"D","text":"Four"}],"options_hi":[{"key":"A","text":"एक"},{"key":"B","text":"दो"},{"key":"C","text":"तीन"},{"key":"D","text":"चार"}],"answer_key":"A","explanation":"Sample","chapter":"General"}]' });
  const [apiUrl, setApiUrl] = useState("");
  const [apiPushPayload, setApiPushPayload] = useState('{"questions":[]}');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [pyqSource, setPyqSource] = useState("");
  const [answerKeyText, setAnswerKeyText] = useState("");
  const list = useQuery({ queryKey: ["admin", "exam-catalog", kind], queryFn: () => apiGet<Record<string, unknown>[]>(`/admin/exams/${kind}`) });
  const save = useMutation({
    mutationFn: async () => {
      const body = JSON.parse(jsonText) as Record<string, unknown>;
      return body.id ? apiPut(`/admin/exams/${kind}/${String(body.id)}`, body) : apiPost(`/admin/exams/${kind}`, body);
    },
    onSuccess: () => { toast.success("Exam catalog item saved"); void qc.invalidateQueries({ queryKey: ["admin", "exam-catalog", kind] }); },
  });
  const remove = useMutation({ mutationFn: (id: string) => apiDelete(`/admin/exams/${kind}/${id}`), onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "exam-catalog", kind] }) });
  const aiIngest = useMutation({ mutationFn: () => apiPost("/admin/tests/ingest/ai", { ...base, ...ai }), onSuccess: () => toast.success("AI bilingual test generated") });
  const bulkIngest = useMutation({ mutationFn: () => apiPost("/admin/tests/ingest/bulk", { ...base, ...bulk }), onSuccess: () => toast.success("Bulk test imported") });
  const apiIngest = useMutation({ mutationFn: () => apiPost("/admin/tests/ingest/api-sync", { ...base, url: apiUrl }), onSuccess: () => toast.success("External feed synced") });
  const apiPush = useMutation({ mutationFn: () => apiPost("/admin/tests/ingest/api-sync/push", { ...base, url: apiUrl, payload: apiPushPayload }), onSuccess: () => toast.success("External feed pushed and imported") });
  const pdfIngest = useMutation({
    mutationFn: async () => {
      if (!pdfFile) throw new Error("Choose a PDF");
      const form = new FormData();
      form.append("file", pdfFile);
      form.append("category_id", base.category_id); form.append("exam_id", base.exam_id); form.append("subfolder_id", base.subfolder_id);
      form.append("node_id", base.node_id);
      form.append("title", base.title); form.append("duration_mins", String(base.duration_mins)); form.append("marks_per_q", String(base.marks_per_q)); form.append("negative", String(base.negative));
      form.append("source_url", sourceUrl); form.append("pyq_source", pyqSource); form.append("answer_key_text", answerKeyText);
      const response = await fetch(`${API_BASE}/admin/tests/ingest/pdf`, { method: "POST", headers: await getAuthHeaders(), body: form, credentials: "include" });
      if (!response.ok) throw new Error(`PDF ingest failed (${response.status})`);
      return response.json();
    },
    onSuccess: () => toast.success("PDF test extracted"),
  });
  const downloadTemplate = () => {
    const blob = new Blob([bulk.payload], { type: "application/json" });
    const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "kapaglobal-test-template.json"; anchor.click(); URL.revokeObjectURL(url);
  };
  return (
    <section className={card + " space-y-5"} data-testid="exam-catalog-manager">
      <h2 className="font-heading text-2xl">Exam Catalog, Sliders & 4-Way Test Engine</h2>
      <div className="flex flex-wrap gap-2">{["sliders","categories","folders","subfolders","nodes","settings"].map((item)=><button key={item} onClick={()=>setKind(item)} className={`rounded-full px-4 py-2 text-xs font-bold ${kind===item?"bg-sky-600 text-white":"bg-slate-100"}`}>{item}</button>)}</div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div><h3 className="font-heading text-lg">CRUD JSON Editor</h3><Textarea className="mt-2 min-h-48 font-mono text-xs" value={jsonText} onChange={(e)=>setJsonText(e.target.value)} /><div className="mt-2 flex gap-2"><Button onClick={()=>save.mutate()}>{save.isPending?"Saving":"Save Item"}</Button><Button variant="outline" onClick={()=>setJsonText("{\"id\":\"\",\"name\":\"\",\"order\":1,\"is_active\":true}")}>New Item</Button></div></div>
        <div><h3 className="font-heading text-lg">Existing Items</h3><div className="mt-2 max-h-64 space-y-2 overflow-y-auto">{(list.data ?? []).map((item)=><div key={String(item.id)} className="flex items-center gap-2 rounded-xl border p-3"><button className="flex-1 text-left text-sm" onClick={()=>setJsonText(JSON.stringify(item,null,2))}>{String(item.name || item.title || item.id)}</button><button onClick={()=>remove.mutate(String(item.id))} className="text-rose-600"><Trash2 className="size-4"/></button></div>)}</div></div>
      </div>
      <div className="border-t pt-5">
        <h3 className="font-heading text-xl">4-Way Test Importer</h3>
        <div className="mt-3 flex flex-wrap gap-2">{["ai","pdf","bulk","api"].map((tab)=><button key={tab} onClick={()=>setIngestTab(tab)} className={`rounded-full px-4 py-2 text-xs font-bold ${ingestTab===tab?"bg-violet-600 text-white":"bg-slate-100"}`}>{tab==="ai"?"AI":tab==="pdf"?"PDF":tab==="bulk"?"Bulk JSON/CSV":"API Sync"}</button>)}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Input placeholder="Category ID" value={base.category_id} onChange={(e)=>setBase({...base,category_id:e.target.value})}/>
          <Input placeholder="Exam ID" value={base.exam_id} onChange={(e)=>setBase({...base,exam_id:e.target.value})}/>
          <Input placeholder="Sub-folder ID" value={base.subfolder_id} onChange={(e)=>setBase({...base,subfolder_id:e.target.value})}/>
          <Input placeholder="Deep node ID (optional)" value={base.node_id} onChange={(e)=>setBase({...base,node_id:e.target.value})}/>
          <Input placeholder="Test title" value={base.title} onChange={(e)=>setBase({...base,title:e.target.value})}/>
        </div>
        {ingestTab==="ai" && <div className="mt-4 space-y-3"><Input placeholder="Topic" value={ai.topic} onChange={(e)=>setAi({...ai,topic:e.target.value})}/><div className="grid gap-3 sm:grid-cols-3"><Input placeholder="Subject" value={ai.subject} onChange={(e)=>setAi({...ai,subject:e.target.value})}/><Input placeholder="Difficulty" value={ai.difficulty} onChange={(e)=>setAi({...ai,difficulty:e.target.value})}/><Input type="number" min={25} max={100} placeholder="Count (25–100)" value={ai.count} onChange={(e)=>setAi({...ai,count:Number(e.target.value)})}/></div><Input placeholder="Official source URL (optional)" value={base.source_url} onChange={(e)=>setBase({...base,source_url:e.target.value})}/><Input placeholder="PYQ source tag (optional)" value={base.pyq_source} onChange={(e)=>setBase({...base,pyq_source:e.target.value})}/><Button onClick={()=>aiIngest.mutate()}>{aiIngest.isPending?"Generating":"Generate 25–100 Bilingual PYQ-Pattern Test"}</Button></div>}
        {ingestTab==="pdf" && <div className="mt-4 space-y-3"><input type="file" accept=".pdf,application/pdf" onChange={(e)=>setPdfFile(e.target.files?.[0] || null)}/><Input placeholder="Official source URL (ssc.gov.in / upsc.gov.in / rrbcdg.gov.in)" value={sourceUrl} onChange={(e)=>setSourceUrl(e.target.value)}/><Input placeholder="PYQ source tag (exam / year / shift)" value={pyqSource} onChange={(e)=>setPyqSource(e.target.value)}/><Textarea placeholder="Optional answer key text (e.g. 1:A 2:B 3:C)" value={answerKeyText} onChange={(e)=>setAnswerKeyText(e.target.value)}/><Button onClick={()=>pdfIngest.mutate()}>{pdfIngest.isPending?"Extracting":"Extract Official PDF to Bilingual Test"}</Button></div>}
        {ingestTab==="bulk" && <div className="mt-4 space-y-3"><select value={bulk.format} onChange={(e)=>setBulk({...bulk,format:e.target.value})} className="h-10 rounded-lg border px-3"><option>json</option><option>csv</option></select><Textarea className="min-h-44 font-mono text-xs" value={bulk.payload} onChange={(e)=>setBulk({...bulk,payload:e.target.value})}/><div className="flex gap-2"><Button onClick={()=>bulkIngest.mutate()}>Import Bulk Test</Button><Button variant="outline" onClick={downloadTemplate}>Download Sample JSON</Button></div></div>}
        {ingestTab==="api" && <div className="mt-4 space-y-3"><Input placeholder="External JSON feed URL" value={apiUrl} onChange={(e)=>setApiUrl(e.target.value)}/><Textarea className="min-h-32 font-mono text-xs" value={apiPushPayload} onChange={(e)=>setApiPushPayload(e.target.value)} placeholder="Push JSON payload"/><div className="flex gap-2"><Button onClick={()=>apiIngest.mutate()}>{apiIngest.isPending?"Syncing":"Pull External API"}</Button><Button variant="outline" onClick={()=>apiPush.mutate()}>{apiPush.isPending?"Pushing":"Push JSON Feed"}</Button></div></div>}
      </div>
    </section>
  );
}

function TestCutoffEditor() {
  const qc = useQueryClient();
  const tests = useQuery({ queryKey: ["admin", "cutoff-tests"], queryFn: () => apiGet<Record<string, unknown>[]>("/admin/content/tests") });
  const [testId, setTestId] = useState("");
  const [cutoffs, setCutoffs] = useState({ UR: 0, OBC: 0, EWS: 0, SC: 0, ST: 0 });
  const selected = (tests.data ?? []).find((test) => test.id === testId);
  useEffect(() => {
    if (!selected) return;
    const saved = selected.cutoffs && typeof selected.cutoffs === "object" ? selected.cutoffs as Record<string, number> : {};
    setCutoffs({ UR: Number(saved.UR || 0), OBC: Number(saved.OBC || 0), EWS: Number(saved.EWS || 0), SC: Number(saved.SC || 0), ST: Number(saved.ST || 0) });
  }, [selected]);
  const save = useMutation({
    mutationFn: () => apiPut(`/admin/content/tests/${testId}`, { ...selected, cutoffs }),
    onSuccess: () => { toast.success("Category cutoffs saved"); void qc.invalidateQueries({ queryKey: ["admin", "cutoff-tests"] }); },
  });
  return (
    <section className={card + " space-y-4"} data-testid="test-cutoff-editor">
      <h2 className="font-heading text-xl">Category-Wise Test Cutoffs</h2>
      <select value={testId} onChange={(e) => setTestId(e.target.value)} className="h-10 w-full rounded-lg border px-3 text-sm">
        <option value="">Select test</option>
        {(tests.data ?? []).map((test) => <option key={String(test.id)} value={String(test.id)}>{String(test.title)}</option>)}
      </select>
      {testId && <div className="grid gap-3 sm:grid-cols-5">{(["UR","OBC","EWS","SC","ST"] as const).map((category) => <label key={category} className="text-xs font-semibold">{category}<Input type="number" value={cutoffs[category]} onChange={(e) => setCutoffs({ ...cutoffs, [category]: Number(e.target.value) })}/></label>)}</div>}
      {testId && <Button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save Cutoffs"}</Button>}
      <p className="text-xs text-slate-500">Leave a category at 0 to use the smart percentage default.</p>
    </section>
  );
}

function ExamEngineRulesEditor() {
  const qc = useQueryClient();
  const tests = useQuery({ queryKey: ["admin", "engine-tests"], queryFn: () => apiGet<Record<string, unknown>[]>("/admin/content/tests") });
  const site = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site") });
  const publicSettings = useQuery({ queryKey: ["site-settings-public"], queryFn: () => apiGet<Record<string, unknown>>("/site-settings") });
  const [testId, setTestId] = useState("");
  const [presetRules, setPresetRules] = useState<ExamRules>(EXAM_PRESETS.upsc_state_custom.rules);
  const [rules, setRules] = useState({ exam_template: "NTA_JEE_NEET", marks_correct: 2, marks_wrong: 0.5, sectional_timer_enabled: false, section_durations: '{"PART-A":20,"PART-B":20,"PART-C":20,"PART-D":20}', sectional_switching_allowed: true, shuffle_sections: false, shuffle_questions: false, shuffle_options: false, enable_onscreen_calculator: false, enforce_fullscreen: true, allow_pause_test: true, allow_early_submit: true, cbt_enabled: true });
  const [theme, setTheme] = useState({ header_bg:"#0c4a6e",header_text:"#ffffff",answered_color:"#16a34a",not_answered_color:"#dc2626",marked_color:"#7c3aed",save_btn_color:"#15803d",submit_btn_color:"#0284c7",cbt_font_family:"Inter" });
  const [defaultPause,setDefaultPause]=useState(true);
  const [defaultEarly,setDefaultEarly]=useState(true);
  const selected = (tests.data ?? []).find((test) => test.id === testId);
  useEffect(() => {
    if (!selected) return;
    setRules({
      exam_template: String(selected.exam_template || "NTA_JEE_NEET"),
      marks_correct: Number(selected.marks_correct ?? selected.marks_per_q ?? 2),
      marks_wrong: Number(selected.marks_wrong ?? selected.negative ?? 0.5),
      sectional_timer_enabled: Boolean(selected.sectional_timer_enabled),
      section_durations: JSON.stringify(selected.section_durations || { "PART-A":20,"PART-B":20,"PART-C":20,"PART-D":20 }),
      sectional_switching_allowed: selected.sectional_switching_allowed !== false,
      shuffle_sections: Boolean(selected.shuffle_sections),
      shuffle_questions: Boolean(selected.shuffle_questions),
      shuffle_options: Boolean(selected.shuffle_options),
      enable_onscreen_calculator: Boolean(selected.enable_onscreen_calculator),
      enforce_fullscreen: selected.enforce_fullscreen !== false,
      cbt_enabled: selected.cbt_enabled !== false,
      allow_pause_test: selected.allow_pause_test !== false,
      allow_early_submit: selected.allow_early_submit !== false,
    });
    setPresetRules({
      exam_preset: (String(selected.exam_preset || "upsc_state_custom") in EXAM_PRESETS ? String(selected.exam_preset || "upsc_state_custom") : "upsc_state_custom") as ExamRules["exam_preset"],
      exam_template: (selected.exam_template as ExamRules["exam_template"]) || "NTA_JEE_NEET",
      duration_mins: Number(selected.duration_mins ?? 30),
      timer_mode: (selected.timer_mode as ExamRules["timer_mode"]) || (selected.sectional_timer_enabled ? "sectional" : "overall"),
      sectional_timer_enabled: Boolean(selected.sectional_timer_enabled), sectional_lock: Boolean(selected.sectional_lock),
      sectional_switching_allowed: selected.sectional_switching_allowed !== false,
      sections: Array.isArray(selected.sections) && selected.sections.length ? selected.sections as string[] : EXAM_PRESETS.upsc_state_custom.rules.sections,
      section_durations: (selected.section_durations as Record<string, number>) || {},
      marks_correct: Number(selected.marks_correct ?? selected.marks_per_q ?? 2),
      marks_wrong: Number(selected.marks_wrong ?? selected.negative ?? 0.5),
      allow_pause_test: selected.allow_pause_test !== false,
    });
  }, [selected]);
  useEffect(() => {
    if (site.data?.cbt_theme) setTheme({ ...theme, ...site.data.cbt_theme });
  }, [site.data?.cbt_theme]);
  useEffect(()=>{if(publicSettings.data){setDefaultPause(publicSettings.data.allow_pause_test_default!==false);setDefaultEarly(publicSettings.data.allow_early_submit_default!==false);}},[publicSettings.data]);
  const save = useMutation({
    mutationFn: () => apiPut(`/admin/tests/${testId}`, {
      ...presetRules,
      marks_per_q: presetRules.marks_correct,
      negative: presetRules.marks_wrong,
      shuffle_sections: rules.shuffle_sections,
      shuffle_questions: rules.shuffle_questions,
      shuffle_options: rules.shuffle_options,
      enable_onscreen_calculator: rules.enable_onscreen_calculator,
      enforce_fullscreen: rules.enforce_fullscreen,
      cbt_enabled: rules.cbt_enabled,
      allow_pause_test: presetRules.allow_pause_test,
      allow_early_submit: rules.allow_early_submit,
    }),
    onSuccess: () => { toast.success("Exam engine rules saved"); void qc.invalidateQueries({ queryKey: ["admin", "engine-tests"] }); },
  });
  const saveTheme = useMutation({
    mutationFn: () => apiPut<SiteSettings>("/admin/site-config", { ...site.data!, cbt_theme: theme }),
    onSuccess: () => { toast.success("CBT visual theme saved"); void qc.invalidateQueries({ queryKey: ["site"] }); },
  });
  const saveDefaults=useMutation({
    mutationFn:()=>apiPut("/admin/site-settings",{allow_pause_test_default:defaultPause,allow_early_submit_default:defaultEarly}),
    onSuccess:()=>{toast.success("Global CBT defaults saved");void qc.invalidateQueries({queryKey:["site-settings-public"]});},
  });
  const toggle = (key: keyof typeof rules) => setRules({ ...rules, [key]: !rules[key] });
  return (
    <section className={card + " space-y-4"} data-testid="exam-engine-rules">
      <h2 className="font-heading text-xl">Exam Engine & Timer Rules</h2>
      <select value={testId} onChange={(e) => setTestId(e.target.value)} className="h-10 w-full rounded-lg border px-3 text-sm"><option value="">Select test</option>{(tests.data ?? []).map((test) => <option key={String(test.id)} value={String(test.id)}>{String(test.title)}</option>)}</select>
      {testId && <>
        <ExamRulePresetEditor value={presetRules} onChange={(next) => { setPresetRules(next); setRules((current) => ({ ...current, exam_template: next.exam_template, marks_correct: next.marks_correct, marks_wrong: next.marks_wrong, sectional_timer_enabled: next.sectional_timer_enabled, sectional_switching_allowed: next.sectional_switching_allowed, section_durations: JSON.stringify(next.section_durations), allow_pause_test: next.allow_pause_test })); }} />
        <div className="grid gap-3 sm:grid-cols-2">{(["shuffle_sections","shuffle_questions","shuffle_options","enable_onscreen_calculator","enforce_fullscreen","allow_early_submit","cbt_enabled"] as const).map((key) => <label key={key} className="flex items-center gap-2 rounded-xl border p-3 text-sm font-semibold"><input type="checkbox" checked={Boolean(rules[key])} onChange={() => toggle(key)}/>{key.replace(/_/g," ")}</label>)}</div>
        <Button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save Engine Rules"}</Button>
      </>}
      <div className="border-t pt-4">
        <h3 className="font-semibold">Global CBT Defaults</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="flex items-center gap-2 rounded-xl border p-3 text-sm font-semibold"><input type="checkbox" checked={defaultPause} onChange={(e)=>setDefaultPause(e.target.checked)} />Allow Pause Test — default ON</label><label className="flex items-center gap-2 rounded-xl border p-3 text-sm font-semibold"><input type="checkbox" checked={defaultEarly} onChange={(e)=>setDefaultEarly(e.target.checked)} />Allow Early Submit — default ON</label></div>
        <Button disabled={saveDefaults.isPending} onClick={()=>saveDefaults.mutate()} className="mt-3">{saveDefaults.isPending?"Saving…":"Save Global CBT Defaults"}</Button>
      </div>
      <div className="border-t pt-4">
        <h3 className="font-semibold">Global CBT Visual Theme</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(["header_bg","header_text","answered_color","not_answered_color","marked_color","save_btn_color","submit_btn_color"] as const).map((key)=><label key={key} className="text-xs font-semibold">{key.replace(/_/g," ")}<input type="color" value={theme[key]} onChange={(e)=>setTheme({...theme,[key]:e.target.value})} className="mt-1 h-10 w-full border"/></label>)}
          <label className="text-xs font-semibold">Font<select value={theme.cbt_font_family} onChange={(e)=>setTheme({...theme,cbt_font_family:e.target.value})} className="mt-1 h-10 w-full rounded-lg border px-2"><option>Inter</option><option>Arial / Institutional</option><option>Noto Sans Devanagari</option><option>Georgia Serif</option></select></label>
        </div>
        <Button disabled={!site.data || saveTheme.isPending} onClick={()=>saveTheme.mutate()} className="mt-3">{saveTheme.isPending?"Saving…":"Save CBT Theme"}</Button>
      </div>
    </section>
  );
}

function ReelsPartnerAdmin(){
  const [email,setEmail]=useState(""); const [password,setPassword]=useState(""); const [name,setName]=useState(""); const [brand,setBrand]=useState(""); const [channel,setChannel]=useState(""); const [trusted,setTrusted]=useState(false);
  const [editingReel,setEditingReel]=useState<Record<string,unknown>|null>(null);
  const partners=useQuery({queryKey:["admin","partners"],queryFn:()=>apiGet<{id:string,email:string,teacher_name:string,brand_name:string,trusted_partner:boolean}[]>("/admin/partners")});
  const reels=useQuery({queryKey:["admin","reels"],queryFn:()=>apiGet<Record<string,unknown>[]>("/admin/reels"),refetchInterval:10_000});
  const publicSettings=useQuery({queryKey:["site-settings"],queryFn:()=>apiGet<Record<string,unknown>>("/site-settings")});
  const [studio,setStudio]=useState({preset:"Apple Alabaster",primary_accent:"#4F46E5",secondary_accent:"#059669",reels_stage_bg:"#020617",reels_pill_bg:"#020617",reels_pill_text:"#FFFFFF",card_border:"#E2E8F0",layout:"Instagram 9:16 Full-Bleed",animation_intensity:"Dynamic Glow",default_ambient_music_url:"",lighting_default:"Day"});
  useEffect(()=>{const raw=publicSettings.data?.ui_studio;if(raw&&typeof raw==="object")setStudio({...studio,...raw as Record<string,string>});},[publicSettings.data?.ui_studio]);
  const create=useMutation({mutationFn:()=>apiPost("/admin/partners",{email,password,teacher_name:name,brand_name:brand,channel_url:channel,trusted_partner:trusted}),onSuccess:()=>void partners.refetch()});
  const approve=useMutation({mutationFn:(id:string)=>apiPut(`/admin/reels/${id}/approve`,{}),onSuccess:(_,id)=>{toast.success("Reel Approved & Published Live!");void reels.refetch();},onError:(error)=>toast.error(`Error: ${error instanceof Error?error.message:"Could not approve reel"}`)});
  const reject=useMutation({mutationFn:(id:string)=>apiPut(`/admin/reels/${id}`,{status:"rejected",is_active:false}),onSuccess:()=>{toast.success("Reel rejected and hidden from users");void reels.refetch();},onError:(error)=>toast.error(`Error: ${error instanceof Error?error.message:"Could not reject reel"}`)});
  const remove=useMutation({mutationFn:(id:string)=>apiDelete(`/admin/reels/${id}`),onSuccess:()=>{toast.success("Reel deleted");void reels.refetch();},onError:(error)=>toast.error(`Error: ${error instanceof Error?error.message:"Could not delete reel"}`)});
  const feature=useMutation({mutationFn:({id,featured}:{id:string;featured:boolean})=>apiPut(`/admin/reels/${id}/feature`,{featured}),onSuccess:(_,variables)=>{toast.success(variables.featured?"Reel featured":"Reel removed from featured");void reels.refetch();},onError:(error)=>toast.error(`Error: ${error instanceof Error?error.message:"Could not update feature"}`)});
  const editReel=useMutation({mutationFn:({id,body}:{id:string;body:Record<string,unknown>})=>apiPut(`/admin/reels/${id}`,body),onSuccess:()=>{toast.success("Reel details updated");setEditingReel(null);void reels.refetch();},onError:(error)=>toast.error(`Error: ${error instanceof Error?error.message:"Could not edit reel"}`)});
  const editPartner=useMutation({mutationFn:async(id:string)=>{const raw=window.prompt("Paste partner JSON to edit");if(!raw)throw new Error("cancelled");return apiPut(`/admin/partners/${id}`,JSON.parse(raw));},onSuccess:()=>void partners.refetch()});
  const createOfficial=useMutation({mutationFn:async()=>{const raw=window.prompt("Paste official reel JSON");if(!raw)throw new Error("cancelled");return apiPost("/admin/reels",JSON.parse(raw));},onSuccess:()=>void reels.refetch()});
  const saveStudio=useMutation({mutationFn:()=>apiPut("/admin/site-settings",{ui_studio:studio}),onSuccess:()=>{toast.success("Reels visual studio saved");void publicSettings.refetch();}});
  return <section className={card+" space-y-4"}><h2 className="font-heading text-xl">Reels & Partner Teachers</h2><CreatorChannelEditor mode="admin"/><CreatorFolderManager mode="admin"/><div className="rounded-2xl border p-4"><h3 className="font-heading text-lg">Reels Visual & Audio Studio</h3><div className="mt-3 flex flex-wrap gap-2">{["Apple Alabaster","Midnight AMOLED","Royal Indigo","Sunset Cinema"].map((preset)=><Button key={preset} size="sm" variant={studio.preset===preset?"default":"outline"} onClick={()=>setStudio({...studio,preset})}>{preset}</Button>)}</div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{(["primary_accent","secondary_accent","reels_stage_bg","reels_pill_bg","reels_pill_text","card_border"] as const).map((key)=><label key={key} className="text-xs font-semibold">{key.replace(/_/g," ")}<input type="color" value={studio[key]} onChange={(e)=>setStudio({...studio,[key]:e.target.value})} className="mt-1 h-10 w-full border"/></label>)}</div><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Layout<select value={studio.layout} onChange={(e)=>setStudio({...studio,layout:e.target.value})} className="mt-1 h-10 w-full border px-2"><option>Instagram 9:16 Full-Bleed</option><option>Cinema Split (Video + Notes)</option><option>Floating Glass Card</option></select></label><label className="text-sm font-semibold">Animation<select value={studio.animation_intensity} onChange={(e)=>setStudio({...studio,animation_intensity:e.target.value})} className="mt-1 h-10 w-full border px-2"><option>Subtle</option><option>Dynamic Glow</option><option>Off</option></select></label><label className="text-sm font-semibold">Lighting default<select value={studio.lighting_default} onChange={(e)=>setStudio({...studio,lighting_default:e.target.value})} className="mt-1 h-10 w-full border px-2"><option>Day</option><option>Warm Eye-Dim</option><option>Dark Slate</option><option>Pitch Black</option></select></label><Input placeholder="Default ambient music MP3 URL" value={studio.default_ambient_music_url} onChange={(e)=>setStudio({...studio,default_ambient_music_url:e.target.value})}/></div><Button disabled={saveStudio.isPending} onClick={()=>saveStudio.mutate()} className="mt-3">{saveStudio.isPending?"Saving…":"Save Reels Visual Studio"}</Button></div><div className="grid gap-2 md:grid-cols-2"><Input placeholder="Partner email" value={email} onChange={(e)=>setEmail(e.target.value)}/><Input placeholder="Temporary password" type="password" value={password} onChange={(e)=>setPassword(e.target.value)}/><Input placeholder="Teacher name" value={name} onChange={(e)=>setName(e.target.value)}/><Input placeholder="Brand name" value={brand} onChange={(e)=>setBrand(e.target.value)}/><Input placeholder="Channel URL" value={channel} onChange={(e)=>setChannel(e.target.value)}/><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={trusted} onChange={(e)=>setTrusted(e.target.checked)}/>Trusted partner auto-approve</label></div><Button onClick={()=>create.mutate()}>Create Partner Account</Button><Button variant="outline" onClick={()=>createOfficial.mutate()}>Post Official Reel JSON</Button><div className="grid gap-2 md:grid-cols-2">{(partners.data??[]).map((p)=><div key={p.id} className="rounded-xl border p-3 text-sm"><b>{p.teacher_name}</b> · {p.brand_name}<p className="text-xs text-slate-500">{p.email} · {p.trusted_partner?"Trusted":"Review"}</p><Button size="sm" variant="outline" onClick={()=>editPartner.mutate(p.id)}>Edit Partner</Button></div>)}</div><h3 className="font-heading text-lg">Reels Approval</h3>{(reels.data??[]).map((r)=><div key={String(r.id)} className="flex items-center gap-2 rounded-xl border p-3 text-sm"><span className="flex-1">{String(r.title)} · {String(r.status)}</span><Button type="button" size="sm" disabled={approve.isPending} className="cursor-pointer" onClick={()=>approve.mutate(String(r.id))}>{approve.isPending&&approve.variables===String(r.id)?<Loader2 className="mr-1 size-3 animate-spin"/>:null}Approve</Button><Button type="button" size="sm" variant="outline" disabled={feature.isPending} className="cursor-pointer" onClick={()=>feature.mutate({id:String(r.id),featured:!(Boolean(r.is_featured)||Boolean(r.featured))})}>{feature.isPending&&feature.variables?.id===String(r.id)?<Loader2 className="mr-1 size-3 animate-spin"/>:null}{Boolean(r.is_featured)||Boolean(r.featured)?"Unfeature":"Feature"}</Button><Button type="button" size="sm" variant="outline" disabled={editReel.isPending} className="cursor-pointer" onClick={()=>setEditingReel({...r})}>{editReel.isPending&&editReel.variables?.id===String(r.id)?<Loader2 className="mr-1 size-3 animate-spin"/>:null}Edit</Button><Button type="button" size="sm" variant="outline" disabled={remove.isPending} className="cursor-pointer" onClick={()=>{if(window.confirm("Delete this reel permanently?"))remove.mutate(String(r.id))}}>{remove.isPending&&remove.variables===String(r.id)?<Loader2 className="mr-1 size-3 animate-spin"/>:null}Delete</Button>{String(r.status)!=="rejected"&&<Button type="button" size="sm" variant="outline" disabled={reject.isPending} className="cursor-pointer text-rose-700" onClick={()=>reject.mutate(String(r.id))}>Reject</Button>}</div>)}
    {editingReel&&<div className="fixed inset-0 z-[90] flex justify-end bg-slate-950/50" onClick={()=>{if(!editReel.isPending)setEditingReel(null)}}><form className="h-full w-full max-w-xl space-y-4 overflow-y-auto bg-white p-5 shadow-2xl" onClick={(event)=>event.stopPropagation()} onSubmit={(event)=>{event.preventDefault();try{const body={...editingReel};if(typeof body.quiz_questions==="string")body.quiz_questions=JSON.parse(body.quiz_questions);editReel.mutate({id:String(editingReel.id),body});}catch{toast.error("Error: quiz_questions must be valid JSON");}}}><div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-widest text-sky-700">Reel editor</p><h3 className="font-heading text-2xl">Edit & Publish Reel</h3></div><Button type="button" variant="outline" disabled={editReel.isPending} onClick={()=>setEditingReel(null)} aria-label="Close reel editor"><X className="size-4"/></Button></div>{(["title","video_url","category","teacher_name","teacher_channel_url","source_name","source_url"] as const).map((key)=><label key={key} className="block text-xs font-bold text-slate-600">{key.replace(/_/g," ")}<Input required={key==="title"||key==="video_url"} value={String(editingReel[key]??"")} onChange={(event)=>setEditingReel({...editingReel,[key]:event.target.value})} className="mt-1"/></label>)}<label className="block text-xs font-bold text-slate-600">Quiz questions (JSON)<Textarea rows={9} value={typeof editingReel.quiz_questions==="string"?editingReel.quiz_questions:JSON.stringify(editingReel.quiz_questions??[],null,2)} onChange={(event)=>setEditingReel({...editingReel,quiz_questions:event.target.value})} className="mt-1 font-mono text-xs"/></label><div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={editReel.isPending} onClick={()=>setEditingReel(null)}>Cancel</Button><Button type="submit" disabled={editReel.isPending} className="cursor-pointer">{editReel.isPending?<Loader2 className="mr-2 size-4 animate-spin"/>:null}{editReel.isPending?"Saving…":"Save Reel"}</Button></div></form></div>}
  </section>
}

function OfficialAlertsAdmin(){
  const qc=useQueryClient();
  const sources=useQuery({queryKey:["admin","official-sources"],queryFn:()=>apiGet<Record<string,unknown>[]>("/admin/official-sources")});
  const alerts=useQuery({queryKey:["official-alerts","admin"],queryFn:()=>apiGet<Record<string,unknown>[]>("/official-alerts")});
  const sync=useMutation({mutationFn:()=>apiPost<{created:number;checked_sources:number}>("/admin/alerts/sync-now"),onSuccess:(r)=>{toast.success(`Synced ${r.checked_sources} sources · ${r.created} new alerts`);void qc.invalidateQueries({queryKey:["official-alerts"]});}});
  const createSource=useMutation({mutationFn:async()=>{const raw=window.prompt("Paste official source JSON");if(!raw)throw new Error("cancelled");return apiPost("/admin/official-sources",JSON.parse(raw));},onSuccess:()=>void sources.refetch()});
  const editSource=useMutation({mutationFn:async(id:string)=>{const raw=window.prompt("Paste source JSON");if(!raw)throw new Error("cancelled");return apiPut(`/admin/official-sources/${id}`,JSON.parse(raw));},onSuccess:()=>void sources.refetch()});
  const deleteSource=useMutation({mutationFn:(id:string)=>apiDelete(`/admin/official-sources/${id}`),onSuccess:()=>void sources.refetch()});
  const manualAlert=useMutation({mutationFn:async()=>{const raw=window.prompt("Paste urgent official alert JSON");if(!raw)throw new Error("cancelled");return apiPost("/admin/official-alerts",JSON.parse(raw));},onSuccess:()=>void alerts.refetch()});
  const lastSync=(alerts.data??[]).map((a)=>String(a.synced_at||"")).filter(Boolean).sort().at(-1);
  return <section className={card+" space-y-4"} data-testid="official-alerts-admin"><h2 className="font-heading text-xl">Official Portals & Auto-Sync Alerts</h2><p className="text-sm text-slate-500">Strict whitelist: .gov.in, .nic.in, .ac.in, ibps.in, or explicit admin-whitelisted official domains.</p><div className="flex flex-wrap gap-2"><Button onClick={()=>sync.mutate()}>{sync.isPending?"Syncing…":"Sync Now (5-Min Engine)"}</Button><Button variant="outline" onClick={()=>createSource.mutate()}>Add Official Source</Button><Button variant="outline" onClick={()=>manualAlert.mutate()}>Publish Urgent Official Alert</Button></div><p className="text-xs text-slate-500">Last synced: {lastSync?new Date(lastSync).toLocaleString("en-IN"):"No verified alerts yet"}</p><div className="grid gap-2 md:grid-cols-2">{(sources.data??[]).map((source)=><div key={String(source.id)} className="rounded-xl border p-3 text-sm"><b>{String(source.conducting_body)}</b> · {String(source.portal_url)}<p className="text-xs text-slate-500">{String(source.official_domain)} · {source.is_active?"Active":"Inactive"}</p><div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={()=>editSource.mutate(String(source.id))}>Edit</Button><Button size="sm" variant="outline" onClick={()=>deleteSource.mutate(String(source.id))}>Delete</Button></div></div>)}</div><h3 className="font-heading text-lg">Verified Alerts</h3>{(alerts.data??[]).slice(0,30).map((alert)=><div key={String(alert.id)} className="rounded-xl border p-3 text-sm"><b>{String(alert.title)}</b><p className="text-xs text-slate-500">{String(alert.conducting_body)} · {String(alert.alert_type)} · {String(alert.synced_at)}</p><a href={String(alert.official_notice_url)} target="_blank" rel="noreferrer" className="text-xs font-bold text-sky-700 underline">Original official notice ↗</a></div>)}</section>
}

function TestEngineStudio() {
  const qc = useQueryClient();
  const { data: site } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site") });
  const [uiConfig, setUiConfig] = useState<TestUiConfig | null>(null);
  const [meta, setMeta] = useState({
    title: "", description: "", subject: "Mixed", exam_category: TEST_CATEGORIES[0],
    kind: "sectional", difficulty: "medium", duration_mins: 30, marks_per_q: 2, negative: 0.66,
  });
  const [examRules, setExamRules] = useState<ExamRules>(EXAM_PRESETS.upsc_state_custom.rules);
  const [questions, setQuestions] = useState<BulkQuestionDraft[]>([]);
  const [fileName, setFileName] = useState("");
  const [topic, setTopic] = useState("");
  const [aiTitle, setAiTitle] = useState("");
  const [aiCategory, setAiCategory] = useState(TEST_CATEGORIES[0]);
  const [aiSubject, setAiSubject] = useState("Polity");
  const [aiDifficulty, setAiDifficulty] = useState("medium");
  const [aiCount, setAiCount] = useState(25);
  const [aiDuration, setAiDuration] = useState(30);
  const [yearFrom, setYearFrom] = useState(2011);
  const [yearTo, setYearTo] = useState(2025);
  const applyExamRules = (next: ExamRules) => {
    setExamRules(next);
    setMeta((current) => ({ ...current, duration_mins: next.duration_mins, marks_per_q: next.marks_correct, negative: next.marks_wrong }));
    setAiDuration(next.duration_mins);
  };
  useEffect(() => {
    if (site && !uiConfig) {
      setUiConfig({
        ...DEFAULT_TEST_UI_CONFIG,
        ...site.test_ui_config,
        texts: { ...DEFAULT_TEST_UI_CONFIG.texts, ...site.test_ui_config?.texts },
      });
    }
  }, [site, uiConfig]);

  const saveUi = useMutation({
    mutationFn: (config: TestUiConfig) => apiPut<SiteSettings>("/admin/site-config", { ...site, test_ui_config: config }),
    onSuccess: () => { toast.success("Test copy and question plate design saved"); void qc.invalidateQueries({ queryKey: ["site"] }); },
    onError: () => toast.error("Could not save test experience settings"),
  });
  const publishBulk = useMutation({
    mutationFn: () => apiPost<TestSeriesOut>("/admin/tests/bulk-import", { ...meta, ...examRules, duration_mins: examRules.timer_mode === "untimed" ? 0 : examRules.duration_mins, marks_per_q: examRules.marks_correct, negative: examRules.marks_wrong, questions }),
    onSuccess: (test) => { toast.success(`Published ${test.title}`); setQuestions([]); setFileName(""); void qc.invalidateQueries(); },
    onError: (error) => toast.error((error instanceof ApiError && (error.body as { detail?: string } | null)?.detail) || "Bulk import failed validation"),
  });
  const generationRequest = () => ({
    topic, title: aiTitle, exam_category: aiCategory, subject: aiSubject, difficulty: aiDifficulty,
    question_count: aiCount, ...examRules, duration_mins: examRules.timer_mode === "untimed" ? 0 : examRules.duration_mins, marks_per_q: examRules.marks_correct, negative: examRules.marks_wrong,
    year_from: yearFrom, year_to: yearTo,
  });
  const generate = useMutation({
    mutationFn: () => apiPost<BulkTestDraft>("/admin/tests/generate", generationRequest()),
    onSuccess: (draft) => {
      setMeta({
        title: draft.title, description: draft.description, subject: draft.subject, exam_category: draft.exam_category,
        kind: draft.kind, difficulty: draft.difficulty, duration_mins: draft.duration_mins,
        marks_per_q: draft.marks_per_q, negative: draft.negative,
      });
      setExamRules({ ...examRules, exam_preset: (draft.exam_preset as ExamRules["exam_preset"]) || examRules.exam_preset, exam_template: (draft.exam_template as ExamRules["exam_template"]) || examRules.exam_template, timer_mode: draft.timer_mode || examRules.timer_mode, duration_mins: draft.duration_mins, sectional_timer_enabled: draft.sectional_timer_enabled ?? examRules.sectional_timer_enabled, sectional_lock: draft.sectional_lock ?? examRules.sectional_lock, sectional_switching_allowed: draft.sectional_switching_allowed ?? examRules.sectional_switching_allowed, sections: draft.sections ?? examRules.sections, section_durations: draft.section_durations ?? examRules.section_durations, marks_correct: draft.marks_per_q, marks_wrong: draft.negative, allow_pause_test: draft.allow_pause_test ?? examRules.allow_pause_test });
      setQuestions(draft.questions);
      setFileName("AI-generated draft");
      toast.success(`${draft.questions.length} questions generated; review them before publishing`);
    },
    onError: (error) => toast.error((error instanceof ApiError && (error.body as { detail?: string } | null)?.detail) || "AI generation failed"),
  });
  const generateAndPublish = useMutation({
    mutationFn: () => apiPost<TestSeriesOut>("/admin/tests/generate-and-publish", generationRequest()),
    onSuccess: (test) => {
      toast.success(`Generated and published ${test.title}`);
      void qc.invalidateQueries();
    },
    onError: (error) => toast.error((error instanceof ApiError && (error.body as { detail?: string } | null)?.detail) || "AI pack generation failed"),
  });

  const readFile = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      let rawQuestions: unknown[];
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed: unknown = JSON.parse(text);
        if (Array.isArray(parsed)) rawQuestions = parsed;
        else {
          const record = recordValue(parsed);
          if (!Array.isArray(record.questions)) throw new Error("JSON must contain a questions array");
          rawQuestions = record.questions;
          setMeta((current) => ({
            ...current,
            title: String(record.title ?? current.title),
            description: String(record.description ?? current.description),
            subject: String(record.subject ?? current.subject),
            exam_category: String(record.exam_category ?? current.exam_category),
            kind: String(record.kind ?? current.kind),
          }));
        }
      } else {
        const [header, ...rows] = parseCsvRows(text);
        if (!header?.length) throw new Error("CSV needs a header row");
        rawQuestions = rows.filter((row) => row.some((cell) => cell.trim())).map((row) =>
          Object.fromEntries(header.map((name, index) => [name.trim().toLowerCase(), row[index] ?? ""])),
        );
      }
      setQuestions(normalizeBulkQuestions(rawQuestions, meta.subject));
      setFileName(file.name);
      toast.success(`${rawQuestions.length} questions loaded; review the test settings before publishing`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read the selected file");
    }
  };
  const updateCopy = (key: string, value: string) => {
    if (!uiConfig) return;
    setUiConfig({ ...uiConfig, texts: { ...uiConfig.texts, [key]: value } });
  };
  const updateFilterOptions = (key: TestOptionListKey, options: TestUiConfig[TestOptionListKey]) => {
    if (!uiConfig) return;
    setUiConfig({ ...uiConfig, [key]: options });
  };
  const categoryOptions = uiConfig?.category_options ?? DEFAULT_TEST_UI_CONFIG.category_options;
  const subjectOptions = uiConfig?.subject_options ?? DEFAULT_TEST_UI_CONFIG.subject_options;
  const typeOptions = uiConfig?.type_options ?? DEFAULT_TEST_UI_CONFIG.type_options;
  const difficultyOptions = uiConfig?.difficulty_options ?? DEFAULT_TEST_UI_CONFIG.difficulty_options;
  const updateBulkQuestion = (index: number, patch: Partial<BulkQuestionDraft>) => {
    setQuestions((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  };

  return (
    <div className="space-y-5" data-testid="test-engine-studio">
      <AdminActionGate module="tests" action="can_edit">
        <section className={`${card} space-y-4`} data-testid="test-ui-designer">
          <div>
            <h2 className="font-heading text-2xl">Test Copy & Question Plate Designer</h2>
            <p className="mt-1 text-sm text-slate-500">Edit the visible catalog, timer, action, result, and explanation text, plus question and palette colors.</p>
          </div>
          {!uiConfig ? <PageLoader /> : (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                {TEST_COPY_FIELDS.map(([key, label]) => (
                  <label key={key} className="space-y-1 text-xs font-semibold text-slate-600">{label}
                    {key === "catalog_description" || key === "submit_prompt" || key === "submit_description" ? (
                      <Textarea value={uiConfig.texts[key] ?? ""} onChange={(event) => updateCopy(key, event.target.value)} />
                    ) : (
                      <Input value={uiConfig.texts[key] ?? ""} onChange={(event) => updateCopy(key, event.target.value)} />
                    )}
                  </label>
                ))}
              </div>
              <div className="grid gap-4 xl:grid-cols-2">
                {FILTER_OPTION_GROUPS.map(([key, title]) => {
                  const options = uiConfig[key] ?? [];
                  return (
                    <section key={key} className="space-y-3 rounded-xl border border-slate-200 p-4" data-testid={`test-options-${key}`}>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-slate-800">{title}</h3>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => updateFilterOptions(key, [...options, { value: `custom-${crypto.randomUUID().slice(0, 8)}`, label: "New option" }])}
                        >
                          <Plus className="size-4" /> Add
                        </Button>
                      </div>
                      {options.map((option, index) => (
                        <div key={`${key}-${index}`} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                          <Input aria-label={`${title} value ${index + 1}`} value={option.value} onChange={(event) => updateFilterOptions(key, options.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item))} />
                          <Input aria-label={`${title} label ${index + 1}`} value={option.label} onChange={(event) => updateFilterOptions(key, options.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item))} />
                          <button type="button" aria-label={`Remove ${title} ${option.label}`} onClick={() => updateFilterOptions(key, options.filter((_, itemIndex) => itemIndex !== index))} className="text-rose-600 hover:text-rose-800"><X className="size-4" /></button>
                        </div>
                      ))}
                    </section>
                  );
                })}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {([
                  ["question_plate_background", "Question plate background"],
                  ["question_plate_border", "Question plate border"],
                  ["question_plate_text", "Question text"],
                  ["answered_color", "Answered palette"],
                  ["not_answered_color", "Visited / unanswered palette"],
                  ["marked_color", "Marked palette"],
                  ["not_visited_color", "Not visited palette"],
                ] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2 text-xs font-semibold text-slate-600">{label}
                    <Input className="h-9 w-12 p-1" type="color" value={uiConfig[key]} onChange={(event) => setUiConfig({ ...uiConfig, [key]: event.target.value })} />
                  </label>
                ))}
              </div>
              <div className="rounded-2xl border p-5" style={{ backgroundColor: uiConfig.question_plate_background, borderColor: uiConfig.question_plate_border, color: uiConfig.question_plate_text }}>
                <p className="text-xs font-bold uppercase tracking-wider">Preview · {uiConfig.texts.question_label} 1 of 25</p>
                <p className="mt-3 font-semibold">Consider the following statements and select the correct answer.</p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  {[["Answered", uiConfig.answered_color], ["Visited", uiConfig.not_answered_color], ["Review", uiConfig.marked_color], ["New", uiConfig.not_visited_color]].map(([label, color]) => <span key={label} className="rounded-md px-2 py-1 text-slate-900" style={{ backgroundColor: color }}>{label}</span>)}
                </div>
              </div>
              <Button type="button" disabled={saveUi.isPending} onClick={() => uiConfig && saveUi.mutate(uiConfig)}>{saveUi.isPending ? "Saving…" : "Save test UI settings"}</Button>
            </>
          )}
        </section>
      </AdminActionGate>

      <AdminActionGate module="tests" action="can_create">
        <section className={`${card} space-y-4`} data-testid="test-bulk-importer">
          <div>
            <h2 className="font-heading text-2xl">Bulk JSON / CSV Test Import</h2>
            <p className="mt-1 text-sm text-slate-500">Use question_text, statements, options A–D, correct_option, heavy_explanation, trap_analysis, topic_tag, pyq_source, source_url, exam, year, and difficulty. Only import official question text you are authorized to use; original practice remains clearly identified.</p>
          </div>
          <ExamRulePresetEditor value={examRules} onChange={applyExamRules}/>
          <div className="grid gap-3 md:grid-cols-3">
            <Input placeholder="Test title" value={meta.title} onChange={(event) => setMeta({ ...meta, title: event.target.value })} />
            <select className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={meta.exam_category} onChange={(event) => setMeta({ ...meta, exam_category: event.target.value })}>{categoryOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select>
            <select className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={meta.subject} onChange={(event) => setMeta({ ...meta, subject: event.target.value })}>{subjectOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select>
            <select className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={meta.kind} onChange={(event) => setMeta({ ...meta, kind: event.target.value })}>{typeOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select>
            <select className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={meta.difficulty} onChange={(event) => setMeta({ ...meta, difficulty: event.target.value })}>{difficultyOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select>
            <Input placeholder="Duration (minutes)" type="number" value={examRules.duration_mins} onChange={(event) => applyExamRules({ ...examRules, duration_mins: Number(event.target.value), timer_mode: Number(event.target.value) === 0 ? "untimed" : examRules.timer_mode === "untimed" ? "overall" : examRules.timer_mode })} />
            <Input placeholder="Marks per question" type="number" step="0.25" value={examRules.marks_correct} onChange={(event) => applyExamRules({ ...examRules, marks_correct: Number(event.target.value) })} />
            <Input placeholder="Negative marking" type="number" step="0.01" value={examRules.marks_wrong} onChange={(event) => applyExamRules({ ...examRules, marks_wrong: Number(event.target.value) })} />
          </div>
          <Textarea placeholder="Description (optional)" value={meta.description} onChange={(event) => setMeta({ ...meta, description: event.target.value })} />
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-sky-700">
            <FileUp className="size-4" /> {fileName || "Choose JSON or CSV"}
            <input type="file" accept=".json,.csv,application/json,text/csv" className="hidden" onChange={(event) => void readFile(event.target.files?.[0])} />
          </label>
          {questions.length > 0 && (
            <div className="space-y-2" data-testid="bulk-question-preview">
              <p className="text-sm text-slate-600">{questions.length} questions loaded from {fileName} · preview and edit the first five before publishing</p>
              {questions.slice(0, 5).map((question, index) => (
                <details key={`${index}-${question.question_text.slice(0, 16)}`} className="rounded-xl border border-slate-200 p-3">
                  <summary className="cursor-pointer text-sm font-semibold">Q{index + 1} · {question.subject} · {question.question_text.slice(0, 110)}</summary>
                  <div className="mt-3 space-y-2">
                    <Textarea value={question.question_text} onChange={(event) => updateBulkQuestion(index, { question_text: event.target.value })} />
                    <Textarea aria-label={`Q${index + 1} statements`} placeholder="Statements (one per line)" value={question.statements.join("\n")} onChange={(event) => updateBulkQuestion(index, { statements: event.target.value.split(/\r?\n/).filter(Boolean) })} />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input aria-label={`Q${index + 1} subject`} placeholder="Subject" value={question.subject} onChange={(event) => updateBulkQuestion(index, { subject: event.target.value })} />
                      <Input aria-label={`Q${index + 1} topic`} placeholder="Topic tag" value={question.topic_tag ?? question.topic ?? ""} onChange={(event) => updateBulkQuestion(index, { topic: event.target.value, topic_tag: event.target.value })} />
                      <Input aria-label={`Q${index + 1} exam`} placeholder="Exam name" value={question.exam ?? ""} onChange={(event) => updateBulkQuestion(index, { exam: event.target.value })} />
                      <Input aria-label={`Q${index + 1} year`} placeholder="Year" type="number" value={question.year ?? ""} onChange={(event) => updateBulkQuestion(index, { year: event.target.value ? Number(event.target.value) : null })} />
                      <select aria-label={`Q${index + 1} difficulty`} className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={question.difficulty} onChange={(event) => updateBulkQuestion(index, { difficulty: event.target.value })}>{difficultyOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select>
                      <Input aria-label={`Q${index + 1} PYQ source`} placeholder="Official source tag (exam / year / shift)" value={question.pyq_source ?? question.source ?? ""} onChange={(event) => updateBulkQuestion(index, { source: event.target.value, pyq_source: event.target.value })} />
                      <Input aria-label={`Q${index + 1} source URL`} placeholder="Official source URL (optional)" value={question.source_url ?? ""} onChange={(event) => updateBulkQuestion(index, { source_url: event.target.value })} />
                    </div>
                    {question.options.map((option, optionIndex) => (
                      <div key={option.key} className="flex items-center gap-2">
                        <button type="button" className={`size-7 shrink-0 rounded-full border text-xs font-bold ${question.answer_key === option.key ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300"}`} onClick={() => updateBulkQuestion(index, { answer_key: option.key })}>{option.key}</button>
                        <Input value={option.text} onChange={(event) => updateBulkQuestion(index, { options: question.options.map((item, optionIdx) => optionIdx === optionIndex ? { ...item, text: event.target.value } : item) })} />
                      </div>
                    ))}
                    <Textarea placeholder="Heavy explanation (required)" value={question.heavy_explanation || question.explanation} onChange={(event) => updateBulkQuestion(index, { explanation: event.target.value, heavy_explanation: event.target.value })} />
                    <Textarea placeholder="Examiner trap analysis" value={question.trap_analysis ?? question.trap_note ?? ""} onChange={(event) => updateBulkQuestion(index, { trap_note: event.target.value, trap_analysis: event.target.value })} />
                  </div>
                </details>
              ))}
            </div>
          )}
          <Button type="button" disabled={publishBulk.isPending || questions.length === 0 || !meta.title.trim()} onClick={() => publishBulk.mutate()}>
            {publishBulk.isPending ? "Validating and publishing…" : `Publish imported test (${questions.length})`}
          </Button>
        </section>

        <section className={`${card} space-y-4`} data-testid="ai-test-generator">
          <div>
            <h2 className="flex items-center gap-2 font-heading text-2xl"><Sparkles className="size-5 text-violet-600" /> Original PYQ-Style Pack Generator</h2>
            <p className="mt-1 text-sm text-slate-500">Builds 25–100 original practice questions with detailed explanations and traps. The selected year window guides broad syllabus coverage only; generated items are not official PYQs and receive no fabricated year or shift tags. Review the draft before publishing.</p>
          </div>
          <ExamRulePresetEditor value={examRules} onChange={applyExamRules}/>
          <div className="grid gap-3 md:grid-cols-3">
            <Input placeholder="Topic or syllabus area" value={topic} onChange={(event) => setTopic(event.target.value)} />
            <Input placeholder="Test title" value={aiTitle} onChange={(event) => setAiTitle(event.target.value)} />
            <select className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={aiCategory} onChange={(event) => setAiCategory(event.target.value)}>{categoryOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select>
            <select className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={aiSubject} onChange={(event) => setAiSubject(event.target.value)}>{subjectOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select>
            <select className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={aiDifficulty} onChange={(event) => setAiDifficulty(event.target.value)}>{difficultyOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select>
            <select className="h-10 rounded-lg border border-slate-200 px-3 text-sm" value={aiCount} onChange={(event) => setAiCount(Number(event.target.value))}><option value={25}>25 questions</option><option value={50}>50 questions</option><option value={100}>100 questions</option></select>
            <Input placeholder="Duration (minutes)" type="number" value={aiDuration} onChange={(event) => applyExamRules({ ...examRules, duration_mins: Number(event.target.value), timer_mode: Number(event.target.value) === 0 ? "untimed" : examRules.timer_mode === "untimed" ? "overall" : examRules.timer_mode })} />
            <label className="space-y-1 text-xs font-semibold text-slate-600">Study-window start (not PYQ provenance)
              <select className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal" value={yearFrom} onChange={(event) => setYearFrom(Number(event.target.value))}>{Array.from({ length: 15 }, (_, index) => 2011 + index).map((year) => <option key={year} value={year}>{year}</option>)}</select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">Study-window end (not PYQ provenance)
              <select className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal" value={yearTo} onChange={(event) => setYearTo(Number(event.target.value))}>{Array.from({ length: 15 }, (_, index) => 2011 + index).map((year) => <option key={year} value={year}>{year}</option>)}</select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={generate.isPending || generateAndPublish.isPending || topic.trim().length < 3 || aiTitle.trim().length < 2 || yearFrom > yearTo} onClick={() => generate.mutate()}>
            {generate.isPending ? "Generating validated questions… this can take a few minutes" : "Generate Full Practice Pack for Review"}
          </Button>
          <Button type="button" variant="outline" disabled={generate.isPending || generateAndPublish.isPending || topic.trim().length < 3 || aiTitle.trim().length < 2 || yearFrom > yearTo} onClick={() => generateAndPublish.mutate()}>
            {generateAndPublish.isPending ? "Generating and publishing…" : "Generate & Publish Pack"}
          </Button>
          </div>
        </section>
      </AdminActionGate>
    </div>
  );
}

function MediaLibrary() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  const canUpload = me?.role === "admin" || Boolean(access?.permissions?.media?.can_create);
  const canDelete = me?.role === "admin" || Boolean(access?.permissions?.media?.can_delete);
  const { data } = useQuery({ queryKey: ["admin", "media"], queryFn: () => apiGet<MediaFile[]>("/admin/media") });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/admin/media/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "media"] }) });
  return (
    <div className="space-y-4" data-testid="admin-media-library">
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-2xl">Media library</h2>
        {canUpload && <UploadButton testid="media-library-upload" label="Upload file" onUploaded={() => qc.invalidateQueries({ queryKey: ["admin", "media"] })} />}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data?.map((m) => (
          <div key={m.id} className="space-y-2" data-testid={`media-item-${m.id}`}>
            <MediaView item={{ kind: kindFromType(m.content_type), url: m.url, caption: m.original_filename }} />
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="flex-1" onClick={() => { void navigator.clipboard.writeText(m.url); toast.success("URL copied"); }}>Copy URL</Button>
              {canDelete && <Button size="sm" variant="outline" className="text-rose-600" onClick={() => del.mutate(m.id)}><Trash2 className="size-4" /></Button>}
            </div>
          </div>
        ))}
        {data?.length === 0 && <p className="text-sm text-slate-400">No uploads yet.</p>}
      </div>
    </div>
  );
}

function AdminActionGate({ module, action, children }: { module: string; action: string; children: React.ReactNode }) {
  const { data: me } = useMe();
  const { data: access } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: me?.role === "manager" });
  if (me?.role === "admin" || access?.permissions?.[module]?.[action]) return <>{children}</>;
  return <div className={card + " text-sm text-slate-500"}>This role has view-only access to this module.</div>;
}

function DeskPostsTab() {
  const { data: boards } = useQuery({ queryKey: ["boards"], queryFn: () => apiGet<Board[]>("/boards") });
  if (!boards) return <PageLoader />;
  const fields = postFields(boards.map((b) => b.id)).map((f) => (f.key === "board_id" ? { ...f, labels: Object.fromEntries(boards.map((b) => [b.id, b.name])) } : f));
  const names = Object.fromEntries(boards.map((b) => [b.id, b.name]));
  return <CrudSection collection="board_posts" title="Desk Posts (notifications)" fields={fields} display={(r) => ({ primary: String(r.title), secondary: `${names[String(r.board_id)] ?? "?"} · ${r.category} · ${r.last_date ? `last date ${r.last_date}` : ""}` })} />;
}

function BrandHeaderStudio() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site") });
  const [draft, setDraft] = useState<SiteSettings | null>(null);
  useEffect(() => { if (data && !draft) setDraft(data); }, [data, draft]);
  const save = useMutation({
    mutationFn: (body: SiteSettings) => apiPut<SiteSettings>("/admin/site-config", body),
    onSuccess: () => {
      toast.success("3D brand header and favicon saved");
      void qc.invalidateQueries({ queryKey: ["site"] });
    },
    onError: () => toast.error("Could not save brand header settings"),
  });
  if (!draft) return <PageLoader />;
  const config = draft.brand_header_config;
  const update = (patch: Partial<BrandHeaderConfig>) => setDraft({
    ...draft,
    brand_name: patch.title_text ?? draft.brand_name,
    brand_tag: patch.punchline_text ?? draft.brand_tag,
    logo_url: patch.logo_image_url ?? draft.logo_url,
    brand_header_config: { ...config, ...patch },
  });
  const colors = [
    { key: "logo_gradient_1", label: "Logo box gradient 1" },
    { key: "logo_gradient_2", label: "Logo box gradient 2" },
    { key: "title_color", label: "Brand title" },
    { key: "punchline_color", label: "Punchline" },
    { key: "spotlight_color", label: "Hover spotlight" },
  ] as const;
  return (
    <section className={`${card} space-y-5`} data-testid="brand-header-studio">
      <div>
        <h2 className="font-heading text-2xl font-bold">3D Brand Logo, Title, Punchline & Favicon Studio</h2>
        <p className="mt-1 text-sm text-slate-500">Preview updates as you edit. Save to publish the header and synchronize the browser favicon.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1 text-xs font-semibold text-slate-600">Brand title text
          <Input maxLength={80} value={config.title_text || draft.brand_name} onChange={(e) => update({ title_text: e.target.value })} data-testid="brand-header-title" />
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Punchline / tagline
          <Input maxLength={120} value={config.punchline_text || draft.brand_tag} onChange={(e) => update({ punchline_text: e.target.value })} data-testid="brand-header-punchline" />
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">3D logo monogram
          <Input maxLength={4} value={config.monogram} onChange={(e) => update({ monogram: e.target.value })} data-testid="brand-header-monogram" />
        </label>
      </div>
      <div className="grid gap-4 rounded-xl border border-slate-200 p-4 md:grid-cols-2">
        <div className="space-y-2">
          <label className="block space-y-1 text-xs font-semibold text-slate-600">Logo image URL<Input value={config.logo_image_url || draft.logo_url} onChange={(e) => update({ logo_image_url: e.target.value })} placeholder="https://... or /api/files/..." data-testid="brand-header-logo-url" /></label>
          <div className="flex flex-wrap items-center gap-2">
            <UploadButton accept="image/*" label={config.logo_image_url || draft.logo_url ? "Replace logo image" : "Upload logo image"} onUploaded={(file) => update({ logo_image_url: file.url })} />
            {(config.logo_image_url || draft.logo_url) && <button type="button" className="text-xs font-semibold text-rose-600" onClick={() => update({ logo_image_url: "" })}>Remove logo image</button>}
          </div>
        </div>
        <div className="space-y-2">
          <label className="block space-y-1 text-xs font-semibold text-slate-600">Favicon URL (blank uses the logo image)<Input value={config.favicon_url} onChange={(e) => update({ favicon_url: e.target.value })} placeholder="https://... or /api/files/..." data-testid="brand-header-favicon-url" /></label>
          <UploadButton accept="image/*" label={config.favicon_url ? "Replace favicon" : "Upload favicon"} onUploaded={(file) => update({ favicon_url: file.url })} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs font-semibold text-slate-600">3D logo animation style
          <select className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" value={config.animation_style} onChange={(e) => update({ animation_style: e.target.value as BrandHeaderConfig["animation_style"] })} data-testid="brand-header-animation">
            <option value="rotating-cube">3D Rotating Cube</option><option value="continuous-spin">3D Continuous Spin</option><option value="floating-orbit">3D Floating Orbit</option><option value="hover-tilt">3D Hover Tilt Only</option><option value="static">Static</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Brand text hover animation
          <select className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" value={config.text_hover_animation} onChange={(e) => update({ text_hover_animation: e.target.value as BrandHeaderConfig["text_hover_animation"] })} data-testid="brand-header-hover">
            <option value="cursor-spotlight">3D Cursor Spotlight Glow</option><option value="gradient-shimmer">Neon Gradient Shimmer</option><option value="pop-highlight">3D Pop & Highlight</option><option value="none">None</option>
          </select>
        </label>
      </div>
      <label className="block space-y-1 text-xs font-semibold text-slate-600">Animation speed: {config.animation_speed.toFixed(1)}×
        <Input type="range" min={0.3} max={3} step={0.1} value={config.animation_speed} onChange={(e) => update({ animation_speed: Number(e.target.value) })} data-testid="brand-header-speed" />
      </label>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {colors.map(({ key, label }) => <label key={key} className="space-y-1 text-xs font-semibold text-slate-600">{label}
          <Input type="color" value={config[key]} onChange={(e) => update({ [key]: e.target.value })} />
        </label>)}
      </div>
      <div className="flex min-h-24 items-center rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm" data-testid="brand-header-preview">
        <Logo preview={draft} />
      </div>
      <Button type="button" disabled={save.isPending} onClick={() => save.mutate(draft)} data-testid="save-brand-header">
        {save.isPending ? "Saving…" : "Save 3D Brand Header"}
      </Button>
    </section>
  );
}

type ServerStatus = {
  status: "online" | "degraded";
  db_connected: boolean;
  db_latency_ms: number | null;
  uptime: string;
  started_at: string;
  keep_alive_interval_seconds: number;
  keep_alive_logs: { timestamp: string; latency_ms: number; status: string; source: string }[];
};

function ServerHeartbeatStudio() {
  const qc = useQueryClient();
  const healthUrl = "https://endof2026.onrender.com/api/health";
  const status = useQuery({
    queryKey: ["admin", "server-status"],
    queryFn: () => apiGet<ServerStatus>("/admin/server-status"),
    refetchInterval: 60_000,
    retry: 1,
  });
  const sync = useMutation({
    mutationFn: () => apiPost<ServerStatus & { ok: boolean; settings_synced: boolean }>("/admin/server-wake-sync", {}),
    onSuccess: (result) => {
      qc.setQueryData(["admin", "server-status"], result);
      void qc.invalidateQueries({ queryKey: ["site-settings"] });
      void qc.invalidateQueries({ queryKey: ["site"] });
      toast.success(result.settings_synced ? "Server is awake and settings are synced" : "Server is awake; site settings have not been initialized yet");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not wake and sync the server"),
  });
  const copyHealthUrl = () => {
    void navigator.clipboard.writeText(healthUrl)
      .then(() => toast.success("Health-check URL copied"))
      .catch(() => toast.error("Could not copy the health-check URL"));
  };
  const value = status.data;
  return (
    <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm" data-testid="admin-server-heartbeat">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-black uppercase tracking-wider text-emerald-700">00 · 24×7 Server Heartbeat & Instant Sync</p>
          <h2 className="mt-1 flex items-center gap-2 font-heading text-xl font-bold">
            <span className={`size-2.5 shrink-0 rounded-full ${value?.status === "online" ? "animate-pulse bg-emerald-500" : value?.status === "degraded" || status.isError ? "bg-rose-500" : "animate-pulse bg-amber-400"}`} />
            {value?.status === "online" ? `SERVER ONLINE${value.db_latency_ms == null ? "" : ` • ${value.db_latency_ms}ms`}` : status.isError ? "Server status unavailable" : "Checking server…"}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Uptime: {value?.uptime ?? "—"} · Database: {value?.db_connected ? "Connected" : value?.db_connected === false ? "Disconnected" : "Checking"}
            {" · "}Backend heartbeat every {Math.round((value?.keep_alive_interval_seconds ?? 540) / 60)} minutes
          </p>
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-slate-500">Scheduled and active-client pings help keep the backend warm during use; hosting-provider sleep policies may still apply.</p>
        </div>
        <Button type="button" disabled={sync.isPending} onClick={() => sync.mutate()}>
          {sync.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Activity className="mr-2 size-4" />}
          Wake & Sync Server Now
        </Button>
      </div>
      <div className="mt-4 flex min-w-0 flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3">
        <code className="min-w-0 flex-1 break-all text-xs text-slate-700">{healthUrl}</code>
        <Button type="button" variant="outline" size="sm" onClick={copyHealthUrl}>Copy external monitor URL</Button>
        <span className="basis-full text-xs text-slate-500">Use with cron-job.org or UptimeRobot at a 5-minute interval as an additional availability monitor.</span>
      </div>
      {value?.keep_alive_logs?.length ? <details className="mt-3">
        <summary className="cursor-pointer text-xs font-bold text-slate-600">Recent heartbeat log ({value.keep_alive_logs.length})</summary>
        <div className="mt-2 overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Time</th><th className="px-3 py-2">Source</th><th className="px-3 py-2">Latency</th><th className="px-3 py-2">Status</th></tr></thead>
            <tbody>{value.keep_alive_logs.map((entry, index) => <tr key={`${entry.timestamp}-${index}`} className="border-t"><td className="px-3 py-2">{new Date(entry.timestamp).toLocaleString()}</td><td className="px-3 py-2">{entry.source}</td><td className="px-3 py-2">{entry.latency_ms}ms</td><td className="px-3 py-2">{entry.status}</td></tr>)}</tbody>
          </table>
        </div>
      </details> : null}
    </section>
  );
}

function ThemeStudio() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site") });
  const [draft, setDraft] = useState<SiteSettings | null>(null);
  useEffect(() => { if (data && !draft) setDraft(data); }, [data, draft]);
  const save = useMutation({
    mutationFn: async ({ site, themePresets }: { site: SiteSettings; themePresets: NonNullable<SiteSettings["theme_presets"]> }) => {
      await apiPut<SiteSettings>("/admin/site-config", site);
      return apiPut("/admin/site-settings", { theme_presets: themePresets });
    },
    onSuccess: () => {
      toast.success("Theme presets and dynamic blocks saved");
      void qc.invalidateQueries({ queryKey: ["site"] });
      void qc.invalidateQueries({ queryKey: ["site-settings"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save theme settings"),
  });
  if (!draft) return <PageLoader />;
  const set = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => setDraft({ ...draft, [key]: value });
  const id = () => crypto.randomUUID();
  const themePresets = draft.theme_presets ?? {
    default_id: APPEARANCE_THEMES[0].id,
    presets: APPEARANCE_THEMES.map((theme) => ({ ...theme })),
  };
  const updateTheme = (themeId: string, patch: Partial<(typeof themePresets.presets)[number]>) => {
    setDraft({
      ...draft,
      theme_presets: {
        ...themePresets,
        presets: themePresets.presets.map((theme) => theme.id === themeId ? { ...theme, ...patch } : theme),
      },
    });
  };
  const setSitePaletteColor = (key: string, color: string) => {
    const themeField: Record<string, string> = {
      primary_color: "primary",
      secondary_gradient_color: "secondary",
      accent_color: "accent",
      navbar_background: "navbar",
      card_background: "card",
    };
    const field = themeField[key];
    setDraft({
      ...draft,
      [key]: color,
      theme_presets: {
        ...themePresets,
        presets: themePresets.presets.map((theme) => theme.id === themePresets.default_id && field ? { ...theme, [field]: color } : theme),
      },
    });
  };
  return (
    <div className="space-y-5" data-testid="theme-studio">
      <div className={card + " space-y-3"}>
        <h3 className="font-heading text-xl">7-Theme Circular Appearance Wheel</h3>
        <p className="text-sm text-slate-500">Manage the seven available appearance presets, their colors, fonts, active state, and site-wide default.</p>
        <div className="relative mx-auto aspect-square w-64 max-w-full rounded-full border-2 border-dashed border-slate-200 bg-slate-50">
          <span className="absolute left-1/2 top-1/2 w-28 -translate-x-1/2 -translate-y-1/2 text-center text-xs font-black uppercase tracking-wider text-slate-500">Appearance<br/>wheel</span>
          {themePresets.presets.map((theme, index) => {
            const angle = (index / themePresets.presets.length) * Math.PI * 2 - Math.PI / 2;
            const selected = draft.primary_color.toLowerCase() === theme.primary.toLowerCase();
            return <button key={theme.id} type="button" title={`${theme.name} theme`} aria-label={`Apply ${theme.name} theme`} onClick={() => setDraft({ ...draft, primary_color: theme.primary, secondary_gradient_color: theme.secondary, accent_color: theme.accent, navbar_background: theme.navbar, card_background: theme.card })} className={`absolute grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-4 bg-white px-1 text-[9px] font-black leading-tight shadow-md transition hover:scale-110 ${selected ? "ring-4 ring-slate-300" : ""} ${theme.enabled ? "" : "opacity-40"}`} style={{ left: `${50 + Math.cos(angle) * 38}%`, top: `${50 + Math.sin(angle) * 38}%`, borderColor: theme.primary, color: theme.primary }}>{theme.name}</button>;
          })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold">Site-wide default theme
            <select className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" value={themePresets.default_id} onChange={(event) => setDraft({ ...draft, theme_presets: { ...themePresets, default_id: event.target.value } })}>
              {themePresets.presets.filter((theme) => theme.enabled).map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
            </select>
          </label>
          <p className="self-end text-xs text-slate-500">At least one preset must stay enabled; visitors can choose any enabled theme from the header wheel.</p>
        </div>
        <div className="space-y-3">
          {themePresets.presets.map((theme) => <div key={theme.id} className="grid min-w-0 gap-3 rounded-xl border border-slate-200 p-3 md:grid-cols-2">
            <div className="flex min-w-0 items-center gap-3">
              <span className="size-8 shrink-0 rounded-full border" style={{ background: theme.primary }} />
              <Input aria-label={`${theme.name} display name`} maxLength={80} value={theme.name} onChange={(event) => updateTheme(theme.id, { name: event.target.value })} />
              <label className="flex shrink-0 items-center gap-1 text-xs font-semibold"><input type="checkbox" checked={theme.enabled} disabled={theme.id === themePresets.default_id} onChange={(event) => updateTheme(theme.id, { enabled: event.target.checked })} /> Active</label>
            </div>
            <div className="grid grid-cols-3 gap-2 md:grid-cols-7">
              {([
                ["primary", "Primary"], ["secondary", "Secondary"], ["accent", "Accent"], ["navbar", "Navbar"],
                ["card", "Card"], ["background", "Background"], ["text", "Text"],
              ] as const).map(([key, label]) => <label key={key} className="min-w-0 text-[10px] font-bold text-slate-500">{label}<Input type="color" aria-label={`${theme.name} ${label}`} value={theme[key]} onChange={(event) => updateTheme(theme.id, { [key]: event.target.value })} /></label>)}
            </div>
            <div className="grid gap-2 sm:grid-cols-3 md:col-span-2">
              <label className="text-[10px] font-bold text-slate-500">Body font<select className="mt-1 h-9 w-full rounded-lg border bg-white px-2 text-xs" value={theme.font} onChange={(event) => updateTheme(theme.id, { font: event.target.value })}>{["Plus Jakarta Sans", "Inter", "Newsreader", "Space Grotesk", "DM Sans", "Lora", "Outfit", "Sora"].map((font) => <option key={font}>{font}</option>)}</select></label>
              <label className="text-[10px] font-bold text-slate-500">Heading font<select className="mt-1 h-9 w-full rounded-lg border bg-white px-2 text-xs" value={theme.heading_font} onChange={(event) => updateTheme(theme.id, { heading_font: event.target.value })}>{["Plus Jakarta Sans", "Inter", "Newsreader", "Space Grotesk", "DM Sans", "Lora", "Outfit", "Sora"].map((font) => <option key={font}>{font}</option>)}</select></label>
              <label className="text-[10px] font-bold text-slate-500">Surface style<select className="mt-1 h-9 w-full rounded-lg border bg-white px-2 text-xs" value={theme.surface_style} onChange={(event) => updateTheme(theme.id, { surface_style: event.target.value })}>{["editorial", "glass", "paper", "midnight", "elevated", "mint", "executive"].map((style) => <option key={style}>{style}</option>)}</select></label>
            </div>
          </div>)}
        </div>
      </div>
      <div className={card + " space-y-3"}>
        <h3 className="font-heading text-xl">Live Color Palette</h3>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {([
            ["primary_color", "Primary"], ["secondary_gradient_color", "Secondary"], ["navbar_background", "Navbar"], ["card_background", "Cards"],
            ["accent_color", "Accent"], ["live_badge_color", "LIVE badge"], ["new_badge_color", "NEW badge"],
          ] as const).map(([key, label]) => <label key={key} className="text-xs font-bold text-slate-600">{label}<Input type="color" value={String(draft[key])} onChange={(e) => setSitePaletteColor(key, e.target.value)} /></label>)}
        </div>
        <div className="grid grid-cols-3 gap-3">
          <label className="text-xs font-bold">NEW text<Input value={draft.new_badge_text} onChange={(e) => set("new_badge_text", e.target.value)} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.new_badge_visible} onChange={(e) => set("new_badge_visible", e.target.checked)} /> Show NEW badge</label>
        </div>
      </div>
      <div className={card + " space-y-3"}>
        <h3 className="font-heading text-xl">Hero Banners</h3>
        {draft.hero_banners.map((b, i) => (
          <div key={b.id} className="grid gap-2 rounded-xl border p-3 md:grid-cols-6">
            <Input placeholder="Headline" value={b.headline} onChange={(e) => set("hero_banners", draft.hero_banners.map((x,j) => j===i ? {...x,headline:e.target.value}:x))} />
            <Input placeholder="Subtext" value={b.subtext} onChange={(e) => set("hero_banners", draft.hero_banners.map((x,j) => j===i ? {...x,subtext:e.target.value}:x))} />
            <Input placeholder="Media URL" value={b.media_url} onChange={(e) => set("hero_banners", draft.hero_banners.map((x,j) => j===i ? {...x,media_url:e.target.value}:x))} />
            <Input placeholder="CTA text" value={b.cta_text} onChange={(e) => set("hero_banners", draft.hero_banners.map((x,j) => j===i ? {...x,cta_text:e.target.value}:x))} />
            <Input placeholder="CTA link" value={b.cta_link} onChange={(e) => set("hero_banners", draft.hero_banners.map((x,j) => j===i ? {...x,cta_link:e.target.value}:x))} />
            <button type="button" className="text-rose-600" onClick={() => set("hero_banners", draft.hero_banners.filter((_,j)=>j!==i))}><Trash2 className="mx-auto size-4" /></button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => set("hero_banners", [...draft.hero_banners,{id:id(),headline:"",subtext:"",media_url:"",media_type:"image",cta_text:"",cta_link:"",enabled:true,style_3d:true}])}><Plus className="size-4" /> Add banner</Button>
      </div>
      <div className={card + " space-y-3"}>
        <h3 className="font-heading text-xl">Countdown & Top Ticker</h3>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.countdown.enabled} onChange={(e)=>set("countdown",{...draft.countdown,enabled:e.target.checked})}/> Enable countdown</label>
        <div className="grid gap-2 md:grid-cols-3"><Input placeholder="Exam title" value={draft.countdown.title} onChange={(e)=>set("countdown",{...draft.countdown,title:e.target.value})}/><Input type="datetime-local" value={draft.countdown.target?.slice(0,16)} onChange={(e)=>set("countdown",{...draft.countdown,target:e.target.value?new Date(e.target.value).toISOString(): ""})}/><Input type="color" value={draft.countdown.banner_color} onChange={(e)=>set("countdown",{...draft.countdown,banner_color:e.target.value})}/></div>
        {draft.ticker_items.map((item,i)=><div key={item.id} className="flex gap-2"><Input value={item.text} onChange={(e)=>set("ticker_items",draft.ticker_items.map((x,j)=>j===i?{...x,text:e.target.value}:x))}/><Input value={item.link} onChange={(e)=>set("ticker_items",draft.ticker_items.map((x,j)=>j===i?{...x,link:e.target.value}:x))}/><button className="text-rose-600" onClick={()=>set("ticker_items",draft.ticker_items.filter((_,j)=>j!==i))}><Trash2 className="size-4"/></button></div>)}
        <Button variant="outline" size="sm" onClick={()=>set("ticker_items",[...draft.ticker_items,{id:id(),text:"",link:"",enabled:true}])}><Plus className="size-4"/> Add ticker item</Button>
      </div>
      <div className={card + " space-y-3"}>
        <h3 className="font-heading text-xl">Promo / Media Blocks</h3>
        {draft.promo_blocks.map((b,i)=><div key={b.id} className="grid gap-2 md:grid-cols-5"><Input placeholder="Title" value={b.title} onChange={(e)=>set("promo_blocks",draft.promo_blocks.map((x,j)=>j===i?{...x,title:e.target.value}:x))}/><Input placeholder="Media URL" value={b.media_url} onChange={(e)=>set("promo_blocks",draft.promo_blocks.map((x,j)=>j===i?{...x,media_url:e.target.value}:x))}/><Input placeholder="Link" value={b.link} onChange={(e)=>set("promo_blocks",draft.promo_blocks.map((x,j)=>j===i?{...x,link:e.target.value}:x))}/><label className="text-xs"><input type="checkbox" checked={b.enabled} onChange={(e)=>set("promo_blocks",draft.promo_blocks.map((x,j)=>j===i?{...x,enabled:e.target.checked}:x))}/> Enabled</label><button className="text-rose-600" onClick={()=>set("promo_blocks",draft.promo_blocks.filter((_,j)=>j!==i))}><Trash2 className="size-4"/></button></div>)}
        <Button variant="outline" size="sm" onClick={()=>set("promo_blocks",[...draft.promo_blocks,{id:id(),title:"",type:"image",media_url:"",link:"",enabled:true}])}><Plus className="size-4"/> Add promo block</Button>
      </div>
      <Button disabled={save.isPending} onClick={() => save.mutate({ site: draft, themePresets })}>{save.isPending ? "Saving…" : "Save UI & Theme Studio"}</Button>
    </div>
  );
}

function LoginSliderStudio() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site") });
  const { data: publicSettings } = useQuery({ queryKey: ["auth-stage-settings"], queryFn: () => apiGet<{ auth_stage?: Partial<AuthStageSettings> }>("/site-settings") });
  const [draft, setDraft] = useState<SiteSettings | null>(null);
  const [authStage, setAuthStage] = useState<AuthStageSettings>(() => ({ ...DEFAULT_AUTH_STAGE, side_highlights: DEFAULT_AUTH_STAGE.side_highlights.map(item => ({ ...item })) }));
  const isSuperAdmin = me?.email?.trim().toLowerCase() === "kkchy15121996@gmail.com";
  useEffect(() => { if (data && !draft) setDraft(data); }, [data, draft]);
  useEffect(() => {
    if (!publicSettings?.auth_stage) return;
    const savedHighlights = publicSettings.auth_stage.side_highlights;
    setAuthStage({
      ...DEFAULT_AUTH_STAGE,
      ...publicSettings.auth_stage,
      side_highlights: savedHighlights?.length === 4 ? savedHighlights.map(item => ({ ...item })) : DEFAULT_AUTH_STAGE.side_highlights.map(item => ({ ...item })),
    });
  }, [publicSettings?.auth_stage]);
  const save = useMutation({
    mutationFn: (body: SiteSettings) => apiPut<SiteSettings>("/admin/site-config", body),
    onSuccess: () => { toast.success("Login slider saved"); void qc.invalidateQueries({ queryKey: ["site"] }); },
  });
  const saveAuthStage = useMutation({
    mutationFn: () => apiPut("/admin/site-settings", { auth_stage: authStage }),
    onSuccess: () => { toast.success("Login outer stage saved"); void qc.invalidateQueries({ queryKey: ["auth-stage-settings"] }); void qc.invalidateQueries({ queryKey: ["public-auth-settings"] }); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save login stage"),
  });
  if (!draft) return <PageLoader />;
  const slider = draft.login_slider;
  const setSlider = (patch: Partial<typeof slider>) => setDraft({ ...draft, login_slider: { ...slider, ...patch } });
  const setSlide = (i: number, patch: Partial<(typeof slider.slides)[number]>) => setSlider({ slides: slider.slides.map((s,j)=>j===i ? {...s,...patch}:s) });
  const move = (i: number, delta: number) => {
    const j=i+delta; if(j<0||j>=slider.slides.length)return;
    const slides=[...slider.slides]; [slides[i],slides[j]]=[slides[j],slides[i]]; setSlider({slides});
  };
  return (
    <div className="space-y-5" data-testid="login-slider-studio">
      <div className={card + " space-y-3"}>
        <div><h3 className="font-heading text-xl">Centered Login Card · Outer Stage</h3><p className="mt-1 text-xs text-slate-500">Controls the background surrounding the compact login card and its initial tab.</p></div>
        {isSuperAdmin && <>
        <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold">Stage style<select value={authStage.style} onChange={event=>setAuthStage({...authStage,style:event.target.value as AuthStageSettings["style"]})} className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm"><option value="minimal_gradient">Clean Minimal Gradient</option><option value="exam_stats">Subtle Exam Stats Pill</option><option value="custom_image">Custom Background Image / Banner URL</option></select></label><label className="text-xs font-bold">Default login tab<select value={authStage.default_tab} onChange={event=>setAuthStage({...authStage,default_tab:event.target.value as AuthStageSettings["default_tab"]})} className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm"><option value="login">Login</option><option value="signup">Sign Up</option></select></label>{authStage.style==="custom_image"&&<label className="text-xs font-bold sm:col-span-2">Background image URL<Input value={authStage.background_image_url} onChange={event=>setAuthStage({...authStage,background_image_url:event.target.value})} placeholder="https://… or /uploads/banner.webp"/></label>}
          <label className="text-xs font-bold">Login card title<Input maxLength={80} value={authStage.login_title} onChange={event=>setAuthStage({...authStage,login_title:event.target.value})} placeholder="Welcome to {brand_name}"/></label>
          <label className="text-xs font-bold">Login card subtitle<Input maxLength={140} value={authStage.login_subtitle} onChange={event=>setAuthStage({...authStage,login_subtitle:event.target.value})}/></label>
          <label className="text-xs font-bold">Default sign-in method<select value={authStage.default_auth_tab} onChange={event=>setAuthStage({...authStage,default_auth_tab:event.target.value as AuthStageSettings["default_auth_tab"]})} className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm"><option value="phone">Phone OTP</option><option value="email">Email OTP</option><option value="password">Password</option></select></label>
          <label className="flex items-center gap-3 text-xs font-bold">Login card accent<Input type="color" className="h-10 w-16 p-1" value={authStage.card_accent_color} onChange={event=>setAuthStage({...authStage,card_accent_color:event.target.value})}/></label>
        </div>
        <div className="space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4">
          <div><h4 className="font-heading text-base font-bold">Desktop Motto & Trust Cards</h4><p className="mt-1 text-xs text-slate-500">Shown on wide screens beside the centered login card; automatically hidden on mobile and tablet.</p></div>
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={authStage.show_side_motto_cards} onChange={event=>setAuthStage({...authStage,show_side_motto_cards:event.target.checked})}/> Show side motto cards</label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold">Motto badge<Input maxLength={80} value={authStage.motto_badge} onChange={event=>setAuthStage({...authStage,motto_badge:event.target.value})}/></label>
            <label className="text-xs font-bold">Motto headline<Textarea maxLength={120} rows={2} value={authStage.motto_headline} onChange={event=>setAuthStage({...authStage,motto_headline:event.target.value})}/></label>
            <label className="text-xs font-bold sm:col-span-2">Motto subtext<Textarea maxLength={220} rows={2} value={authStage.motto_subtext} onChange={event=>setAuthStage({...authStage,motto_subtext:event.target.value})}/></label>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {authStage.side_highlights.map((item,index)=><div key={index} className="space-y-2 rounded-xl border border-white bg-white/80 p-3">
              <h5 className="text-xs font-black uppercase tracking-wide text-slate-500">{index < 2 ? `Left highlight ${index + 1}` : `Right highlight ${index - 1}`}</h5>
              <label className="block text-xs font-semibold">Title<Input maxLength={90} value={item.title} onChange={event=>setAuthStage({...authStage,side_highlights:authStage.side_highlights.map((current,i)=>i===index?{...current,title:event.target.value}:current)})}/></label>
              <label className="block text-xs font-semibold">Subtitle<Textarea maxLength={160} rows={2} value={item.subtitle} onChange={event=>setAuthStage({...authStage,side_highlights:authStage.side_highlights.map((current,i)=>i===index?{...current,subtitle:event.target.value}:current)})}/></label>
            </div>)}
          </div>
        </div>
        <Button type="button" disabled={saveAuthStage.isPending} onClick={()=>saveAuthStage.mutate()}>{saveAuthStage.isPending?"Saving…":"Save Outer Stage"}</Button>
        </>}
      </div>
      <div className={card + " space-y-3"}>
        <h3 className="font-heading text-xl">Slider Settings</h3>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={slider.autoplay} onChange={(e)=>setSlider({autoplay:e.target.checked})}/> Autoplay</label>
        <div className="grid gap-3 md:grid-cols-4"><label className="text-xs font-bold">Interval (seconds)<Input type="number" min={2} value={slider.interval_seconds} onChange={(e)=>setSlider({interval_seconds:Number(e.target.value)||5})}/></label><label className="text-xs font-bold">Gradient from<Input type="color" value={slider.gradient_from} onChange={(e)=>setSlider({gradient_from:e.target.value})}/></label><label className="text-xs font-bold">Gradient to<Input type="color" value={slider.gradient_to} onChange={(e)=>setSlider({gradient_to:e.target.value})}/></label><label className="text-xs font-bold">Overlay<Input type="color" value={slider.overlay_color} onChange={(e)=>setSlider({overlay_color:e.target.value})}/></label></div>
        <div className="grid gap-3 md:grid-cols-2"><Input placeholder="Welcome title" value={slider.welcome_title} onChange={(e)=>setSlider({welcome_title:e.target.value})}/><Input placeholder="Welcome subtitle" value={slider.welcome_subtitle} onChange={(e)=>setSlider({welcome_subtitle:e.target.value})}/></div>
      </div>
      <div className="space-y-3">
        {slider.slides.map((slide,i)=>(
          <div key={slide.id} className={card + " grid gap-3 md:grid-cols-6"}>
            <label className="text-xs font-bold">Active<input type="checkbox" checked={slide.active} onChange={(e)=>setSlide(i,{active:e.target.checked})}/></label>
            <select value={slide.media_type} onChange={(e)=>setSlide(i,{media_type:e.target.value as "image"|"gif"|"video"})} className="h-9 rounded-lg border px-2 text-sm"><option value="image">Image</option><option value="gif">GIF</option><option value="video">Video</option></select>
            <Input className="md:col-span-2" placeholder="Media URL" value={slide.media_url} onChange={(e)=>setSlide(i,{media_url:e.target.value})}/>
            <UploadButton accept="image/*,video/mp4" label="Upload media" onUploaded={(f)=>setSlide(i,{media_url:f.url,media_type:/\.mp4($|\?)/i.test(f.url)?"video":/\.gif($|\?)/i.test(f.url)?"gif":"image"})}/>
            <Input placeholder="Badge" value={slide.badge} onChange={(e)=>setSlide(i,{badge:e.target.value})}/>
            <div className="flex gap-1"><Button type="button" size="sm" variant="outline" disabled={i===0} onClick={()=>move(i,-1)}>↑</Button><Button type="button" size="sm" variant="outline" disabled={i===slider.slides.length-1} onClick={()=>move(i,1)}>↓</Button><Button type="button" size="sm" variant="outline" onClick={()=>setSlider({slides:slider.slides.filter((_,j)=>j!==i)})}><Trash2 className="size-4"/></Button></div>
            <Input className="md:col-span-3" placeholder="Headline" value={slide.headline} onChange={(e)=>setSlide(i,{headline:e.target.value})}/>
            <Input className="md:col-span-3" placeholder="Subtitle" value={slide.subtitle} onChange={(e)=>setSlide(i,{subtitle:e.target.value})}/>
            <Input className="md:col-span-3" placeholder="Highlight tag" value={slide.highlight} onChange={(e)=>setSlide(i,{highlight:e.target.value})}/>
            {slide.media_url && <div className="md:col-span-3">{slide.media_type==="video" ? <video src={slide.media_url} muted controls className="h-24 w-full rounded-lg object-cover"/> : <img src={slide.media_url} alt="" className="h-24 w-full rounded-lg object-cover"/>}</div>}
          </div>
        ))}
        {slider.slides.length < 5 && <Button type="button" variant="outline" onClick={()=>setSlider({slides:[...slider.slides,{id:crypto.randomUUID(),media_type:"image",media_url:"",badge:"",headline:"",subtitle:"",highlight:"",active:true}]})}><Plus className="size-4"/> Add slide</Button>}
      </div>
      <Button onClick={()=>save.mutate(draft)}>Save Login Slider & Showcase</Button>
    </div>
  );
}

function FooterStudio() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site") });
  const [draft, setDraft] = useState<SiteSettings | null>(null);
  useEffect(() => { if (data && !draft) setDraft(data); }, [data, draft]);
  const save = useMutation({
    mutationFn: (body: SiteSettings) => apiPut<SiteSettings>("/admin/site-config", body),
    onSuccess: () => { toast.success("Footer & 3D glow saved"); void qc.invalidateQueries({ queryKey: ["site"] }); },
  });
  if (!draft) return <PageLoader />;
  const footer = draft.footer_config;
  const setFooter = (patch: Partial<typeof footer>) => setDraft({ ...draft, footer_config: { ...footer, ...patch } });
  const setColumn = (i: number, patch: Partial<(typeof footer.columns)[number]>) => setFooter({ columns: footer.columns.map((c,j)=>j===i?{...c,...patch}:c) });
  const id=()=>crypto.randomUUID();
  return (
    <div className="space-y-5" data-testid="footer-studio">
      <div className={card + " grid gap-3 md:grid-cols-4"}>
        <h3 className="font-heading text-xl md:col-span-4">Watermark & 3D Glow</h3>
        <Input placeholder="Watermark text" value={footer.watermark_text} onChange={(e)=>setFooter({watermark_text:e.target.value})}/>
        <label className="text-xs font-bold">Glow 1<Input type="color" value={footer.glow_color_1} onChange={(e)=>setFooter({glow_color_1:e.target.value})}/></label>
        <label className="text-xs font-bold">Glow 2<Input type="color" value={footer.glow_color_2} onChange={(e)=>setFooter({glow_color_2:e.target.value})}/></label>
        <label className="text-xs font-bold">Watermark base<Input type="color" value={footer.watermark_color} onChange={(e)=>setFooter({watermark_color:e.target.value})}/></label>
        <label className="text-xs font-bold">Watermark glow<Input type="color" value={footer.watermark_glow_color || footer.glow_color_1} onChange={(e)=>setFooter({watermark_glow_color:e.target.value})}/></label>
        <label className="text-xs font-bold">3D depth<Input type="color" value={footer.depth_color} onChange={(e)=>setFooter({depth_color:e.target.value})}/></label>
        <label className="text-xs font-bold">Grid<Input type="color" value={footer.grid_color} onChange={(e)=>setFooter({grid_color:e.target.value})}/></label>
        <label className="text-xs font-bold">Background<Input type="color" value={footer.background_color} onChange={(e)=>setFooter({background_color:e.target.value})}/></label>
        <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={footer.spotlight_enabled} onChange={(e)=>setFooter({spotlight_enabled:e.target.checked})}/> Cursor spotlight</label>
      </div>
      <div className={card + " grid gap-3 md:grid-cols-3"}>
        <h3 className="font-heading text-xl md:col-span-3">Brand Column</h3>
        <Input placeholder="Logo URL" value={footer.logo_url} onChange={(e)=>setFooter({logo_url:e.target.value})}/>
        <Input placeholder="Brand title" value={footer.brand_title} onChange={(e)=>setFooter({brand_title:e.target.value})}/>
        <Input placeholder="Subtitle" value={footer.subtitle} onChange={(e)=>setFooter({subtitle:e.target.value})}/>
        <Input placeholder="Address / CIN" value={footer.address} onChange={(e)=>setFooter({address:e.target.value})}/>
        <Input placeholder="Phone" value={footer.phone} onChange={(e)=>setFooter({phone:e.target.value})}/>
        <Input placeholder="Support email" value={footer.support_email} onChange={(e)=>setFooter({support_email:e.target.value})}/>
        <Input className="md:col-span-3" placeholder="Copyright text" value={footer.copyright_text} onChange={(e)=>setFooter({copyright_text:e.target.value})}/>
      </div>
      <div className="space-y-3">
        {footer.columns.map((column,i)=>(
          <div key={column.id} className={card + " space-y-2"}>
            <div className="flex gap-2"><Input value={column.title} onChange={(e)=>setColumn(i,{title:e.target.value})}/><Button type="button" size="sm" variant="outline" onClick={()=>setFooter({columns:footer.columns.filter((_,j)=>j!==i)})}><Trash2 className="size-4"/></Button></div>
            {column.links.map((link,j)=><div key={link.id} className="grid gap-2 md:grid-cols-[1fr_2fr_auto]"><Input value={link.label} onChange={(e)=>setColumn(i,{links:column.links.map((x,k)=>k===j?{...x,label:e.target.value}:x)})}/><Input value={link.url} onChange={(e)=>setColumn(i,{links:column.links.map((x,k)=>k===j?{...x,url:e.target.value}:x)})}/><button className="text-rose-600" onClick={()=>setColumn(i,{links:column.links.filter((_,k)=>k!==j)})}><Trash2 className="size-4"/></button></div>)}
            <Button type="button" size="sm" variant="outline" onClick={()=>setColumn(i,{links:[...column.links,{id:id(),label:"",url:""}]})}><Plus className="size-4"/> Add link</Button>
          </div>
        ))}
        <Button type="button" variant="outline" onClick={()=>setFooter({columns:[...footer.columns,{id:id(),title:"",links:[]}]})}><Plus className="size-4"/> Add column</Button>
      </div>
      <div className={card + " space-y-3"}>
        <h3 className="font-heading text-xl">Socials & Highlights</h3>
        {footer.socials.map((social,i)=><div key={i} className="grid gap-2 md:grid-cols-[1fr_1fr_2fr_1fr_auto]">
          <select value={social.icon || social.label} onChange={(e)=>setFooter({socials:footer.socials.map((x,j)=>j===i?{...x,icon:e.target.value,label:x.label||e.target.value}:x)})} className="h-9 rounded-lg border px-2 text-sm">
            {["Facebook","Instagram","YouTube","Telegram","WhatsApp","X / Twitter"].map((name)=><option key={name}>{name}</option>)}
          </select>
          <Input value={social.label} placeholder="Label" onChange={(e)=>setFooter({socials:footer.socials.map((x,j)=>j===i?{...x,label:e.target.value}:x)})}/>
          <Input value={social.url} placeholder="Profile URL" onChange={(e)=>setFooter({socials:footer.socials.map((x,j)=>j===i?{...x,url:e.target.value}:x)})}/>
          <Input value={social.icon_url || ""} placeholder="Custom icon URL" onChange={(e)=>setFooter({socials:footer.socials.map((x,j)=>j===i?{...x,icon_url:e.target.value}:x)})}/>
          <UploadButton accept="image/*" label="Upload icon" onUploaded={(f)=>setFooter({socials:footer.socials.map((x,j)=>j===i?{...x,icon_url:f.url}:x)})}/>
          <button className="text-rose-600" onClick={()=>setFooter({socials:footer.socials.filter((_,j)=>j!==i)})}><Trash2 className="size-4"/></button>
        </div>)}
        <Button type="button" size="sm" variant="outline" onClick={()=>setFooter({socials:[...footer.socials,{label:"",url:"",icon:"",icon_url:""}]})}><Plus className="size-4"/> Add social</Button>
        <Textarea value={footer.highlights.join("\n")} onChange={(e)=>setFooter({highlights:e.target.value.split("\n").filter(Boolean)})}/>
      </div>
      <Button onClick={()=>save.mutate(draft)}>Save Footer & 3D Glow</Button>
    </div>
  );
}

function BrandFooterAppSyncStudio() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["site-settings"],
    queryFn: () => apiGet<{
      brand_name: string;
      footer_watermark: string;
      tagline: string;
      logo_url: string;
      support_email: string;
      android_apk_url: string;
      play_store_url: string;
      motivational_quotes: string[];
      news_desk_title: string;
      news_desk_subtitle: string;
      news_desk_hero_image_url: string;
      news_desk_ticker_text: string;
      apk_download_count: number;
    }>("/site-settings"),
  });
  const [draft, setDraft] = useState<{
    brand_name: string;
    footer_watermark: string;
    tagline: string;
    logo_url: string;
    support_email: string;
    android_apk_url: string;
    play_store_url: string;
    motivational_quotes: string[];
    news_desk_title: string;
    news_desk_subtitle: string;
    news_desk_hero_image_url: string;
    news_desk_ticker_text: string;
    apk_download_count: number;
  } | null>(null);
  useEffect(() => { if (data && !draft) setDraft(data); }, [data, draft]);
  const save = useMutation({
    mutationFn: (body: NonNullable<typeof draft>) => apiPut("/admin/site-settings", body),
    onSuccess: () => {
      toast.success("Brand, footer and app settings synced");
      void qc.invalidateQueries({ queryKey: ["site-settings"] });
      void qc.invalidateQueries({ queryKey: ["site"] });
    },
  });
  if (isLoading || !draft) return <PageLoader />;
  const set = (key: keyof typeof draft, value: string | string[]) => setDraft({ ...draft, [key]: value });
  return (
    <div className="space-y-5" data-testid="brand-footer-app-sync">
      <div>
        <h2 className="font-heading text-2xl font-bold">Brand, Footer & App Sync</h2>
        <p className="mt-1 text-sm text-slate-500">These values update the live web site and the Android app's remote web experience immediately.</p>
        <p className="mt-2 text-sm font-semibold text-sky-700">Total APK downloads: {data?.apk_download_count ?? 0}</p>
      </div>
      <div className={card + " grid gap-4 md:grid-cols-2"}>
        <label className="space-y-1 text-sm font-semibold">Brand name<Input value={draft.brand_name} onChange={(e)=>set("brand_name",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold">Footer watermark<Input value={draft.footer_watermark} onChange={(e)=>set("footer_watermark",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold">Tagline<Input value={draft.tagline} onChange={(e)=>set("tagline",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold">Logo URL<Input value={draft.logo_url} onChange={(e)=>set("logo_url",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold">Support email<Input value={draft.support_email} onChange={(e)=>set("support_email",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold">Android APK URL<Input value={draft.android_apk_url} onChange={(e)=>set("android_apk_url",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold md:col-span-2">Play Store URL<Input value={draft.play_store_url} onChange={(e)=>set("play_store_url",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold md:col-span-2">Motivational quotes JSON<Textarea value={JSON.stringify(draft.motivational_quotes ?? [], null, 2)} onChange={(e)=>{try{set("motivational_quotes", JSON.parse(e.target.value));}catch{}}} /></label>
        <label className="space-y-1 text-sm font-semibold md:col-span-2">News Desk title<Input value={draft.news_desk_title} onChange={(e)=>set("news_desk_title",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold md:col-span-2">News Desk subtitle<Input value={draft.news_desk_subtitle} onChange={(e)=>set("news_desk_subtitle",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold md:col-span-2">News Desk hero image URL<Input value={draft.news_desk_hero_image_url} onChange={(e)=>set("news_desk_hero_image_url",e.target.value)} /></label>
        <label className="space-y-1 text-sm font-semibold md:col-span-2">News Desk custom ticker text<Input value={draft.news_desk_ticker_text} onChange={(e)=>set("news_desk_ticker_text",e.target.value)} /></label>
      </div>
      <Button disabled={save.isPending} onClick={()=>save.mutate(draft)}>{save.isPending ? "Saving…" : "Save & Sync Web + Android"}</Button>
    </div>
  );
}

function AuthKeysStudio() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const isSuperAdmin = me?.email?.trim().toLowerCase() === "kkchy15121996@gmail.com";
  const { data: preferences } = useQuery({ queryKey: ["auth-preferences"], queryFn: () => apiGet<Record<string, boolean>>("/admin/auth-config") });
  const { data: adminSettings, isLoading: integrationsLoading } = useQuery({
    queryKey: ["admin-auth-integrations"],
    queryFn: () => apiGet<{ auth_integrations?: AdminAuthIntegrationsSettings; render_deploy_hook_configured?: boolean }>("/admin/site-settings"),
    enabled: isSuperAdmin,
  });
  const [preferenceDraft, setPreferenceDraft] = useState<Record<string, boolean> | null>(null);
  const [integrations, setIntegrations] = useState<AuthIntegrationsSettings | null>(null);
  const [renderHookInput, setRenderHookInput] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => { if (preferences) setPreferenceDraft(preferences); }, [preferences]);
  useEffect(() => {
    if (adminSettings?.auth_integrations) {
      setIntegrations(authIntegrationDraft(adminSettings.auth_integrations));
    }
  }, [adminSettings?.auth_integrations]);
  const savePreferences = useMutation({
    mutationFn: (body: Record<string, boolean>) => apiPost<Record<string, boolean>>("/admin/auth-config", body),
    onSuccess: () => { toast.success("Account preferences saved"); void qc.invalidateQueries({ queryKey: ["auth-preferences"] }); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save account preferences"),
  });
  const saveIntegrations = useMutation({
    mutationFn: (body: AuthIntegrationsSettings) => apiPut<{ auth_integrations?: AdminAuthIntegrationsSettings }>("/admin/site-settings", { auth_integrations: body }),
    onSuccess: () => {
      toast.success("Auth integrations saved");
      void qc.invalidateQueries({ queryKey: ["admin-auth-integrations"] });
      void qc.invalidateQueries({ queryKey: ["public-auth-settings"] });
      void qc.invalidateQueries({ queryKey: ["site-settings-public"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save auth integrations"),
  });
  const saveRenderHook = useMutation({
    mutationFn: (hookUrl: string) => apiPut("/admin/site-settings", { render_deploy_hook_url: hookUrl }),
    onSuccess: () => {
      setRenderHookInput("");
      toast.success("Render deploy hook saved securely");
      void qc.invalidateQueries({ queryKey: ["admin-auth-integrations"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save Render deploy hook"),
  });
  const clearRenderHook = useMutation({
    mutationFn: () => apiPut("/admin/site-settings", { render_deploy_hook_url: "" }),
    onSuccess: () => {
      toast.success("Render deploy hook removed");
      void qc.invalidateQueries({ queryKey: ["admin-auth-integrations"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not remove Render deploy hook"),
  });
  const deployBackend = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>("/admin/render-deploy"),
    onSuccess: () => {
      toast.success("Render deployment triggered");
      window.setTimeout(() => void qc.invalidateQueries({ queryKey: ["admin", "server-status"] }), 3000);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not trigger Render deployment"),
  });
  if (!preferenceDraft || (isSuperAdmin && (integrationsLoading || !integrations))) return <PageLoader />;
  const setIntegration = <K extends keyof AuthIntegrationsSettings>(key: K, value: AuthIntegrationsSettings[K]) => {
    setIntegrations(current => current ? { ...current, [key]: value } : current);
  };
  const integration = integrations;
  const input = "h-10 w-full rounded-lg border bg-white px-3 text-sm";
  const secretField = (key: "google_client_secret" | "whatsapp_api_key" | "sms_api_key" | "smtp_pass" | "resend_api_key", label: string, configured?: boolean) => (
    <label className="block text-xs font-bold">{label}
      <Input type="password" autoComplete="new-password" value={integration?.[key] || ""} onChange={event=>setIntegration(key,event.target.value)} placeholder={configured ? "Saved — leave blank to keep current" : "Enter secret"} />
      <span className="mt-1 block font-normal text-slate-500">{configured ? "A value is stored securely; blank input preserves it." : "Not configured."}</span>
    </label>
  );
  return (
    <div className="space-y-5" data-testid="auth-keys-studio">
      {isSuperAdmin && integration && <>
        <div className={card + " space-y-4"} data-testid="render-deploy-control">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 font-heading text-xl"><Server className="size-5 text-sky-700"/>Render Deploy Hook</h3>
              <p className="mt-1 text-xs text-slate-500">Configure or trigger the saved Render deploy hook. Server heartbeat and wake/sync controls are in the Admin overview.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => deployBackend.mutate()} disabled={!adminSettings?.render_deploy_hook_configured || deployBackend.isPending}>
              {deployBackend.isPending ? <Loader2 className="mr-2 size-4 animate-spin"/> : <Rocket className="mr-2 size-4"/>}
              {deployBackend.isPending ? "Triggering Deploy..." : "Deploy Backend Live Now"}
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <Input type="password" autoComplete="new-password" value={renderHookInput} onChange={event => setRenderHookInput(event.target.value)} placeholder={adminSettings?.render_deploy_hook_configured ? "Hook saved securely — paste a replacement to rotate" : "https://api.render.com/deploy/srv-...?key=..."} aria-label="Render deploy hook URL"/>
            <Button type="button" variant="outline" disabled={!renderHookInput.trim() || saveRenderHook.isPending} onClick={() => saveRenderHook.mutate(renderHookInput)}>
              {saveRenderHook.isPending ? "Saving..." : "Save Deploy Hook"}
            </Button>
            {adminSettings?.render_deploy_hook_configured && <Button type="button" variant="outline" disabled={clearRenderHook.isPending} onClick={() => clearRenderHook.mutate()}>
              {clearRenderHook.isPending ? "Removing..." : "Clear Saved Hook"}
            </Button>}
          </div>
          {adminSettings?.render_deploy_hook_configured && <p className="text-xs text-emerald-700">A deploy hook is configured. Its URL is never returned to the browser.</p>}
        </div>
        <div className={card + " space-y-4"}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="font-heading text-xl">Google OAuth &amp; OTP Live Keys</h3><p className="mt-1 text-xs text-slate-500">Keys are stored server-side. Public site settings expose only the Google Client ID and non-secret toggles.</p></div>
            <Button type="button" variant="outline" onClick={()=>setHelpOpen(true)}>How to Get Google Client ID & OTP Keys (?)</Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold">Environment mode<select className={`mt-1 ${input}`} value={integration.mode} disabled={Boolean(adminSettings?.auth_integrations?.production_mode_locked)} onChange={event=>setIntegration("mode",event.target.value as AuthIntegrationsSettings["mode"])}><option value="test">Test / Sandbox Mode</option><option value="live">Live Production Mode</option></select></label>
            <label className="text-xs font-bold">Primary OTP provider<select className={`mt-1 ${input}`} value={integration.otp_provider} onChange={event=>setIntegration("otp_provider",event.target.value as AuthIntegrationsSettings["otp_provider"])}>{["MSG91","Fast2SMS","Twilio","Meta WhatsApp Cloud","Demo/Test OTP"].map(provider=><option key={provider} value={provider}>{provider}</option>)}</select></label>
          </div>
          {adminSettings?.auth_integrations?.production_mode_locked && <p className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">This deployment enforces Live mode. Sandbox OTP previews and mock Google accounts are restricted to non-production environments.</p>}
        </div>

        <div className={card + " grid gap-3 md:grid-cols-2"}>
          <div className="md:col-span-2"><h3 className="font-heading text-lg">Google OAuth Login</h3><p className="mt-1 text-xs text-slate-500">The Client ID is published safely at runtime. The client secret remains backend-only.</p></div>
          <label className="flex items-center gap-2 text-sm font-semibold md:col-span-2"><input type="checkbox" checked={integration.google_login_enabled} onChange={event=>setIntegration("google_login_enabled",event.target.checked)}/> Enable Continue with Google</label>
          <label className="block text-xs font-bold md:col-span-2">Google Client ID<Input value={integration.google_client_id} onChange={event=>setIntegration("google_client_id",event.target.value)} placeholder="xxxx.apps.googleusercontent.com"/></label>
          {secretField("google_client_secret","Google Client Secret",adminSettings?.auth_integrations?.google_client_secret_configured)}
        </div>

        <div className={card + " space-y-3"}>
          <div><h3 className="font-heading text-lg">SMS & WhatsApp OTP</h3><p className="mt-1 text-xs text-slate-500">Configure delivery credentials, then enable only the channels supported by the selected provider.</p></div>
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={integration.sms_otp_enabled} onChange={event=>setIntegration("sms_otp_enabled",event.target.checked)}/> Enable SMS OTP</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={integration.whatsapp_otp_enabled} onChange={event=>setIntegration("whatsapp_otp_enabled",event.target.checked)}/> Enable WhatsApp OTP</label>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {secretField("sms_api_key","SMS API Key / Twilio Auth Token",adminSettings?.auth_integrations?.sms_api_key_configured)}
            <label className="block text-xs font-bold">SMS Sender ID<Input value={integration.sms_sender_id} onChange={event=>setIntegration("sms_sender_id",event.target.value)} placeholder="Approved sender ID or Twilio number"/></label>
            <label className="block text-xs font-bold">DLT / MSG91 Template ID<Input value={integration.dlt_template_id} onChange={event=>setIntegration("dlt_template_id",event.target.value)} placeholder="Provider template ID"/></label>
            <label className="block text-xs font-bold">Twilio Account SID<Input value={integration.twilio_account_sid} onChange={event=>setIntegration("twilio_account_sid",event.target.value)} placeholder="AC… (required for Twilio)"/></label>
            <label className="block text-xs font-bold">WhatsApp delivery provider<select className={`mt-1 ${input}`} value={integration.whatsapp_provider} onChange={event=>setIntegration("whatsapp_provider",event.target.value as AuthIntegrationsSettings["whatsapp_provider"])}><option value="Meta WhatsApp Cloud">Meta WhatsApp Cloud</option><option value="Twilio">Twilio</option></select></label>
            {secretField("whatsapp_api_key","WhatsApp Access Token / Twilio Auth Token",adminSettings?.auth_integrations?.whatsapp_api_key_configured)}
            <label className="block text-xs font-bold">WhatsApp Template Name / ID<Input value={integration.whatsapp_template_id} onChange={event=>setIntegration("whatsapp_template_id",event.target.value)} placeholder="Approved OTP template"/></label>
            <label className="block text-xs font-bold">Meta Phone Number ID<Input value={integration.whatsapp_phone_number_id} onChange={event=>setIntegration("whatsapp_phone_number_id",event.target.value)} placeholder="WhatsApp Cloud API phone number ID"/></label>
            <label className="block text-xs font-bold">WhatsApp Sender Number<Input value={integration.whatsapp_sender_id} onChange={event=>setIntegration("whatsapp_sender_id",event.target.value)} placeholder="WhatsApp sender (Twilio format supported)"/></label>
          </div>
        </div>

        <div className={card + " space-y-3"}>
          <div><h3 className="font-heading text-lg">Email OTP Delivery</h3><p className="mt-1 text-xs text-slate-500">Use the selected mail transport for email verification codes.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold">Email provider<select className={`mt-1 ${input}`} value={integration.email_provider} onChange={event=>setIntegration("email_provider",event.target.value as AuthIntegrationsSettings["email_provider"])}><option>SMTP / Gmail App Password</option><option>Resend API</option></select></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={integration.email_otp_enabled} onChange={event=>setIntegration("email_otp_enabled",event.target.checked)}/> Enable Email OTP</label>
          </div>
          {integration.email_provider === "SMTP / Gmail App Password" ? <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-xs font-bold">SMTP Host<Input value={integration.smtp_host} onChange={event=>setIntegration("smtp_host",event.target.value)} placeholder="smtp.gmail.com"/></label>
            <label className="block text-xs font-bold">SMTP Port<Input type="number" min={1} max={65535} value={integration.smtp_port} onChange={event=>setIntegration("smtp_port",Number(event.target.value))}/></label>
            <label className="block text-xs font-bold">SMTP Username<Input value={integration.smtp_user} onChange={event=>setIntegration("smtp_user",event.target.value)} placeholder="you@example.com"/></label>
            {secretField("smtp_pass","SMTP / Gmail App Password",adminSettings?.auth_integrations?.smtp_pass_configured)}
            <label className="block text-xs font-bold">From Email<Input value={integration.smtp_from_email} onChange={event=>setIntegration("smtp_from_email",event.target.value)} placeholder="you@example.com"/></label>
            <label className="block text-xs font-bold">From Name<Input value={integration.smtp_from_name} onChange={event=>setIntegration("smtp_from_name",event.target.value)}/></label>
          </div> : <div className="grid gap-3 md:grid-cols-2">
            {secretField("resend_api_key","Resend API Key",adminSettings?.auth_integrations?.resend_api_key_configured)}
            <label className="block text-xs font-bold">Verified Sender Email<Input value={integration.smtp_from_email} onChange={event=>setIntegration("smtp_from_email",event.target.value)} placeholder="onboarding@yourdomain.com"/></label>
          </div>}
        </div>
        <Button disabled={saveIntegrations.isPending} onClick={()=>saveIntegrations.mutate(integration)}>{saveIntegrations.isPending?"Saving…":"Save Auth Keys Live"}</Button>
      </>}
      {!isSuperAdmin && <div className={card}><h3 className="font-heading text-lg">Super Admin only</h3><p className="mt-1 text-sm text-slate-500">Live auth integration keys can only be edited by the verified Super Admin account.</p></div>}

      <div className={card + " space-y-3"}>
        <h3 className="font-heading text-lg">Account & Welcome Preferences</h3>
        <div className="flex flex-wrap gap-5">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(preferenceDraft.email_password)} onChange={event=>setPreferenceDraft({...preferenceDraft,email_password:event.target.checked})}/> Enable email/password accounts</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(preferenceDraft.welcome_email)} onChange={event=>setPreferenceDraft({...preferenceDraft,welcome_email:event.target.checked})}/> Send Welcome Email</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(preferenceDraft.welcome_whatsapp)} onChange={event=>setPreferenceDraft({...preferenceDraft,welcome_whatsapp:event.target.checked})}/> Send WhatsApp / Exam Alert</label>
        </div>
        <Button variant="outline" disabled={savePreferences.isPending} onClick={()=>savePreferences.mutate(preferenceDraft)}>{savePreferences.isPending?"Saving…":"Save Account Preferences"}</Button>
      </div>

      {helpOpen && <div className="fixed inset-0 z-[100]">
        <button type="button" aria-label="Close auth setup guide" className="absolute inset-0 bg-slate-950/50" onClick={()=>setHelpOpen(false)}/>
        <aside role="dialog" aria-modal="true" aria-labelledby="auth-guide-title" className="absolute right-0 top-0 h-full w-full max-w-lg overflow-y-auto border-l border-slate-200 bg-white p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-widest text-sky-700">Setup guide</p><h3 id="auth-guide-title" className="mt-1 font-heading text-2xl">How to Get Google Client ID & OTP Keys</h3></div><Button type="button" variant="outline" size="icon" aria-label="Close guide" onClick={()=>setHelpOpen(false)}><X className="size-4"/></Button></div>
          <ol className="mt-6 space-y-5 text-sm leading-relaxed text-slate-700">
            <li><strong>Google OAuth:</strong> Open Google Cloud Console → APIs & Services → Credentials → Create Credentials → OAuth client ID (Web application). Add <code className="rounded bg-slate-100 px-1">https://kapaglobal.in</code> under Authorized JavaScript origins, then copy the Client ID here. Configure the OAuth consent screen and publish/allow the intended users.</li>
            <li><strong>MSG91:</strong> Create an approved Flow template and copy its Auth Key and template ID. Confirm the sender and DLT registration match the approved template.</li>
            <li><strong>Fast2SMS:</strong> Create an account API key and configure the provider’s OTP route for your verified 10-digit recipient numbers.</li>
            <li><strong>Twilio:</strong> Copy the Account SID, Auth Token, and verified SMS/WhatsApp sender. WhatsApp senders must be enabled for the Twilio account.</li>
            <li><strong>Meta WhatsApp Cloud:</strong> Copy a permanent access token and Phone Number ID from the WhatsApp app settings, then enter the approved OTP template name.</li>
            <li><strong>Email:</strong> For Gmail SMTP, use an App Password (not your account password). For Resend, create an API key and verify the sender domain before enabling Email OTP.</li>
          </ol>
          <p className="mt-6 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">Secrets are stored on the backend and are never returned by public site settings. Google’s ID-token flow verifies credentials against the configured Client ID; the client secret is retained server-side and is not sent to browsers.</p>
        </aside>
      </div>}
    </div>
  );
}

function ExamNotificationsHeroStudio() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site") });
  const [draft,setDraft]=useState<SiteSettings|null>(null);
  useEffect(()=>{if(data&&!draft)setDraft(data)},[data,draft]);
  const save=useMutation({mutationFn:(body:SiteSettings)=>apiPut<SiteSettings>("/admin/site-config",body),onSuccess:()=>{toast.success("Exam hero saved");void qc.invalidateQueries({queryKey:["site"]})}});
  if(!draft)return <PageLoader />;
  const hero=draft.exam_notifications_hero;
  const set=(patch:Partial<typeof hero>)=>setDraft({...draft,exam_notifications_hero:{...hero,...patch}});
  return (
    <div className={card+" space-y-4"} data-testid="exam-notifications-hero-studio">
      <h3 className="font-heading text-xl">Exam Notifications Hero Studio</h3>
      <div className="grid gap-3 md:grid-cols-2"><Input placeholder="Hero title" value={hero.title} onChange={(e)=>set({title:e.target.value})}/><Input placeholder="Subtitle" value={hero.subtitle} onChange={(e)=>set({subtitle:e.target.value})}/><Input className="md:col-span-2" placeholder="Watermark text" value={hero.watermark_text} onChange={(e)=>set({watermark_text:e.target.value})}/></div>
      <div className="grid gap-3 md:grid-cols-5"><label className="text-xs font-bold">Primary<Input type="color" value={hero.primary_color} onChange={(e)=>set({primary_color:e.target.value})}/></label><label className="text-xs font-bold">Secondary<Input type="color" value={hero.secondary_color} onChange={(e)=>set({secondary_color:e.target.value})}/></label><label className="text-xs font-bold">Text<Input type="color" value={hero.text_color} onChange={(e)=>set({text_color:e.target.value})}/></label><label className="text-xs font-bold">Spotlight<Input type="color" value={hero.spotlight_color} onChange={(e)=>set({spotlight_color:e.target.value})}/></label></div>
      <div className="grid gap-3 md:grid-cols-3"><select value={hero.media_type} onChange={(e)=>set({media_type:e.target.value})} className="h-9 rounded-lg border px-2 text-sm"><option value="gradient">Gradient Only</option><option value="image">Image</option><option value="video">Video</option></select><Input placeholder="Media URL" value={hero.media_url} onChange={(e)=>set({media_url:e.target.value})}/><select value={hero.animation_style} onChange={(e)=>set({animation_style:e.target.value})} className="h-9 rounded-lg border px-2 text-sm"><option value="spotlight">3D Spotlight + Floating Particles</option><option value="wave">3D Wave Pulse</option><option value="parallax">Subtle Parallax Glow</option><option value="static">Static</option></select></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hero.cursor_glow_enabled} onChange={(e)=>set({cursor_glow_enabled:e.target.checked})}/> Cursor 3D glow enabled</label>
      <Button onClick={()=>save.mutate(draft)}>Save Exam Notifications Hero</Button>
    </div>
  );
}

export default function Admin() {
  const { data: me, isLoading } = useMe();
  const [activeSection, setActiveSection] = useState(() => new URLSearchParams(window.location.search).get("tab") || (new URLSearchParams(window.location.search).has("user") ? "customers" : "overview"));
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({ "group-00": true });
  const { data: adminAccess } = useQuery({ queryKey: ["admin", "access"], queryFn: () => apiGet<{ role: string; permissions: Record<string, Record<string, boolean>> }>("/admin/access"), enabled: canAccessAdmin(me) });

  const [adminSearch, setAdminSearch] = useState("");
  useEffect(() => {
    const folder = ({
      overview: "group-00", business: "group-00", radar: "group-00", customers: "group-00", gst: "group-00", "journey-crm": "group-00",
      tests: "group-01", questions: "group-01", mains: "group-01", materials: "group-01", pdf: "group-01", "nta-engine": "group-01", ca: "group-01", desks: "group-01", desk_posts: "group-01", "eligibility-rules": "group-01", "official-alerts": "group-01",
      reels: "group-02", "reel-quiz-diagnostics": "group-02", "partner-teachers": "group-02", "affiliate-studio": "group-02",
      courses: "group-03", "batch-settlements": "group-03", store: "group-03", orders: "group-03", payments: "group-03", shipping: "group-03", "offers-coins": "group-03", commerce: "group-03", "ecosystem-growth": "group-03",
      "theme-studio": "group-04", "brand-footer-app": "group-04", "brand-header": "group-04", "login-slider": "group-04", "footer-studio": "group-04", "exam-hero": "group-04", site: "group-04", "footer-ecosystem-badges": "group-04",
      roles: "group-05", "auth-keys": "group-05", account: "group-05", "site-controls": "group-05", "help-support": "group-05",
      "saas-tenants": "group-06", media: "group-06", "print-publish": "group-06",
    } as Record<string, string>)[activeSection];
    if (folder) setOpenFolders((current) => ({ ...current, [folder]: true }));
  }, [activeSection]);
  if (isLoading) return <PageLoader label="Checking admin access" />;
  if (!me) return <Navigate to="/login" replace />;
  if (!canAccessAdmin(me)) {
    return <div className={card + " text-center"} data-testid="admin-forbidden"><p className="font-heading text-xl">Admin access only.</p><p className="mt-1 text-sm text-slate-500">This account is not an admin.</p></div>;
  }
  const folders: { id: string; title: string; items: [string, string, string][] }[] = [
    { id: "group-00", title: "00 · Overview & Live Analytics", items: [["overview", "Live KPI Workspace", "overview"], ["business", "Business & Revenue Analytics", "analytics"], ["radar", "Live Geo-Radar", "customer-360"], ["customers", "Customer 360° Profiles", "customer-360"], ["journey-crm", "Visitor Journey & Departmental CRM", "customer-360"], ["gst", "GST & Invoice Settings", "gst"]] },
    { id: "group-01", title: "01 · Learning, Folders & Official Alerts", items: [["tests", "Categories, Sub-Exams & Folders", "tests"], ["questions", "Master Question Bank", "tests"], ["mains", "Mains Questions", "mains-material"], ["materials", "Study Materials", "mains-material"], ["pdf", "PDF / Web / Screenshot / Bulk Builder", "pdf-converter"], ["nta-engine", "CBT Templates, Timers & Rules", "tests"], ["ca", "Current Affairs", "current-affairs"], ["desks", "Exam Notification Desks", "exam-notifications"], ["desk_posts", "Exam Notification Posts", "exam-notifications"], ["eligibility-rules", "Eligibility Rules", "exam-notifications"], ["official-alerts", "Official Auto-Sync Alerts", "tests"]] },
    { id: "group-02", title: "02 · Reels, Partners & Affiliate Studio", items: [["reels", "Reels, Approvals & Channel Sync", "tests"], ["reel-quiz-diagnostics", "Quiz Health & Attempts", "tests"], ["partner-teachers", "Partner Accounts & Reels Review", "tests"], ["affiliate-studio", "Affiliate, Seller Sync & Settlement Studio", "partners"]] },
    { id: "group-03", title: "03 · Offers, Marketplace & Payouts", items: [["courses", "Courses & Subscriptions", "courses"], ["batch-settlements", "Teacher Course Sales & Settlements", "courses"], ["store", "Products & Store", "store"], ["orders", "Orders & Invoices", "orders"], ["payments", "Payment Gateway", "keys"], ["shipping", "Shipping & Delivery", "shipping"], ["offers-coins", "Offers, Coin Economy & Commissions", "offers-coins"], ["commerce", "Partner Pitches, Store Sync & Attribution", "offers-coins"], ["ecosystem-growth", "Booksdom & KapaMart Growth / Franchise Hub", "saas"]] },
    { id: "group-04", title: "04 · Branding, Appearance & Page Studio", items: [["theme-studio", "UI & Theme Studio", "theme"], ["footer-ecosystem-badges", "01. Branding & Promotional Showcase", "theme"], ["brand-footer-app", "Brand, Footer & App Sync", "theme"], ["brand-header", "Brand & 3D Header Studio", "theme"], ["login-slider", "Login Slider & Showcase", "theme"], ["footer-studio", "Footer & 3D Glow", "theme"], ["exam-hero", "Exam Notifications Hero", "theme"], ["site", "Theme & Page Builder", "theme"]] },
    { id: "group-05", title: "05 · Admin, Security & Access Controls", items: [["roles", "Staff Roles & Access", "roles"], ["auth-keys", "Auth & Messaging Keys", "keys"], ["site-controls", "Dynamic Buttons & Partner Portal Permissions", "theme"], ["help-support", "Help, Visual Guides, Tickets & Callbacks", "roles"], ["account", "Admin Password", "account"]] },
    { id: "group-06", title: "06 · Print & Publish, Tenants & Media", items: [["print-publish", "Print & Publish POD Studio", "theme"], ["saas-tenants", "Client Approvals & Domains", "saas"], ["media", "Media Library", "media"]] },
  ];

  const canView = (module: string) => isControlPanelUser(me) || (module === "saas" ? me.email.toLowerCase() === "kkchy15121996@gmail.com" : me.role === "admin" || Boolean(adminAccess?.permissions?.[module]?.can_view || (module === "keys" && adminAccess?.permissions?.keys?.can_manage_keys)));

  const mappings = [
    ...folders.flatMap((folder) => folder.items.map(([id, label]) => ({ id, section: id, label, target: `/admin?tab=${id}` }))),
    ...SITE_UI_CONTROLS.map((control) => ({ id: `ui-control-${control.key}`, section: "site-controls", label: `${control.label} visibility and name`, target: `/admin?tab=site-controls · ${control.area}` })),
    ...PORTAL_ACL_ROLES.flatMap((role) => PORTAL_ACL_MODULES.map((module) => ({ id: `portal-acl-${role.key}-${module.key}`, section: "site-controls", label: `${role.label} access: ${module.label}`, target: "/admin?tab=site-controls" }))),
    { id: "affiliate-hub", section: "affiliate-studio", label: "Marketplace Offers / Affiliate Hub", target: "/offers · /affiliate · /partner" },
  ].filter((item, index, all) => all.findIndex((candidate) => candidate.id === item.id) === index);
  const mappingMatches = adminSearch.trim() ? mappings.filter((item) => `${item.label} ${item.id} ${item.target}`.toLowerCase().includes(adminSearch.trim().toLowerCase())).slice(0, 8) : [];

  return (
    <div className="w-full min-w-0 max-w-full space-y-6 overflow-x-hidden" data-testid="admin-page">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Control Panel</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight">Admin</h1>
        <p className="text-sm text-slate-500">Everything here goes live on the site instantly.</p>
      </div>
      <ServerHeartbeatStudio />
      <div className="sticky top-16 z-40 min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-md backdrop-blur-xl" data-testid="admin-live-mapping-bar">
        <label className="flex items-center gap-2"><Search className="size-5 text-indigo-600"/><input value={adminSearch} onChange={(event) => setAdminSearch(event.target.value)} placeholder="🔍 Search site areas and jump to their Admin mapping…" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"/></label>
        {mappingMatches.length > 0 && <div className="mt-2 grid gap-1 border-t pt-2 sm:grid-cols-2">{mappingMatches.map((item) => <button key={item.id} type="button" onClick={() => { setActiveSection(item.section); setAdminSearch(""); window.setTimeout(() => (document.getElementById(item.id) ?? document.getElementById(`admin-content-${item.section}`))?.scrollIntoView({ behavior: "smooth", block: "center" }), 250); }} className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-indigo-50"><span className="font-bold">{item.label}</span><span className="text-slate-500">{item.target}</span></button>)}</div>}
      </div>
      <Tabs value={activeSection} onValueChange={setActiveSection} orientation="vertical">
        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[270px_minmax(0,1fr)]">
          <TabsList className="flex h-auto w-full min-w-0 flex-col items-stretch justify-start gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:sticky lg:top-4" data-testid="admin-control-sidebar">
            {folders.map((folder) => {
              const items = folder.items.filter(([id, , module]) => canView(module) && (id !== "ecosystem-growth" || me.email.toLowerCase() === "kkchy15121996@gmail.com"));
              if (!items.length && me.role !== "admin") return null;
              const expanded = Boolean(openFolders[folder.id]);
              const colors: Record<string, string> = {
                "group-00": "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100",
                "group-01": "border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100",
                "group-02": "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-900 hover:bg-fuchsia-100",
                "group-03": "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100",
                "group-04": "border-violet-200 bg-violet-50 text-violet-900 hover:bg-violet-100",
                "group-05": "border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100",
                "group-06": "border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100",
              };
              const folderColor = folder.id === "group-00" ? "text-emerald-600" : folder.id === "group-01" ? "text-sky-600" : folder.id === "group-02" ? "text-fuchsia-600" : folder.id === "group-03" ? "text-amber-600" : folder.id === "group-04" ? "text-violet-600" : folder.id === "group-05" ? "text-rose-600" : "text-slate-600";
              return <section key={folder.id} className={`overflow-hidden rounded-xl border ${colors[folder.id].split(" ").slice(0, 1).join(" ")}`}>
                <button type="button" onClick={() => setOpenFolders({ ...openFolders, [folder.id]: !expanded })} className={`flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-bold ${colors[folder.id]}`}>
                  {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}<Folder className={`size-4 ${folderColor}`} /><span>{folder.title}</span>
                </button>
                {expanded && <div className="space-y-1 p-1.5">{items.map(([value, label]) => <TabsTrigger key={value} value={value} data-testid={`admin-tab-${value}`} className="w-full justify-start rounded-lg px-3 py-2 text-left text-xs data-[state=active]:bg-sky-50 data-[state=active]:text-sky-800">{label}</TabsTrigger>)}</div>}
              </section>;
            })}
          </TabsList>
          <div id={`admin-content-${activeSection}`} className="min-w-0 max-w-full overflow-x-hidden">
        <TabsContent value="overview" className="mt-6"><Overview /></TabsContent>
        <TabsContent value="business" className="mt-6"><BusinessAnalytics /></TabsContent>
        <TabsContent value="radar" className="mt-6"><Customer360 liveOnly /></TabsContent>
        <TabsContent value="customers" className="mt-6"><Customer360 /></TabsContent>
        <TabsContent value="journey-crm" className="mt-6">{me.email.toLowerCase() === "kkchy15121996@gmail.com" ? <VisitorJourneyCommandCenter /> : <div className={card + " text-sm text-slate-500"}>Super Admin access is required for journey and CRM data.</div>}</TabsContent>
        <TabsContent value="gst" className="mt-6"><div className="space-y-5"><GstInvoiceStudio /><AdminTaxFilingCenter /><AdminTrustCenter /></div></TabsContent>
        <TabsContent value="help-support" className="mt-6"><HelpSupportStudio /></TabsContent>
        <TabsContent value="roles" className="mt-6"><StaffRolesManager /></TabsContent>
        <TabsContent value="theme-studio" className="mt-6"><AdminActionGate module="theme" action="can_edit"><ThemeStudio /></AdminActionGate></TabsContent>
        <TabsContent value="footer-ecosystem-badges" className="mt-6">{me.email.toLowerCase() === "kkchy15121996@gmail.com" ? <FooterEcosystemBadgeStudio /> : <div className={card + " text-sm text-slate-500"}>Super Admin access is required to edit public footer badges and promotional links.</div>}</TabsContent>
        <TabsContent value="brand-footer-app" className="mt-6"><AdminActionGate module="theme" action="can_edit"><BrandFooterAppSyncStudio /></AdminActionGate></TabsContent>
        <TabsContent value="brand-header" className="mt-6"><AdminActionGate module="theme" action="can_edit"><BrandHeaderStudio /></AdminActionGate></TabsContent>
        <TabsContent value="login-slider" className="mt-6"><AdminActionGate module="theme" action="can_edit"><LoginSliderStudio /></AdminActionGate></TabsContent>
        <TabsContent value="footer-studio" className="mt-6"><AdminActionGate module="theme" action="can_edit"><FooterStudio /></AdminActionGate></TabsContent>
        <TabsContent value="exam-hero" className="mt-6"><AdminActionGate module="theme" action="can_edit"><ExamNotificationsHeroStudio /></AdminActionGate></TabsContent>
        <TabsContent value="auth-keys" className="mt-6"><AdminActionGate module="keys" action="can_manage_keys"><AuthKeysStudio /></AdminActionGate></TabsContent>
        <TabsContent value="site-controls" className="mt-6"><AdminActionGate module="theme" action="can_edit"><SiteControlStudio /></AdminActionGate></TabsContent>
        <TabsContent value="site" className="mt-6"><AdminActionGate module="theme" action="can_edit"><SiteEditor /></AdminActionGate></TabsContent>
        <TabsContent value="pdf" className="mt-6"><AdminActionGate module="pdf-converter" action="can_create"><PdfImporter /></AdminActionGate></TabsContent>
        <TabsContent value="ca" className="mt-6"><CrudSection collection="current_affairs" title="Current Affairs" fields={CA_FIELDS} rowActions={(r) => <><LiveUpdatesButton id={r.id} /><CoverButton id={r.id} hasImage={(r.media as { kind: string }[]).some((m) => m.kind === "image")} /></>} display={(r) => ({ primary: String(r.title), secondary: `${r.date} · ${r.section ?? ""} · ${r.priority} · ${(r.media as unknown[]).length} media` })} /></TabsContent>
        <TabsContent value="questions" className="mt-6"><CrudSection collection="questions" title="Questions" fields={Q_FIELDS} display={(r) => ({ primary: String(r.question_text), secondary: `${r.id} · ${r.kind} · ${r.subject} · ${r.year ?? ""} · ans ${r.answer_key}` })} /></TabsContent>
        <TabsContent value="tests" className="mt-6"><div className="space-y-6"><ExamCatalogManager /><CrudSection collection="tests" title="Test Series & Questions" fields={TEST_FIELDS} display={(r) => ({ primary: String(r.title), secondary: `${(r.question_ids as string[]).length} Qs · ${r.duration_mins} min · ${r.exam_category ?? "UPSC CSE"} · ${r.kind}` })} /></div></TabsContent>
        <TabsContent value="nta-engine" className="mt-6"><div className="space-y-6"><TestEngineStudio /><ExamEngineRulesEditor /><TestCutoffEditor /></div></TabsContent>
        <TabsContent value="reels" className="mt-6"><ReelsPartnerAdmin /><YoutubeReelImporter endpoint="/admin/reels/import-youtube" adminMode onImported={()=>window.location.reload()} /></TabsContent>
        <TabsContent value="reel-quiz-diagnostics" className="mt-6"><AdminReelsAnalytics /></TabsContent>
        <TabsContent value="partner-teachers" className="mt-6"><ReelsPartnerAdmin /></TabsContent>
        <TabsContent value="affiliate-studio" className="mt-6"><MarketplaceAffiliateStudio /></TabsContent>
        <TabsContent value="saas-tenants" className="mt-6"><SaasTenantAdmin /></TabsContent>
        <TabsContent value="offers-coins" className="mt-6"><AdminCoins /></TabsContent>
        <TabsContent value="commerce" className="mt-6"><AdminCommerce /></TabsContent>
        <TabsContent value="ecosystem-growth" className="mt-6">{me.email.toLowerCase() === "kkchy15121996@gmail.com" ? <EcosystemHubAdmin /> : <div className={card + " text-sm text-slate-500"}>Super Admin access is required for ecosystem hub settings and lead records.</div>}</TabsContent>
        <TabsContent value="official-alerts" className="mt-6"><OfficialAlertsAdmin /></TabsContent>
        <TabsContent value="mains" className="mt-6"><CrudSection collection="mains_questions" title="Mains Questions" fields={MAINS_FIELDS} display={(r) => ({ primary: String(r.question_text), secondary: `${r.date} · ${r.paper} · ${r.marks} marks` })} /></TabsContent>
        <TabsContent value="materials" className="mt-6"><CrudSection collection="materials" title="Study Material" fields={MAT_FIELDS} display={(r) => ({ primary: String(r.title), secondary: `${r.kind} · ${r.subject}` })}
          preview={(r) => (r.url ? <MediaView item={{ kind: String(r.kind) === "article" ? "pdf" : String(r.kind), url: String(r.url), caption: "" }} /> : <span className="text-xs text-slate-400">Preview appears after you add a file or link</span>)} /></TabsContent>
        <TabsContent value="desks" className="mt-6"><CrudSection collection="boards" title="Desks (duplicable sections)" fields={BOARD_FIELDS} rowActions={(r) => <DuplicateBoardButton id={r.id} />} display={(r) => ({ primary: String(r.name), secondary: `/desk/${r.slug} · ${(r.categories as string[]).length} boxes · ${r.show_in_nav ? "in menu" : "hidden"}` })} /></TabsContent>
        <TabsContent value="desk_posts" className="mt-6"><DeskPostsTab /></TabsContent>
        <TabsContent value="eligibility-rules" className="mt-6"><AdminActionGate module="exam-notifications" action="can_edit"><ExamEligibilityRulesAdmin /></AdminActionGate></TabsContent>
        <TabsContent value="courses" className="mt-6"><PaymentStatus /><CrudSection collection="courses" title="Courses & Subscriptions" fields={COURSE_FIELDS} display={(r) => ({ primary: String(r.title), secondary: `${r.kind} · ₹${r.price}${r.period ?? ""} · ${r.published ? "published" : "draft"}` })} /></TabsContent>
        <TabsContent value="batch-settlements" className="mt-6"><AdminBatchStudio /></TabsContent>
        <TabsContent value="store" className="mt-6"><CrudSection collection="products" title="Store products (delivered)" fields={PRODUCT_FIELDS} display={(r) => ({ primary: String(r.title), secondary: `${r.kind} · ₹${r.price} · ${r.weight_grams} g · ${r.published ? "published" : "draft"}` })} /></TabsContent>
        <TabsContent value="orders" className="mt-6"><OrdersAdmin /></TabsContent>
        <TabsContent value="payments" className="mt-6"><PaymentSettingsPanel /></TabsContent>
        <TabsContent value="shipping" className="mt-6"><AdminActionGate module="shipping" action="can_edit"><ShippingSettingsPanel /></AdminActionGate></TabsContent>
        <TabsContent value="media" className="mt-6"><MediaLibrary /></TabsContent>
        <TabsContent value="print-publish" className="mt-6"><PrintPublishStudio /></TabsContent>
        <TabsContent value="account" className="mt-6">
          <div className={card + " max-w-md"} data-testid="admin-password-section">
            <p className="font-heading text-xl">Change admin password</p>
            <p className="mb-4 mt-1 text-sm text-slate-500" data-testid="admin-account-email">Signed in as {me.email}. Other devices will be logged out.</p>
            <ChangePasswordForm />
          </div>
        </TabsContent>
        <SectionGuideDock sectionKey={activeSection} editable={me.email.toLowerCase()==="kkchy15121996@gmail.com"}/>
          </div>
        </div>
      </Tabs>
    </div>
  );
}
