import { useMe } from "@/hooks/useMe";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowUpRight, Loader2, Sparkles } from "lucide-react";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import type { MainsAnswerOut, MainsQuestion } from "@/lib/types";
import { PageLoader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useLang, withLang } from "@/lib/lang";

const CRITERIA_HI: Record<string, string> = {
  "Hook & Intro": "आकर्षक भूमिका", "Core Thesis & Direct Answer": "मूल तर्क एवं सीधा उत्तर",
  "Institutional & Constitutional Backing": "संस्थागत एवं संवैधानिक आधार", "Current Affairs & Case Examples": "समसामयिकी एवं उदाहरण",
  "Structural Flow & Headings": "संरचना एवं शीर्षक", "Language & Tone": "भाषा एवं शैली", "Forward-looking Conclusion": "दूरदर्शी निष्कर्ष",
};

const SCAN_STEPS = [
  "Reading your script…",
  "Comparing against high-scoring patterns…",
  "Scoring the 7-point rubric…",
  "Drafting your upgrade plan…",
];

export default function MainsEvaluator() {
  const queryClient = useQueryClient();
  const lang = useLang();
  const hi = lang === "hi";
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [scanStep, setScanStep] = useState(0);

  const questions = useQuery({
    queryKey: ["mains", "questions", lang],
    queryFn: () => apiGet<MainsQuestion[]>(withLang("/mains/questions", lang)),
  });

  // Default to today's question (the list is date-desc, so today is first when seeded).
  useEffect(() => {
    if (questions.data && questions.data.length > 0 && selectedId === null) {
      setSelectedId(questions.data[0].id);
    }
  }, [questions.data, selectedId]);

  const { data: meUser } = useMe();
  const myAnswers = useQuery({
    queryKey: ["mains", "my-answers"],
    queryFn: () => apiGet<MainsAnswerOut[]>("/mains/my-answers"),
    retry: false,
    enabled: !!meUser,
  });

  const selected = questions.data?.find((q) => q.id === selectedId) ?? null;
  const words = answer.trim() ? answer.trim().split(/\s+/).length : 0;
  const over = selected ? words > selected.word_limit : false;

  const submit = useMutation({
    mutationFn: () => apiPost<MainsAnswerOut>(`/mains/questions/${selectedId}/submit`, { answer_text: answer, lang }),
    onSuccess: (res) => {
      toast.success(`Evaluated — band ${res.evaluation.band}/10 (${res.evaluation.band_label})`);
      queryClient.invalidateQueries({ queryKey: ["mains", "my-answers"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401) toast.error("Sign in to get your answer evaluated");
      else if (err instanceof ApiError && err.status === 402) toast.error(String((err.body as { detail?: string }).detail ?? "Daily free limit reached"), { action: { label: "See plans", onClick: () => { window.location.href = "/courses"; } } });
      else if (err instanceof ApiError && err.status === 422) toast.error(String((err.body as { detail?: string }).detail ?? "Write at least 30 words"));
      else toast.error("The evaluator is unavailable right now — try again shortly");
    },
  });

  const pending = submit.isPending;
  useEffect(() => {
    if (!pending) {
      setScanStep(0);
      return;
    }
    const id = setInterval(() => setScanStep((s) => Math.min(SCAN_STEPS.length - 1, s + 1)), 4000);
    return () => clearInterval(id);
  }, [pending]);

  return (
    <div className="space-y-8" data-testid="mains-evaluator-page">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Subjective Assessment Lab</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight text-slate-900">Write. Get x-rayed. Upgrade.</h1>
        <p className="mt-1 text-sm text-slate-500">
          A 7-point rubric scored against how high-band scripts are written — with an upgrade plan ranked by impact.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: question + answer */}
        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] sm:p-8">
            <div className="flex flex-wrap gap-2">
              {questions.data?.map((q) => (
                <button
                  key={q.id}
                  data-testid={`mains-question-select-${q.id}`}
                  onClick={() => { setSelectedId(q.id); setAnswer(""); }}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    selectedId === q.id
                      ? "border-sky-600 bg-sky-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-sky-300",
                  )}
                >
                  {q.paper} · {q.date}
                </button>
              ))}
            </div>

            {questions.isLoading && <PageLoader label="Loading the question bank" />}
            {questions.isError && (
              <p className="mt-4 text-sm text-slate-500" data-testid="mains-questions-error">
                The question bank could not load — refresh in a moment.
              </p>
            )}

            {selected && (
              <>
                <div className="mt-5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-800">{selected.paper}</span>
                  <span className="rounded-full border border-slate-200 px-2.5 py-1 text-slate-600">{selected.subject} · {selected.topic}</span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
                    {selected.marks} marks · {selected.word_limit} words
                  </span>
                </div>
                <p className="mt-4 font-heading text-xl leading-relaxed text-slate-900" data-testid="mains-question-text">
                  {selected.question_text}
                </p>

                <div className="mt-5 space-y-2">
                  <Textarea
                    data-testid="mains-answer-textarea"
                    lang={hi ? "hi" : "en"}
                    placeholder={hi ? "हिंदी में उत्तर लिखें — भूमिका, मुख्य तर्क, संवैधानिक/संस्थागत आधार, समसामयिक उदाहरण और दूरदर्शी निष्कर्ष…" : "Structure it: hook with a fact or image, thesis in the first paragraph, institutional backing (articles, committees), 1-2 current-affairs cases, and a forward-looking conclusion…"}
                    
                    className="min-h-[280px] text-[15px] leading-relaxed"
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                  />
                  <div className="flex items-center justify-between text-xs">
                    <span className={cn("font-mono", over ? "font-bold text-rose-600" : "text-slate-500")} data-testid="mains-word-count">
                      {words} / {selected.word_limit} words{over ? " — trim it, examiners penalise" : ""}
                    </span>
                    <span className="text-slate-400">Directive: {selected.directive}</span>
                  </div>
                </div>

                <Button
                  data-testid="mains-evaluate-button"
                  className="mt-4 w-full rounded-full bg-sky-600 py-3 text-base hover:bg-sky-700"
                  size="lg"
                  disabled={submit.isPending || words < 30}
                  onClick={() => submit.mutate()}
                >
                  {submit.isPending ? (
                    <><Loader2 className="size-5 animate-spin" /> Evaluating — usually under a minute</>
                  ) : (
                    <><Sparkles className="size-5" /> {hi ? "मेरे उत्तर का मूल्यांकन करें" : "Evaluate my answer"}</>
                  )}
                </Button>
                {words < 30 && <p className="mt-2 text-center text-xs text-slate-400">{hi ? "मूल्यांकन के लिए कम से कम 30 शब्द लिखें।" : "Write at least 30 words to unlock evaluation."}</p>}
              </>
            )}
          </div>

          {/* Past answers */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8" data-testid="mains-past-answers">
            <h2 className="font-heading text-2xl text-slate-900">Your past answers</h2>
            {myAnswers.isError && <p className="mt-3 text-sm text-slate-500">Sign in to keep your evaluated scripts.</p>}
            {myAnswers.data && myAnswers.data.length === 0 && (
              <p className="mt-3 text-sm text-slate-400">No scripts yet — your first evaluation lands above.</p>
            )}
            <div className="mt-4 space-y-3">
              {myAnswers.data?.map((a) => (
                <details key={a.id} className="group rounded-xl border border-slate-200 p-4" data-testid={`mains-past-${a.id}`}>
                  <summary className="flex cursor-pointer items-center justify-between text-sm">
                    <span className="font-medium text-slate-800">
                      {a.question.paper} · {a.question.topic} · {new Date(a.submitted_at).toLocaleDateString("en-IN")}
                    </span>
                    <span className="font-mono font-bold text-sky-700">{a.evaluation.band}/10</span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">{a.evaluation.summary}</p>
                </details>
              ))}
            </div>
          </div>
        </div>

        {/* Right: evaluation result */}
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-24">
            {submit.isPending && (
              <div className="rounded-2xl border border-sky-200 bg-gradient-to-b from-[#F0F9FF] to-white p-8 text-center" data-testid="mains-scanning">
                <div className="mx-auto flex size-20 items-center justify-center rounded-full border-4 border-sky-100 border-t-sky-500">
                  <Sparkles className="size-7 text-sky-600" />
                </div>
                <p className="mt-5 font-heading text-xl text-slate-900">AI Scanning</p>
                <p className="mt-2 text-sm text-slate-500" data-testid="mains-scan-step">{SCAN_STEPS[scanStep]}</p>
                <div className="mt-6 space-y-2 text-left">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-2 animate-pulse rounded-full bg-sky-100" style={{ width: `${95 - i * 9}%` }} />
                  ))}
                </div>
              </div>
            )}

            {submit.data && !submit.isPending && (
              <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-400" data-testid="mains-evaluation-card">
                <div className="rounded-2xl border border-slate-200/90 bg-white p-6 text-center shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Projected Band</p>
                  <p className="mt-2 font-mono text-5xl font-bold tracking-tight text-sky-700" data-testid="mains-band">
                    {submit.data.evaluation.band}
                    <span className="text-xl text-slate-400">/10</span>
                  </p>
                  <span className="mt-2 inline-block rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                    {submit.data.evaluation.band_label}
                  </span>
                  <p className="mt-4 text-sm leading-relaxed text-slate-600">{submit.data.evaluation.summary}</p>
                </div>

                <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]" data-testid="mains-rubric">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">The 7-Point Rubric</p>
                  <div className="mt-4 space-y-3">
                    {submit.data.evaluation.rubric.map((r) => (
                      <div key={r.criterion}>
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium text-slate-700">{hi ? CRITERIA_HI[r.criterion] ?? r.criterion : r.criterion}</span>
                          <span className={cn("font-mono text-xs font-bold", r.score >= 7 ? "text-emerald-700" : r.score >= 5 ? "text-amber-700" : "text-rose-600")}>
                            {r.score}/{r.max}
                          </span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              r.score >= 7 ? "bg-emerald-500" : r.score >= 5 ? "bg-amber-400" : "bg-rose-400",
                            )}
                            style={{ width: `${(r.score / r.max) * 100}%` }}
                          />
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500">{r.comment}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/90 bg-white p-6" data-testid="mains-findings">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                    <AlertTriangle className="size-4 text-amber-500" /> Key findings
                  </p>
                  <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
                    {submit.data.evaluation.key_findings.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>

                <div className="rounded-2xl border border-sky-200 bg-[#F0F9FF] p-6" data-testid="mains-upgrade-plan">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">Upgrade plan — next attempt</p>
                  <div className="mt-4 space-y-3">
                    {submit.data.evaluation.upgrade_plan.map((u, i) => (
                      <div key={i} className="rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex items-center gap-2">
                          <span className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                            u.impact === "high" ? "bg-rose-100 text-rose-700" : "bg-sky-100 text-sky-700",
                          )}>
                            {u.impact} impact
                          </span>
                          <p className="text-sm font-semibold text-slate-900">{u.title}</p>
                        </div>
                        <p className="mt-1.5 text-sm text-slate-600">{u.detail}</p>
                        {u.example && (
                          <p className="mt-2 rounded-lg bg-slate-50 p-2.5 text-sm italic text-slate-700">
                            <ArrowUpRight className="mr-1 inline size-3.5 text-emerald-600" />{u.example}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {!submit.data && !submit.isPending && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center" data-testid="mains-evaluation-empty">
                <Sparkles className="mx-auto size-8 text-sky-300" />
                <p className="mt-3 font-heading text-lg text-slate-700">Your evaluation lands here.</p>
                <p className="mt-1 text-sm text-slate-500">Write your answer and submit — the rubric, findings and upgrade plan appear in about a minute.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
