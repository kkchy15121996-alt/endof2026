import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Flag, Timer } from "lucide-react";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import type { QuestionPublic, TestAttemptOut, TestDetail, TestResult } from "@/lib/types";
import { PageLoader } from "@/components/AppShell";
import { setLang, useLang, withLang } from "@/lib/lang";
import { useSite } from "@/hooks/useSite";
import { useMe } from "@/hooks/useMe";
import { testCopy } from "@/lib/testUi";
import Leaderboard from "@/components/Leaderboard";
import PostTestAnalytics from "@/components/PostTestAnalytics";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

function formatDuration(seconds: number, minuteLabel: string): string {
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  return minutes ? `${minutes} ${minuteLabel} ${remaining}s` : `${remaining}s`;
}

export default function TestTake() {
  const queryClient = useQueryClient();
  const { testId } = useParams<{ testId: string }>();
  const [searchParams] = useSearchParams();
  const attemptId = searchParams.get("attempt");
  const lang = useLang();
  const site = useSite().data;
  const { data: meUser } = useMe();
  const copy = (key: string) => testCopy(site?.test_ui_config, key);

  const detail = useQuery({
    queryKey: ["tests", testId, lang],
    queryFn: () => apiGet<TestDetail>(withLang(`/tests/${testId}`, lang)),
  });
  const previousAttempt = useQuery({
    queryKey: ["tests", testId, "attempt", attemptId],
    queryFn: () => apiGet<TestResult>(`/tests/${testId}/attempts/${attemptId}`),
    enabled: Boolean(attemptId),
    retry: false,
  });
  const previousAnalytics = useQuery({
    queryKey: ["tests", "attempt", attemptId, "analytics"],
    queryFn: () => apiGet<TestResult["analytics"]>(`/tests/attempts/${attemptId}/analytics`),
    enabled: Boolean(attemptId),
    retry: false,
  });

  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [cbtStage, setCbtStage] = useState(1);
  const [defaultLanguage, setDefaultLanguage] = useState("English");
  const [declaration, setDeclaration] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [paused, setPaused] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [sectionSeconds, setSectionSeconds] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState("PART-A");
  const [sectionCompleted, setSectionCompleted] = useState<Set<string>>(new Set());
  const [fullscreenLock, setFullscreenLock] = useState(false);
  const [fontSize, setFontSize] = useState(16);
  const [paperOpen, setPaperOpen] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const deterministicSeed = (value: string) => {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) hash = (hash ^ value.charCodeAt(i)) * 16777619;
    return Math.abs(hash >>> 0);
  };
  const seededShuffle = <T,>(items: T[], seed: string): T[] => {
    const out = [...items];
    let random = deterministicSeed(seed);
    for (let i = out.length - 1; i > 0; i--) {
      random = (random * 1664525 + 1013904223) >>> 0;
      const j = random % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const submittedRef = useRef(false);
  const questionStartedAt = useRef(Date.now());
  const questionTimes = useRef<Record<string, number>>({});
  const lastQuestionId = useRef<string | null>(null);
  const attempts = useQuery({
    queryKey: ["tests", "my-attempts"],
    queryFn: () => apiGet<TestAttemptOut[]>("/tests/my-attempts"),
    enabled: Boolean(result),
    retry: false,
  });

  const originalQuestions: QuestionPublic[] = detail.data?.questions ?? [];
  const questions: QuestionPublic[] = useMemo(() => {
    const rules = detail.data?.test;
    if (!rules) return originalQuestions;
    let out = rules.shuffle_questions ? seededShuffle(originalQuestions, `${testId}-${meUser?.id || "guest"}`) : [...originalQuestions];
    if (rules.shuffle_options) out = out.map((question) => ({ ...question, options: seededShuffle(question.options, `${testId}-${question.id}`) }));
    if (rules.shuffle_sections) {
      const sections = seededShuffle(rules.sections?.length ? rules.sections : ["PART-A","PART-B","PART-C","PART-D"], `${testId}-sections`);
      out = out.map((question, index) => ({ ...question, section: sections[index % sections.length] } as QuestionPublic));
    }
    return out;
  }, [detail.data, originalQuestions, testId, meUser?.id]);
  const answerKeyMap = useMemo(() => {
    const map: Record<string, Record<string, string>> = {};
    for (const question of questions) {
      const shuffled = question.options;
      map[question.id] = {};
      shuffled.forEach((option, index) => { map[question.id]["ABCD"[index]] = option.key; });
    }
    return map;
  }, [questions, detail.data?.test.shuffle_options, testId]);
  const originalSections = detail.data?.test.sections?.length ? detail.data.test.sections : ["PART-A","PART-B","PART-C","PART-D"];
  const sections = useMemo(() => detail.data?.test.shuffle_sections ? seededShuffle(originalSections, `${testId}-sections`) : originalSections, [detail.data?.test.shuffle_sections, originalSections, testId]);
  const sectionDuration = detail.data?.test.section_durations?.[activeSection] ?? Math.round((detail.data?.test.duration_mins ?? 60) / sections.length);
  const q = questions[current];
  const ui = site?.test_ui_config;
  const sameTestAverageSeconds = attempts.data
    ?.filter((attempt) => attempt.test_id === result?.test_id)
    .reduce((acc, attempt, _index, all) => acc + attempt.time_taken_seconds / all.length, 0);

  const submit = useMutation({
    mutationFn: () => {
      const now = Date.now();
      if (lastQuestionId.current) {
        questionTimes.current[lastQuestionId.current] = (questionTimes.current[lastQuestionId.current] || 0)
          + Math.round((now - questionStartedAt.current) / 1000);
      }
      return apiPost<TestResult>(`/tests/${testId}/submit`, {
        answers,
        time_taken_seconds: Math.max(0, (detail.data?.test.duration_mins ?? 0) * 60 - (secondsLeft ?? 0)),
        question_time_seconds: questionTimes.current,
        answer_key_map: answerKeyMap,
      });
    },
    onSuccess: (res) => {
      submittedRef.current = true;
      setResult(res);
      void queryClient.invalidateQueries({ queryKey: ["tests", "my-attempts"] });
      void queryClient.invalidateQueries({ queryKey: ["tests", "my-analytics"] });
      toast.success(`Submitted — ${res.correct} correct, ${res.wrong} wrong`);
      window.scrollTo({ top: 0 });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401) toast.error(copy("sign_in_submit"));
      else toast.error(copy("submission_error"));
    },
  });

  // Timer starts when the paper loads; auto-submits at zero.
  useEffect(() => {
    if (detail.data && secondsLeft === null && !result && !attemptId) {
      setSecondsLeft(detail.data.test.duration_mins * 60);
    }
  }, [detail.data, secondsLeft, result, attemptId]);

  useEffect(() => {
    if (!detail.data || !detail.data.test.sectional_timer_enabled) return;
    if (sectionSeconds === null) setSectionSeconds(sectionDuration * 60);
  }, [detail.data, sectionDuration, sectionSeconds]);

  useEffect(() => {
    if (sections.length && !sections.includes(activeSection)) setActiveSection(sections[0]);
  }, [sections, activeSection]);

  useEffect(() => {
    if (!detail.data?.test.sectional_timer_enabled || sectionSeconds === null || result || paused) return;
    if (sectionSeconds <= 0) {
      setSectionCompleted((items) => new Set(items).add(activeSection));
      const index = sections.indexOf(activeSection);
      if (index < sections.length - 1) {
        setActiveSection(sections[index + 1]);
        setSectionSeconds((detail.data.test.section_durations?.[sections[index + 1]] ?? Math.round(detail.data.test.duration_mins / sections.length)) * 60);
      } else submit.mutate();
      return;
    }
    const id = window.setInterval(() => setSectionSeconds((value) => value === null ? value : value - 1), 1000);
    return () => window.clearInterval(id);
  }, [sectionSeconds, activeSection, detail.data, paused, result]);

  useEffect(() => {
    const onFullscreen = () => setFullscreenLock(Boolean(detail.data?.test.enforce_fullscreen && !document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => document.removeEventListener("fullscreenchange", onFullscreen);
  }, [detail.data?.test.enforce_fullscreen]);

  const enterFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen();
      setFullscreenLock(false);
    } catch {
      setFullscreenLock(true);
    }
  };

  useEffect(() => {
    if (!detail.data?.test.enforce_fullscreen || attemptId || cbtStage !== 3) return;
    void enterFullscreen();
  }, [detail.data?.test.enforce_fullscreen, attemptId, cbtStage]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      const key = event.key.toUpperCase();
      const map: Record<string, string> = { "1": "A", "2": "B", "3": "C", "4": "D", A: "A", B: "B", C: "C", D: "D" };
      if (map[key] && q) setAnswers((items) => ({ ...items, [q.id]: map[key] }));
      if (event.key === "Enter") setCurrent((index) => Math.min(questions.length - 1, index + 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [q, questions.length]);

  useEffect(() => {
    if (!previousAttempt.data) return;
    submittedRef.current = true;
    setCbtStage(3);
    setResult({ ...previousAttempt.data, analytics: previousAnalytics.data });
  }, [previousAttempt.data, previousAnalytics.data]);

  useEffect(() => {
    if (!q) return;
    const now = Date.now();
    if (lastQuestionId.current) {
      questionTimes.current[lastQuestionId.current] = (questionTimes.current[lastQuestionId.current] || 0)
        + Math.round((now - questionStartedAt.current) / 1000);
    }
    lastQuestionId.current = q.id;
    questionStartedAt.current = now;
    setVisited((items) => items.has(q.id) ? items : new Set(items).add(q.id));
  }, [q, current]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (secondsLeft === null || result || paused) return;
    if (secondsLeft <= 0) {
      if (!submittedRef.current && !submit.isPending) submit.mutate();
      return;
    }
    const id = setInterval(() => setSecondsLeft((s) => (s === null ? s : s - 1)), 1000);
    return () => clearInterval(id);
  }, [secondsLeft, result, paused]); // eslint-disable-line react-hooks/exhaustive-deps

  const timeLabel = useMemo(() => {
    if (secondsLeft === null) return "--:--";
    const m = Math.floor(secondsLeft / 60);
    const s = secondsLeft % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }, [secondsLeft]);

  if (detail.isLoading || (attemptId && previousAttempt.isLoading)) return <PageLoader label={attemptId ? copy("loading_saved_analysis") : copy("setting_paper")} />;

  if (detail.isError || !detail.data || (attemptId && previousAttempt.isError)) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center" data-testid="test-not-found">
        <p className="font-heading text-xl">{attemptId ? copy("saved_analysis_error") : copy("test_load_error")}</p>
        <Link to="/test-series" className="mt-4 inline-block rounded-full bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-700">
          Back to Test Series
        </Link>
      </div>
    );
  }

  // ---- Result view ----
  if (result) {
    return (
      <div className="space-y-8" data-testid="test-result-view">
        <PostTestAnalytics result={result} />
        <div className="rounded-2xl border border-slate-200/90 bg-white p-8 text-center shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">{result.test_title}</p>
          <p className="mt-4 font-mono text-6xl font-bold tracking-tight text-sky-700" data-testid="result-score">
            {result.score}
            <span className="text-2xl text-slate-400"> / {result.max_score}</span>
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3 text-sm">
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-4 py-1.5 font-semibold text-emerald-700">
              {result.correct} correct
            </span>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-4 py-1.5 font-semibold text-rose-700">
              {result.wrong} wrong
            </span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-4 py-1.5 font-semibold text-slate-600">
              {result.unattempted} unattempted
            </span>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-4 py-1.5 font-semibold text-sky-700">
              {result.accuracy}% accuracy
            </span>
            <span className="rounded-full border border-violet-200 bg-violet-50 px-4 py-1.5 font-semibold text-violet-700">
              {copy("time_taken")}: {formatDuration(result.time_taken_seconds, copy("minutes_unit"))}
              {sameTestAverageSeconds !== undefined && ` · ${copy("your_average")} ${formatDuration(Math.round(sameTestAverageSeconds), copy("minutes_unit"))}`}
            </span>
          </div>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              to="/test-series"
              data-testid="result-back-button"
              className="rounded-full border border-slate-300 px-5 py-2 text-sm font-medium text-slate-600 hover:border-slate-400"
            >
              {copy("result_back")}
            </Link>
            <button
              data-testid="result-retake-button"
              onClick={() => window.location.reload()}
              className="rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              {copy("retake_test")}
            </button>
          </div>
        </div>

        <Leaderboard testId={result.test_id} rank={result.rank} participants={result.participants} percentile={result.percentile} />

        {result.subject_analysis.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6" data-testid="subject-analysis">
            <h2 className="mb-4 font-heading text-xl text-slate-900">{copy("subject_breakdown")}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {result.subject_analysis.map((item) => (
                <div key={item.subject} className="rounded-xl bg-slate-50 p-4">
                  <div className="flex justify-between gap-2 text-sm"><b>{item.subject}</b><span>{item.accuracy}%</span></div>
                  <p className="mt-1 text-xs text-slate-500">{item.correct}/{item.attempted} answered correctly</p>
                  <div className="mt-2 h-2 rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, item.accuracy)}%` }} /></div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-4" data-testid="result-review">
          <h2 className="font-heading text-2xl text-slate-900">{copy("solutions_title")}</h2>
          {result.review.map((r, idx) => (
            <article
              key={r.question.id}
              className={cn(
                "rounded-2xl border bg-white p-6",
                r.correct ? "border-emerald-200" : r.selected ? "border-rose-200" : "border-slate-200",
              )}
              data-testid={`review-item-${idx}`}
            >
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono font-bold text-slate-400">{copy("question_label")} {idx + 1}</span>
                <span className="rounded-full border border-slate-200 px-2 py-0.5 text-slate-600">{r.question.subject}</span>
                {r.question.exam && <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-700">{r.question.exam}</span>}
                {r.question.year && <span className="rounded-full border border-slate-200 px-2 py-0.5 text-slate-600">{r.question.year}</span>}
                {r.correct ? (
                  <span className="flex items-center gap-1 font-semibold text-emerald-700"><CheckCircle2 className="size-4" /> {copy("correct_label")}</span>
                ) : r.selected ? (
                  <span className="flex items-center gap-1 font-semibold text-rose-600"><AlertTriangle className="size-4" /> {copy("wrong_label")} — {r.selected}</span>
                ) : (
                  <span className="font-semibold text-slate-500">{copy("unattempted_label")}</span>
                )}
              </div>
              <p className="mt-3 whitespace-pre-line text-[15px] font-medium leading-relaxed text-slate-900">{r.question.question_text}</p>
              {r.question.statements?.length > 0 && (
                <ol className="mt-2 list-decimal space-y-1 pl-6 text-sm leading-relaxed text-slate-700">
                  {r.question.statements.map((statement, statementIndex) => <li key={`${r.question.id}-statement-${statementIndex}`}>{statement}</li>)}
                </ol>
              )}
              <p className="mt-3 text-sm text-emerald-700">
                {copy("correct_answer_label")}: <b>{r.question.answer_key}. {r.question.options.find((o) => o.key === r.question.answer_key)?.text}</b>
              </p>
              <p className="mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">{copy("explanation_label")}</p>
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">{r.question.heavy_explanation || r.question.explanation}</p>
              {(r.question.trap_analysis || r.question.trap_note) && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><b>{copy("trap_label")}:</b> {r.question.trap_analysis || r.question.trap_note}</p>
              )}
              {(r.question.pyq_source || r.question.source) && (
                <p className="mt-3 rounded-lg border border-sky-100 bg-sky-50 p-3 text-sm text-sky-950">
                  <b>{copy("source_label")}:</b> {r.question.pyq_source || r.question.source}
                  {r.question.source_url && /^https?:\/\//i.test(r.question.source_url) && <> · <a href={r.question.source_url} target="_blank" rel="noreferrer" className="underline">{copy("source_link")}</a></>}
                </p>
              )}
            </article>
          ))}
        </section>
      </div>
    );
  }

  if (!attemptId && cbtStage === 1) {
    return (
      <div className="mx-auto max-w-5xl border border-slate-300 bg-white p-6 font-sans" data-testid="cbt-instructions-stage-1">
        <div className="mb-5 grid gap-3 rounded-xl bg-sky-950 p-3 text-xs text-white sm:grid-cols-5">
          <span><b>Candidate:</b> {meUser?.name || "KapaGlobal Candidate"}</span><span><b>Roll:</b> KG2026XXXX</span><span><b>System:</b> C001</span><span><b>Exam:</b> {detail.data.test.title}</span><span><b>Photo:</b> Candidate Avatar</span>
        </div>
        <h1 className="font-heading text-3xl">General Instructions</h1>
        <p className="mt-2 text-sm text-slate-600">Please read the following instructions carefully before beginning the CBT examination.</p>
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.35fr_.65fr]">
          <div>
          {[
            ["Not Visited", "bg-slate-200"], ["Not Answered", "bg-rose-200"], ["Answered", "bg-emerald-300"], ["Marked for Review", "bg-violet-300"], ["Answered & Marked", "bg-teal-300"],
          ].map(([label, color]) => <div key={label} className="flex items-center gap-3 rounded-xl border p-3"><span className={`size-7 rounded ${color}`}/><span className="text-sm font-semibold">{label}</span></div>)}
          </div>
          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-5 text-center">
            <div className="mx-auto flex size-28 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-4xl font-black text-white">{(meUser?.name || "K").slice(0,1).toUpperCase()}</div>
            <p className="mt-3 font-heading text-xl font-bold">{meUser?.name || "KapaGlobal Candidate"}</p>
            <p className="text-sm text-slate-600">Roll No: KG2026XXXX · System C001</p>
          </div>
        </div>
        <div className="mt-5 rounded-2xl bg-sky-50 p-4 text-sm text-sky-950">
          <b>Candidate:</b> {meUser?.name || "KapaGlobal Candidate"} · Roll No: KG-{String(testId).slice(-6).toUpperCase()} · Test: {detail.data.test.title}
        </div>
        <ul className="mt-5 list-disc space-y-2 pl-5 text-sm text-slate-700">
          <li>The timer starts only when you begin the exam.</li>
          <li>Questions can be answered, skipped, or marked for review.</li>
          <li>Negative marking applies as shown on the test card.</li>
          <li>Submit the test only when you are ready to finish.</li>
        </ul>
        <Button onClick={()=>setCbtStage(2)} className="mt-6 rounded-full">Next</Button>
      </div>
    );
  }

  if (!attemptId && cbtStage === 2) {
    return (
      <div className="mx-auto max-w-5xl border border-slate-300 bg-white p-6 font-sans" data-testid="cbt-instructions-stage-2">
        <div className="mb-5 grid gap-3 rounded-xl bg-sky-950 p-3 text-xs text-white sm:grid-cols-5">
          <span><b>Candidate:</b> {meUser?.name || "KapaGlobal Candidate"}</span><span><b>Roll:</b> KG2026XXXX</span><span><b>System:</b> C001</span><span><b>Exam:</b> {detail.data.test.title}</span><span><b>Photo:</b> Candidate Avatar</span>
        </div>
        <h1 className="font-heading text-3xl">Exam Specific Instructions</h1>
        <p className="mt-3 text-sm text-slate-700">Choose your default language and confirm the declaration before entering the live CBT player.</p>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[520px] text-sm"><thead><tr className="border-b"><th className="py-2 text-left">Section</th><th>Questions</th><th>Marks</th><th>Duration</th></tr></thead><tbody><tr><td className="py-2">PART-A..D</td><td className="text-center">{questions.length}</td><td className="text-center">{detail.data.test.question_count * detail.data.test.marks_per_q}</td><td className="text-center">{detail.data.test.duration_mins} mins</td></tr></tbody></table></div>
        <label className="mt-5 block text-sm font-semibold">Default language
          <select value={defaultLanguage} onChange={(e)=>{setDefaultLanguage(e.target.value);setLang(e.target.value==="Hindi"?"hi":"en");}} className="mt-2 h-11 w-full rounded-xl border px-3">
            <option>English</option><option>Hindi</option>
          </select>
        </label>
        <label className="mt-5 flex gap-3 rounded-xl border p-4 text-sm">
          <input type="checkbox" checked={declaration} onChange={(e)=>setDeclaration(e.target.checked)} />
          <span>I have read and understood the instructions and I am ready to begin the examination.</span>
        </label>
        <div className="mt-6 flex gap-3">
          <Button variant="outline" onClick={()=>setCbtStage(1)} className="rounded-full">← Previous</Button>
          <Button disabled={!declaration} onClick={()=>setCbtStage(3)} className="rounded-full bg-emerald-600 hover:bg-emerald-700">I am ready to begin</Button>
        </div>
      </div>
    );
  }

  // ---- Taking view ----
  const answeredCount = Object.values(answers).filter(Boolean).length;
  const unansweredVisitedCount = questions.filter((item) => visited.has(item.id) && !answers[item.id]).length;
  const notVisitedCount = questions.filter((item) => !visited.has(item.id)).length;
  const reportQuestion = async () => {
    if (!q) return;
    const reason = window.prompt(copy("report_prompt"));
    if (!reason?.trim()) return;
    try {
      await apiPost(`/questions/${q.id}/report`, { reason: reason.trim() });
      toast.success(copy("report_success"));
    } catch {
      toast.error(copy("report_error"));
    }
  };
  const toggleBookmark = () => {
    if (!q) return;
    setMarked((items) => {
      const next = new Set(items);
      if (next.has(q.id)) next.delete(q.id);
      else next.add(q.id);
      return next;
    });
  };
  const markAndNext = () => {
    if (!q) return;
    setMarked((items) => new Set(items).add(q.id));
    setCurrent((index) => Math.min(questions.length - 1, index + 1));
  };
  const toggleLanguage = () => setLang(lang === "hi" ? "en" : "hi");
  const plateStyle = {
    backgroundColor: ui?.question_plate_background ?? "#FFFFFF",
    borderColor: ui?.question_plate_border ?? "#E2E8F0",
    color: ui?.question_plate_text ?? "#0F172A",
  };

  return (
    <div className="fixed inset-0 z-[100] grid h-screen w-screen overflow-hidden bg-white font-sans text-[16px]" data-testid="test-take-page" style={{ fontFamily: "Arial, Helvetica, sans-serif" }}>
      {fullscreenLock && <div className="fixed inset-0 z-[200] grid place-items-center bg-slate-950 text-white"><div className="text-center"><h2 className="text-2xl font-bold">Resume Fullscreen Exam Mode</h2><button onClick={() => void enterFullscreen()} className="mt-5 rounded-none border border-sky-400 bg-sky-700 px-6 py-3 font-bold">Resume Fullscreen</button></div></div>}
      <div className="absolute right-3 top-3 z-[120] flex gap-2"><button onClick={() => setFontSize((value) => Math.max(14, value - 1))} className="border border-slate-400 bg-white px-3 py-2 font-bold">A-</button><button onClick={() => setFontSize((value) => Math.min(22, value + 1))} className="border border-slate-400 bg-white px-3 py-2 font-bold">A+</button></div>
      <div className="lg:col-span-12 grid gap-3 border-b border-slate-400 bg-sky-950 p-3 text-xs text-white sm:grid-cols-5">
        <span><b>Candidate:</b> {meUser?.name || "KapaGlobal Candidate"}</span><span><b>Roll:</b> KG2026XXXX</span><span><b>System:</b> C001</span><span><b>Exam:</b> {detail.data.test.title}</span><span><b>Photo:</b> Candidate Avatar</span>
      </div>
      <div className="lg:col-span-8" style={{ fontSize }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">{detail.data.test.subject}</p>
            <h1 className="mt-1 font-heading text-2xl tracking-tight text-slate-900">{detail.data.test.title}</h1>
          </div>
          <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setZoom((value) => Math.max(80, value - 10))}>Zoom (-)</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setZoom((value) => Math.min(130, value + 10))}>Zoom (+)</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setPaused((value) => !value)}>{paused ? "Resume" : "Pause"}</Button>
          <Button type="button" variant="outline" className="rounded-full" onClick={toggleLanguage} aria-label={copy("toggle_language")}>
            {lang === "hi" ? copy("hindi_label") : copy("english_label")} · {lang === "hi" ? "EN" : "हिं"}
          </Button>
          <span
            className={cn(
              "flex items-center gap-1.5 rounded-full px-4 py-1.5 font-mono text-lg font-bold",
              secondsLeft !== null && secondsLeft < 60 ? "bg-rose-100 text-rose-700" : "bg-sky-50 text-sky-700",
            )}
            data-testid="test-timer"
            role="timer"
            aria-label={`${timeLabel} ${copy("time_remaining")}`}
          >
            <Timer className="size-4" /> {timeLabel}
          </span>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border border-slate-300 bg-slate-50 p-2 text-xs font-bold">
            <button onClick={() => setPaperOpen(true)} className="rounded-none bg-slate-900 px-3 py-2 text-white">QUESTION PAPER</button>
            <button onClick={() => setInstructionsOpen(true)} className="rounded-none border bg-white px-3 py-2">INSTRUCTIONS</button>
            {detail.data.test.enable_onscreen_calculator && <button onClick={() => setCalculatorOpen((open) => !open)} className="rounded-none border bg-white px-3 py-2">CALCULATOR</button>}
            <span className="rounded-none border bg-white px-3 py-2">OVERALL TEST SUMMARY</span>
            {sections.map((section) => <button key={section} disabled={!detail.data.test.sectional_switching_allowed && section !== activeSection && !sectionCompleted.has(section)} onClick={() => { setActiveSection(section); if (detail.data.test.sectional_timer_enabled) setSectionSeconds((detail.data.test.section_durations?.[section] ?? Math.round(detail.data.test.duration_mins / sections.length)) * 60); }} className={`rounded-none border px-3 py-2 ${activeSection === section ? "bg-sky-700 text-white" : "bg-white text-sky-700"} ${!detail.data.test.sectional_switching_allowed && section !== activeSection && !sectionCompleted.has(section) ? "opacity-50" : ""}`}>{section} ({Math.ceil(questions.length / sections.length)}){detail.data.test.sectional_timer_enabled && section === activeSection && <span className={`ml-2 font-mono ${sectionSeconds !== null && sectionSeconds < 60 ? "text-rose-400" : ""}`}>Section Time Left: {String(Math.floor((sectionSeconds ?? 0)/60)).padStart(2,"0")}:{String((sectionSeconds ?? 0)%60).padStart(2,"0")}</span>}</button>)}
          </div>
        </div>

        {q && (
          <div className="mt-6 border border-slate-300 p-6" style={{ ...plateStyle, fontSize }} data-testid="test-question-card">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-slate-900 px-2.5 py-1 font-mono font-bold text-white" data-testid="test-question-counter">
                {copy("question_label")} {current + 1} of {questions.length}
              </span>
              <span className="rounded-full border border-slate-200 px-2.5 py-1 text-slate-600">{q.subject}</span>
              {q.exam && <span className="rounded-full border border-slate-200 px-2.5 py-1 text-slate-600">{q.exam}</span>}
              <span className="ml-auto text-xs font-semibold text-slate-600">+{detail.data.test.marks_per_q} / −{detail.data.test.negative}</span>
              <Button type="button" size="icon" variant="ghost" className={cn("size-8", marked.has(q.id) && "text-violet-700")} onClick={toggleBookmark} aria-label={marked.has(q.id) ? copy("remove_bookmark") : copy("bookmark_question")}>
                <Flag className="size-4" />
              </Button>
              <Button type="button" size="icon" variant="ghost" className="size-8 text-rose-600" onClick={() => void reportQuestion()} aria-label={copy("report_question")}>
                <AlertTriangle className="size-4" />
              </Button>
            </div>
            {(q.passage_en || q.passage_hi) && <div className="mt-5 grid gap-4 lg:grid-cols-2"><div className="rounded-xl border bg-slate-50 p-4 text-sm whitespace-pre-line">{lang==="hi"?(q.passage_hi||q.passage_en):(q.passage_en||q.passage_hi)}</div><div><p className="whitespace-pre-line text-lg font-medium leading-relaxed" style={{ color: plateStyle.color }} data-testid="test-question-text">{lang==="hi"?(q.question_hi||q.question_en||q.question_text):(q.question_en||q.question_hi||q.question_text)}</p></div></div>}
            {!q.passage_en && !q.passage_hi && <p className="mt-5 whitespace-pre-line text-lg font-medium leading-relaxed" style={{ color: plateStyle.color }} data-testid="test-question-text">
              {lang==="hi"?(q.question_hi||q.question_en||q.question_text):(q.question_en||q.question_hi||q.question_text)}
            </p>}
            {q.statements?.length > 0 && (
              <ol className="mt-3 list-decimal space-y-1 pl-6 text-[15px] leading-relaxed" style={{ color: plateStyle.color }}>
                {q.statements.map((statement, statementIndex) => <li key={`${q.id}-statement-${statementIndex}`}>{statement}</li>)}
              </ol>
            )}
            {q.image_url && <img src={q.image_url} alt={copy("question_figure_alt")} data-testid="test-question-image" className="mt-4 max-h-80 rounded-xl border border-slate-200 object-contain" />}
            <div className="mt-5 flex flex-col gap-3">
              {q.options.map((o) => {
                const picked = answers[q.id] === o.key;
                return (
                  <button
                    key={o.key}
                    data-testid={`test-option-${o.key.toLowerCase()}`}
                    onClick={() => setAnswers((a) => ({ ...a, [q.id]: o.key }))}
                    aria-pressed={picked}
                    className="flex items-center gap-3 border-b border-slate-300 px-4 py-3 text-left transition-colors hover:bg-sky-50"
                    style={{
                      borderColor: picked ? "#0284C7" : plateStyle.borderColor,
                      backgroundColor: picked ? "#E0F2FE" : plateStyle.backgroundColor,
                    }}
                  >
                    <span className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-bold",
                      picked ? "border-sky-500 bg-sky-600 text-white" : "border-slate-300 text-slate-600",
                    )}>
                      {o.key}
                    </span>
                    <span className="text-slate-800">({o.key}) {lang==="hi"?(q.options_hi?.find((x)=>x.key===o.key)?.text||o.text):(q.options_en?.find((x)=>x.key===o.key)?.text||o.text)}</span>
                  </button>
                );
              })}
            </div>
            <div className="fixed inset-x-0 bottom-0 z-[130] flex flex-wrap gap-2 border-t border-slate-400 bg-slate-100 p-2">
              <Button
                data-testid="test-previous-button"
                variant="outline"
                className="rounded-none"
                onClick={() => setCurrent((index) => Math.max(0, index - 1))}
                disabled={current === 0}
              >
                {copy("previous")}
              </Button>
              <Button
                data-testid="test-save-next-button"
                className="rounded-none bg-emerald-600 hover:bg-emerald-700"
                onClick={() => setCurrent((i) => Math.min(questions.length - 1, i + 1))}
                disabled={current === questions.length - 1}
              >
                {copy("save_next")}
              </Button>
              <Button
                data-testid="test-clear-button"
                variant="outline"
                className="rounded-none"
                onClick={() => setAnswers((a) => {
                  const copy = { ...a };
                  delete copy[q.id];
                  return copy;
                })}
              >
                {copy("clear_response")}
              </Button>
              <Button
                data-testid="test-mark-button"
                variant="outline"
                className={cn("rounded-none border-violet-300 text-violet-700", marked.has(q.id) && "bg-violet-50")}
                onClick={markAndNext}
              >
                <Flag className="size-4" /> SAVE & MARK FOR REVIEW
              </Button>
              <Button type="button" variant="outline" className="rounded-none border-violet-300 text-violet-700" onClick={markAndNext}>MARK FOR REVIEW & NEXT</Button>
              <Button type="button" variant="outline" className="rounded-none" onClick={() => setConfirmOpen(true)}>Submit Section</Button>
              <Button
                data-testid="test-submit-button"
                className="ml-auto rounded-none bg-emerald-600 hover:bg-emerald-700"
                onClick={() => setConfirmOpen(true)}
              >
                SUBMIT
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Palette */}
      <aside className="border-l border-slate-300 bg-white p-4 lg:sticky lg:top-0 lg:col-span-4" data-testid="test-palette-panel">
        <div className="mb-3 flex items-center gap-3 rounded-xl bg-sky-50 p-3"><div className="flex size-10 items-center justify-center rounded-full bg-sky-600 font-bold text-white">{(meUser?.name || "K").slice(0,1).toUpperCase()}</div><div><b className="block text-sm">{meUser?.name || "Candidate"}</b><span className="text-xs text-slate-500">KG2026XXXX · C001</span></div></div>
        <button onClick={() => setPaletteOpen((open) => !open)} className="mb-3 w-full rounded-lg border px-3 py-2 text-sm font-bold">{paletteOpen ? "Collapse Palette" : "Expand Palette"}</button>
        {paletteOpen && <>
        <h2 className="font-heading text-xl text-slate-900">{copy("palette_title")}</h2>
        <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">
          <span className="flex items-center gap-1"><span className="size-3 rounded border" style={{ backgroundColor: ui?.answered_color ?? "#34D399" }} /> {copy("answered_label")}</span>
          <span className="flex items-center gap-1"><span className="size-3 rounded border" style={{ backgroundColor: ui?.marked_color ?? "#C4B5FD" }} /> {copy("marked_label")}</span>
          <span className="flex items-center gap-1"><span className="size-3 rounded border" style={{ backgroundColor: ui?.not_answered_color ?? "#FCA5A5" }} /> {copy("visited_unanswered_label")}</span>
          <span className="flex items-center gap-1"><span className="size-3 rounded border" style={{ backgroundColor: ui?.not_visited_color ?? "#E2E8F0" }} /> {copy("not_visited_label")}</span>
        </div>
        <div className="mt-5 grid grid-cols-5 gap-2" data-testid="test-palette-grid">
          {questions.map((qq, idx) => {
            const isCurrent = idx === current;
            const isMarked = marked.has(qq.id);
            const isAnswered = !!answers[qq.id];
            const isVisited = visited.has(qq.id);
            const paletteColor = isMarked ? (ui?.marked_color ?? "#C4B5FD")
              : isAnswered ? (ui?.answered_color ?? "#34D399")
              : isVisited ? (ui?.not_answered_color ?? "#FCA5A5")
              : (ui?.not_visited_color ?? "#E2E8F0");
            return (
              <button
                key={qq.id}
                data-testid={`test-palette-item-${idx + 1}`}
                onClick={() => setCurrent(idx)}
                className={cn("relative flex size-10 items-center justify-center rounded-lg border border-slate-400/40 font-mono text-sm font-bold text-slate-800 transition-colors", isCurrent && "ring-2 ring-sky-600 ring-offset-1")}
                style={{ backgroundColor: paletteColor }}
              >
                {idx + 1}
                {isMarked && isAnswered && <span className="absolute -right-1 -top-1 size-2.5 rounded-full border border-white bg-emerald-600" aria-label={copy("answered_and_marked")} />}
              </button>
            );
          })}
        </div>
        <p className="mt-4 text-sm text-slate-500" data-testid="palette-progress">
          {answeredCount} answered · {unansweredVisitedCount} not answered · {marked.size} marked · {notVisitedCount} not visited
        </p>
        <Button
          data-testid="palette-submit-button"
          className="mt-4 w-full rounded-full bg-emerald-600 hover:bg-emerald-700"
          onClick={() => setConfirmOpen(true)}
        >
          {copy("submit_test")}
        </Button>
        </>}
      </aside>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent data-testid="test-submit-dialog">
          <DialogHeader>
            <DialogTitle className="font-heading">{copy("submit_prompt")}</DialogTitle>
              <DialogDescription>
                {copy("submit_description")
                  .replace("{answered}", String(answeredCount))
                  .replace("{total}", String(questions.length))
                  .replace("{negative}", String(detail.data.test.negative))}
              </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" data-testid="test-submit-cancel" onClick={() => setConfirmOpen(false)}>{copy("keep_writing")}</Button>
            <Button
              data-testid="test-submit-confirm"
              className="rounded-full bg-emerald-600 hover:bg-emerald-700"
              disabled={submit.isPending}
              onClick={() => submit.mutate()}
            >
              {submit.isPending ? copy("saving_submission") : copy("submit_test")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={paperOpen} onOpenChange={setPaperOpen}><DialogContent className="max-h-[85vh] overflow-y-auto rounded-none"><DialogHeader><DialogTitle>Question Paper</DialogTitle></DialogHeader><div className="space-y-3">{questions.map((item,index)=><p key={item.id} className="border-b pb-2 text-sm"><b>Q{index+1}.</b> {item.question_text}</p>)}</div></DialogContent></Dialog>
      <Dialog open={instructionsOpen} onOpenChange={setInstructionsOpen}><DialogContent className="rounded-none"><DialogHeader><DialogTitle>Instructions</DialogTitle></DialogHeader><ul className="list-disc space-y-2 pl-5 text-sm"><li>Use A/B/C/D or 1/2/3/4 to select an option.</li><li>Press Enter to save and move to the next question.</li><li>Mark for review before final submission.</li><li>Negative marking applies as shown.</li></ul></DialogContent></Dialog>
      {calculatorOpen && <div className="fixed bottom-20 right-6 z-[180] border border-slate-400 bg-white p-4 shadow-xl"><p className="font-bold">On-screen Calculator</p><input type="text" placeholder="0" className="mt-3 h-10 w-48 border border-slate-400 px-3 font-mono"/></div>}
    </div>
  );
}
