import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import type { AttemptResult, QuestionPublic } from "@/lib/types";import Mcq from "@/components/Mcq";
import { useLang, withLang } from "@/lib/lang";
import { PageLoader } from "@/components/AppShell";
import { cn } from "@/lib/utils";

const SUBJECTS = ["Polity", "History", "Geography", "Economy", "Environment", "Science & Technology"];
const YEARS = [2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017];
const DIFFICULTIES = ["easy", "medium", "hard"];

export default function PyqPractice() {
  const [searchParams, setSearchParams] = useSearchParams();
  const topic = searchParams.get("topic")?.trim() || "";
  const [subject, setSubject] = useState<string | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [difficulty, setDifficulty] = useState<string | null>(null);
  const lang = useLang();
  const [session, setSession] = useState<{ correct: number; total: number }>({ correct: 0, total: 0 });

  const params = new URLSearchParams();
  if (subject) params.set("subject", subject);
  if (topic) params.set("topic", topic);
  if (year) params.set("year", String(year));
  if (difficulty) params.set("difficulty", difficulty);

  const question = useQuery({
    queryKey: ["pyq-next", subject, topic, year, difficulty, lang],
    queryFn: async () => {
      const nextQuestion = await apiGet<QuestionPublic>(withLang(`/questions/next?${params.toString()}`, lang));
      const topicMatches = [nextQuestion.topic, nextQuestion.topic_tag, nextQuestion.chapter]
        .some((value) => value?.trim().toLocaleLowerCase() === topic.toLocaleLowerCase());
      if (topic && !topicMatches) throw new Error("The question service returned a result outside the selected topic.");
      return nextQuestion;
    },
  });

  const attempt = useMutation({
    mutationFn: (selected: string) =>
      apiPost<AttemptResult>(withLang(`/questions/${question.data!.id}/attempt`, lang), { selected }),
    onSuccess: (res) => {
      setSession((s) => ({ correct: s.correct + (res.correct ? 1 : 0), total: s.total + 1 }));
      if (res.correct) toast.success(`Correct! +${res.xp_gained} XP`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401) {
        toast.error("Sign in to save your attempts and streak");
      } else {
        toast.error("Could not record the attempt — try again");
      }
    },
  });

  const next = () => {
    question.refetch();
  };
  const clearTopic = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("topic");
    setSearchParams(nextParams);
  };

  const filterBtn = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
      active ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-sky-300",
    );

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12" data-testid="pyq-practice-page">
      <div className="lg:col-span-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">PYQ Practice Arena</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight text-slate-900">Train on the real thing.</h1>
        {topic && <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700">Practice focus: {topic}<button type="button" onClick={clearTopic} className="rounded-full px-1 text-indigo-500 hover:bg-indigo-100" aria-label="Clear topic focus">×</button></p>}

        {/* Filters */}
        <div className="mt-6 flex flex-wrap items-center gap-2" data-testid="pyq-filters">
          <button data-testid="pyq-filter-subject-all" className={filterBtn(!subject)} onClick={() => setSubject(null)}>All subjects</button>
          {SUBJECTS.map((s) => (
            <button key={s} data-testid={`pyq-filter-subject-${s.toLowerCase().replace(/[^a-z]+/g, "-")}`} className={filterBtn(subject === s)} onClick={() => setSubject(s)}>{s}</button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button data-testid="pyq-filter-year-all" className={filterBtn(!year)} onClick={() => setYear(null)}>All years</button>
          {YEARS.map((y) => (
            <button key={y} data-testid={`pyq-filter-year-${y}`} className={filterBtn(year === y)} onClick={() => setYear(y)}>{y}</button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button data-testid="pyq-filter-difficulty-all" className={filterBtn(!difficulty)} onClick={() => setDifficulty(null)}>Any level</button>
          {DIFFICULTIES.map((dfn) => (
            <button key={dfn} data-testid={`pyq-filter-difficulty-${dfn}`} className={filterBtn(difficulty === dfn)} onClick={() => setDifficulty(dfn)}>
              {dfn[0].toUpperCase() + dfn.slice(1)}
            </button>
          ))}
        </div>

        {/* Question stage */}
        <div className="mt-6 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] sm:p-8" data-testid="pyq-question-card">
          {question.isLoading && <PageLoader label="Picking your next question" />}

          {question.isError && (
            <div className="py-8 text-center" data-testid="pyq-error">
              <p className="font-heading text-xl">{topic ? `No question matched “${topic}”.` : "No question matched that filter."}</p>
              <p className="mt-1 text-sm text-slate-500">Loosen the year or subject and try again.</p>
              <button
                data-testid="pyq-error-reset"
                onClick={() => { setSubject(null); setYear(null); setDifficulty(null); clearTopic(); }}
                className="mt-4 rounded-full bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-700"
              >
                Reset filters
              </button>
            </div>
          )}

          {question.data && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-800" data-testid="pyq-meta-exam">
                  {question.data.exam ?? "Practice"}
                  {question.data.year ? ` · ${question.data.year}` : ""}
                </span>
                <span className="rounded-full border border-slate-200 px-2.5 py-1 text-slate-600">{question.data.subject}</span>
                {question.data.topic && <span className="rounded-full border border-slate-200 px-2.5 py-1 text-slate-600">{question.data.topic}</span>}
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-700">
                  {question.data.difficulty}
                </span>
              </div>
              <p className="mt-5 whitespace-pre-line text-lg font-medium leading-relaxed text-slate-900" data-testid="pyq-question-text">
                {question.data.question_text}
              </p>
              <Mcq question={question.data} testIdPrefix="pyq" checkFn={(selected) => attempt.mutateAsync(selected)} />

              {attempt.isSuccess && (
                <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-5">
                  <button
                    data-testid="pyq-skip-button"
                    onClick={next}
                    className="rounded-full border border-slate-300 px-5 py-2 text-sm font-medium text-slate-600 hover:border-slate-400"
                  >
                    Skip
                  </button>
                  <button
                    data-testid="pyq-next-button"
                    onClick={next}
                    className="flex items-center gap-2 rounded-full bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                  >
                    Next question <ArrowRight className="size-4" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Session side panel */}
      <aside className="space-y-4 lg:sticky lg:top-24 lg:col-span-4" data-testid="pyq-session-panel">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <h2 className="font-heading text-xl text-slate-900">This Session</h2>
          <div className="mt-4 flex items-end gap-2">
            <span className="font-mono text-4xl font-bold text-sky-700" data-testid="pyq-session-score">
              {session.total > 0 ? Math.round((session.correct / session.total) * 100) : 0}%
            </span>
            <span className="pb-1 text-sm text-slate-500">accuracy · {session.correct}/{session.total} correct</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5" data-testid="pyq-session-dots">
            {Array.from({ length: session.total }).map((_, i) => (
              <span key={i} className="size-3 rounded-full" style={{ background: "none" }}>
                <span
                  className={cn(
                    "block size-3 rounded-full border",
                    i < session.correct ? "border-emerald-500 bg-emerald-400" : "border-rose-400 bg-rose-300",
                  )}
                />
              </span>
            ))}
            {session.total === 0 && <span className="text-xs text-slate-400">Your answered-question trail appears here.</span>}
          </div>
        </div>

        <div className="rounded-2xl border border-sky-200 bg-sky-50 p-6">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">
            <RefreshCw className="size-4" /> Sherlock Lens
          </p>
          <p className="mt-2 text-sm leading-relaxed text-sky-900">
            Read the explanations like an examiner: every wrong option is a pattern — an absolute word,
            a swapped institution, a close twin. Name the pattern and the next trap fails.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Legend</p>
          <div className="mt-3 space-y-2 text-sm text-slate-600">
            <p className="flex items-center gap-2"><CheckCircle2 className="size-4 text-emerald-600" /> Green glow — correct key</p>
            <p className="flex items-center gap-2"><XCircle className="size-4 text-rose-500" /> Rose alert — your pick was the trap</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
