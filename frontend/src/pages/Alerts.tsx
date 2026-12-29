import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BellRing, Check, Mail, ShieldCheck, Smartphone, Star } from "lucide-react";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import type { AlertPrefs } from "@/lib/types";
import { errDetail } from "@/lib/checkout";
import { useMe } from "@/hooks/useMe";
import { useAlertFeed, useAlertPrefs } from "@/hooks/useAccess";
import { PageLoader } from "@/components/AppShell";
import { Input } from "@/components/ui/input";

interface OfficialAlert {
  id: string; title: string; conducting_body: string; alert_type: string;
  release_date: string; apply_start_date: string; apply_last_date: string; exam_date: string;
  official_notice_url: string; source_portal_url: string; matched_exam_id: string;
  is_verified: boolean; synced_at: string;
}

function useSavePrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { exams: string[]; email_alerts: boolean }) => apiPut<AlertPrefs>("/alerts/prefs", body),
    onSuccess: (d) => { qc.setQueryData(["alerts", "prefs"], d); void qc.invalidateQueries({ queryKey: ["alerts", "feed"] }); },
    onError: (e) => toast.error(errDetail(e, "Could not save")),
  });
}

/** Follow / unfollow one exam (used on notification pages). */
export function FollowButton({ exam }: { exam: string }) {
  const { data: me } = useMe();
  const { data: prefs } = useAlertPrefs();
  const save = useSavePrefs();
  if (!me) return <Link to="/login" className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800" data-testid="follow-exam-login"><Star className="size-3.5" /> Sign in to follow {exam}</Link>;
  if (!prefs) return null;
  const on = prefs.exams.includes(exam);
  return (
    <button data-testid="follow-exam-button" disabled={save.isPending}
      onClick={() => save.mutate({ exams: on ? prefs.exams.filter((e) => e !== exam) : [...prefs.exams, exam], email_alerts: prefs.email_alerts }, { onSuccess: () => toast.success(on ? `Unfollowed ${exam}` : `Following ${exam} — new notices show first`) })}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${on ? "bg-amber-400 text-slate-900" : "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"}`}>
      <Star className={`size-3.5 ${on ? "fill-slate-900" : ""}`} /> {on ? `Following ${exam}` : `Follow ${exam} alerts`}
    </button>
  );
}

function PhoneVerify({ prefs }: { prefs: AlertPrefs }) {
  const qc = useQueryClient();
  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState(false);
  const send = useMutation({ mutationFn: () => apiPost("/alerts/phone/otp", { mobile }), onSuccess: () => { setSent(true); toast.success("OTP sent by SMS"); }, onError: (e) => toast.error(errDetail(e, "Could not send OTP")) });
  const verify = useMutation({
    mutationFn: () => apiPost<AlertPrefs>("/alerts/phone/verify", { mobile, otp }),
    onSuccess: (d) => { qc.setQueryData(["alerts", "prefs"], d); toast.success("Phone verified"); setSent(false); setOtp(""); },
    onError: (e) => toast.error(errDetail(e, "Invalid OTP")),
  });
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6" data-testid="phone-verify">
      <h2 className="flex items-center gap-2 font-heading text-xl font-bold"><Smartphone className="size-5 text-sky-600" /> Verify your mobile</h2>
      {prefs.phone_verified && <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700" data-testid="phone-verified"><ShieldCheck className="size-4" /> {prefs.phone} verified</p>}
      {!prefs.sms_enabled ? <p className="text-sm text-slate-500" data-testid="sms-not-configured">SMS verification will switch on once the institute connects its SMS account.</p> : (
        <div className="flex flex-wrap gap-2">
          <Input data-testid="phone-input" className="w-48" inputMode="numeric" placeholder="10-digit mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} />
          {!sent ? <button data-testid="phone-send-otp" disabled={send.isPending || mobile.length < 10} onClick={() => send.mutate()} className="rounded-full bg-sky-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Send OTP</button> : (
            <>
              <Input data-testid="otp-input" className="w-32" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} />
              <button data-testid="otp-verify" disabled={verify.isPending || otp.length !== 6} onClick={() => verify.mutate()} className="rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Verify</button>
              <button onClick={() => send.mutate()} disabled={send.isPending} className="text-xs font-semibold text-sky-700">Resend</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function Alerts() {
  const { data: prefs, isLoading } = useAlertPrefs();
  const { data: feed } = useAlertFeed();
  const save = useSavePrefs();
  const official = useQuery({ queryKey: ["official-alerts"], queryFn: () => apiGet<OfficialAlert[]>("/official-alerts") });
  const [bodyFilter, setBodyFilter] = useState("All");
  const filtered = (official.data ?? []).filter((alert) =>
    bodyFilter === "All"
    || (bodyFilter === "Railways" && alert.conducting_body === "RRB")
    || (bodyFilter === "Banking" && alert.conducting_body === "IBPS")
    || alert.conducting_body === bodyFilter,
  );
  const pinCountdown = (alert: OfficialAlert) => {
    const key = "kapaglobal-target-exams";
    let targets: { exam_id:string; exam_name:string; exam_date:string; target_date:string; category_target:string }[] = [];
    try { targets = JSON.parse(localStorage.getItem(key) || "[]"); } catch { targets = []; }
    const next = [...targets.filter((t) => t.exam_id !== alert.matched_exam_id), {
      exam_id: alert.matched_exam_id,
      exam_name: alert.title,
      exam_date: alert.exam_date,
      target_date: alert.exam_date,
      category_target: "UR",
    }];
    localStorage.setItem(key, JSON.stringify(next));
    void apiPut("/user/target-exams", { target_exams: next }).catch(() => undefined);
    toast.success("Exam countdown pinned");
  };
  if (isLoading || !prefs) return <PageLoader label="Loading your alerts" />;
  const toggle = (e: string) => save.mutate({ exams: prefs.exams.includes(e) ? prefs.exams.filter((x) => x !== e) : [...prefs.exams, e], email_alerts: prefs.email_alerts });
  return (
    <div className="space-y-6" data-testid="alerts-page">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Exam Alerts</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight">Never miss a form again.</h1>
        <p className="text-sm text-slate-500">Follow exams — their notices are highlighted first on every desk, ring the bell, and land in your inbox.</p>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="flex items-center gap-2 font-heading text-xl font-bold"><BellRing className="size-5 text-amber-500" /> Exams I follow</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {prefs.available_exams.map((e) => {
            const on = prefs.exams.includes(e);
            return <button key={e} data-testid={`alert-exam-${e.toLowerCase().replace(/[^a-z]+/g, "-")}`} onClick={() => toggle(e)}
              className={`flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold transition-all ${on ? "border-sky-600 bg-sky-600 text-white shadow-md" : "border-slate-200 bg-white text-slate-700 hover:border-sky-300"}`}>{on && <Check className="size-4" />}{e}</button>;
          })}
        </div>
        <label className="mt-5 flex items-center gap-2 text-sm">
          <input type="checkbox" data-testid="alert-email-toggle" checked={prefs.email_alerts} onChange={(e) => save.mutate({ exams: prefs.exams, email_alerts: e.target.checked })} className="size-4 accent-sky-600" />
          <Mail className="size-4 text-slate-500" /> Email me when a followed exam gets a new notification
        </label>
      </div>
      <PhoneVerify prefs={prefs} />
      <section className="rounded-2xl border border-sky-200 bg-sky-50/50 p-6" data-testid="official-alerts-feed">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[0.18em] text-sky-700">Live Official Exam & Job Alerts</p><h2 className="mt-1 font-heading text-2xl font-bold">Auto-Synced from Government Portals</h2></div><span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-700">Verified sources only</span></div>
        <div className="mt-4 flex flex-wrap gap-2">{["All","SSC","NTA","UPSC","Railways","Banking","CBSE"].map((body)=><button key={body} onClick={()=>setBodyFilter(body)} className={`rounded-full px-3 py-1 text-xs font-bold ${bodyFilter===body?"bg-sky-600 text-white":"bg-white border"}`}>{body}</button>)}</div>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {filtered.map((alert)=><article key={alert.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-black text-emerald-800">Official: {alert.conducting_body}</span><span className="rounded-full bg-sky-100 px-2 py-1 text-[10px] font-black text-sky-800">{alert.alert_type}</span><span className="text-[10px] text-slate-500">Synced {new Date(alert.synced_at).toLocaleString("en-IN")}</span></div>
            <h3 className="mt-3 font-heading text-lg font-bold">{alert.title}</h3>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4"><span className="rounded-lg bg-slate-50 p-2"><b>Notification:</b><br/>{alert.release_date || "—"}</span><span className="rounded-lg bg-slate-50 p-2"><b>Apply Start:</b><br/>{alert.apply_start_date || "—"}</span><span className="rounded-lg bg-slate-50 p-2"><b>Last Date:</b><br/>{alert.apply_last_date || "—"}</span><span className="rounded-lg bg-slate-50 p-2"><b>Exam Date:</b><br/>{alert.exam_date || "—"}</span></div>
            {alert.matched_exam_id && alert.exam_date && <button onClick={()=>pinCountdown(alert)} className="mt-3 rounded-full bg-indigo-600 px-4 py-2 text-xs font-bold text-white">Pin Exam Countdown</button>}
            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs"><span>Official Notice Preview / Document Box</span><a href={alert.official_notice_url} target="_blank" rel="noreferrer" className="font-black text-sky-700 underline">View Original Official Notice / PDF on {alert.conducting_body} ↗</a></div>
          </article>)}
          {!filtered.length && <p className="col-span-full rounded-2xl border border-dashed p-8 text-center text-sm text-slate-500">No verified official alerts have synced yet. The 5-minute engine is checking whitelisted government portals.</p>}
        </div>
      </section>
      <div className="rounded-2xl border border-slate-200 bg-white p-6" data-testid="alert-feed">
        <h2 className="font-heading text-xl font-bold">Latest for you {feed?.unread ? <span className="ml-2 rounded-full bg-rose-600 px-2 py-0.5 text-xs text-white">{feed.unread} new</span> : null}</h2>
        <ul className="mt-3 divide-y">
          {feed?.items.map((a) => (
            <li key={a.post.id}><Link to={`/desk/${a.board_slug}/${a.post.slug || a.post.id}`} className="flex items-center gap-3 py-3 hover:bg-slate-50">
              <span className="rounded bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700">{a.post.org}</span>
              <span className="flex-1 text-sm font-medium">{a.post.title}</span>{a.unread && <span className="size-2 rounded-full bg-rose-600" />}</Link></li>
          ))}
          {!feed?.items.length && <li className="py-6 text-center text-sm text-slate-500">Pick an exam above to start your feed.</li>}
        </ul>
      </div>
    </div>
  );
}
