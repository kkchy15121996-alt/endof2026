import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Crown, Lock, PlayCircle, Target } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import type { Course, CourseContents, Material, MyAccess } from "@/lib/types";
import { errDetail } from "@/lib/checkout";
import { useAccess } from "@/hooks/useAccess";
import { PageLoader } from "@/components/AppShell";
import { MediaView } from "@/components/Media";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

function Contents({ courseId }: { courseId: string }) {
  const [open, setOpen] = useState<Material | null>(null);
  const { data } = useQuery({ queryKey: ["course-contents", courseId], queryFn: () => apiGet<CourseContents>(`/billing/courses/${courseId}/contents`) });
  if (!data) return <p className="text-sm text-slate-400">Loading lessons…</p>;
  if (!data.materials.length && !data.tests.length) return <p className="text-sm text-slate-500">Lessons are being added — check back soon.</p>;
  return (
    <div className="space-y-2">
      {data.materials.map((m) => (
        <button key={m.id} onClick={() => !m.locked && setOpen(m)} data-testid={`lesson-${m.id}`} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-4 py-2.5 text-left text-sm hover:bg-slate-50">
          {m.locked ? <Lock className="size-4 text-slate-400" /> : <PlayCircle className="size-4 text-sky-600" />}<span className="flex-1">{m.title}</span><span className="text-xs text-slate-400">{m.kind}</span>
        </button>
      ))}
      {data.tests.map((t) => (
        <Link key={t.id} to={t.locked ? "/courses" : `/test-series/${t.id}`} data-testid={`course-test-${t.id}`} className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-2.5 text-sm hover:bg-slate-50">
          {t.locked ? <Lock className="size-4 text-slate-400" /> : <Target className="size-4 text-emerald-600" />}<span className="flex-1">{t.title}</span><span className="text-xs text-slate-400">{t.question_count} Qs · {t.duration_mins} min</span>
        </Link>
      ))}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{open?.title}</DialogTitle></DialogHeader>
          {open?.url && <MediaView item={{ kind: open.kind, url: open.url, caption: "" }} />}
          {open?.body && <p className="whitespace-pre-line text-sm text-slate-700">{open.body}</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function MyCourses() {
  const qc = useQueryClient();
  const { data: access, isLoading } = useAccess();
  const { data: courses } = useQuery({ queryKey: ["courses"], queryFn: () => apiGet<Course[]>("/courses") });
  const { data: invoices = [] } = useQuery({ queryKey: ["billing", "my-invoices"], queryFn: () => apiGet<{ order_id: string; invoice_number: string; item_name: string; amount: number; paid_at?: string }[]>("/billing/my-invoices") });
  const cancel = useMutation({
    mutationFn: (id: string) => apiPost<MyAccess>(`/billing/subscriptions/${id}/cancel`),
    onSuccess: () => { toast.success("Subscription cancelled — access stays until the paid period ends"); void qc.invalidateQueries({ queryKey: ["billing"] }); },
    onError: (e) => toast.error(errDetail(e)),
  });
  if (isLoading || !access) return <PageLoader label="Loading your courses" />;
  const owned = (courses ?? []).filter((c) => access.course_ids.includes(c.id));
  return (
    <div className="space-y-6" data-testid="my-courses-page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">My Courses</p><h1 className="mt-2 font-heading text-4xl tracking-tight">Your learning library.</h1></div>
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm" data-testid="ai-usage">
          {access.premium ? <span className="flex items-center gap-1.5 font-bold text-amber-600"><Crown className="size-4" /> Premium AI — unlimited</span>
            : <span>Free AI today: {access.usage.mains_used}/{access.usage.mains_limit} evaluations · {access.usage.mentor_used}/{access.usage.mentor_limit} mentor messages</span>}
        </div>
      </div>
      {owned.length === 0 && <div className="rounded-2xl border border-dashed bg-white p-10 text-center" data-testid="my-courses-empty"><p className="text-slate-600">You haven't joined a course yet.</p><Link to="/courses" className="mt-3 inline-block rounded-full bg-sky-600 px-5 py-2 text-sm font-semibold text-white">Browse courses</Link></div>}
      {invoices.length > 0 && <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5" data-testid="course-invoices">
        <h2 className="font-heading text-xl">Purchase invoices</h2>
        {invoices.map((invoice) => <div key={invoice.order_id} className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-sm">
          <span className="min-w-[180px] flex-1">{invoice.item_name} · {invoice.invoice_number}</span><span>₹{invoice.amount.toFixed(2)}</span>
          <a className="rounded-full border border-sky-200 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50" href={`/api/billing/invoices/${encodeURIComponent(invoice.order_id)}.pdf`} target="_blank" rel="noreferrer">Download GST invoice PDF</a>
        </div>)}
      </section>}
      {owned.map((c) => {
        const ent = access.entitlements.find((e) => e.course_id === c.id);
        return (
          <section key={c.id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6" data-testid={`my-course-${c.id}`}>
            <div className="flex flex-wrap items-center gap-4">
              {c.thumbnail_url && <img src={c.thumbnail_url} alt={c.title} className="h-20 w-32 rounded-xl object-cover" />}
              <div className="flex-1"><h2 className="font-heading text-2xl font-bold">{c.title}</h2>
                <p className="text-xs text-slate-500">{ent?.kind === "subscription" ? `Monthly plan · ${ent.cancelled ? "cancelled, " : ""}access till ${ent.expires_at ? new Date(ent.expires_at).toLocaleDateString("en-IN") : "—"}` : "Lifetime access"}</p></div>
              {ent?.kind === "subscription" && !ent.cancelled && <button data-testid={`cancel-sub-${c.id}`} onClick={() => window.confirm("Cancel at the end of this billing month?") && cancel.mutate(c.id)} className="text-xs font-semibold text-rose-600">Cancel subscription</button>}
            </div>
            <Contents courseId={c.id} />
          </section>
        );
      })}
    </div>
  );
}
