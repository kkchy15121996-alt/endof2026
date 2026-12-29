import { useState } from "react";
import { AlertTriangle, CheckCircle2, Lightbulb, Users } from "lucide-react";
import { apiPost } from "@/lib/api";
import type { AttemptResult, QuestionPublic } from "@/lib/types";
import { cn } from "@/lib/utils";

const OPTION_KEYS = ["A", "B", "C", "D"];

// Shared MCQ stage: options, check, verdict, explanation, community bars.
// checkFn posts the attempt (or simulates) and returns the result — or throws (e.g. 401).
export default function Mcq({
  question,
  checkFn,
  testIdPrefix = "mcq",
}: {
  question: QuestionPublic;
  checkFn: (selected: string) => Promise<AttemptResult>;
  testIdPrefix?: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [checking, setChecking] = useState(false);

  const submit = async () => {
    if (!selected || checking || result) return;
    setChecking(true);
    try {
      const res = await checkFn(selected);
      setResult(res);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div>
      {question.image_url && (
        <img src={question.image_url} alt="Question figure" data-testid={`${testIdPrefix}-question-image`}
          className="mt-4 max-h-80 rounded-xl border border-slate-200 bg-slate-50 object-contain" loading="lazy" />
      )}
      <div className="mt-4 flex flex-col gap-3">
        {question.options.map((o) => {
          const isCorrect = result && result.answer_key === o.key;
          const isWrongPick = result && selected === o.key && !result.correct;
          return (
            <button
              key={o.key}
              data-testid={`${testIdPrefix}-option-${o.key.toLowerCase()}`}
              disabled={!!result}
              onClick={() => setSelected(o.key)}
              className={cn(
                "flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-[15px] transition-all duration-150",
                !result && "hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-sm",
                selected === o.key && !result && "border-sky-500 bg-sky-50 ring-1 ring-sky-400",
                !!result && !isCorrect && !isWrongPick && "border-slate-200 opacity-70",
                isCorrect && "border-emerald-500 bg-emerald-50 ring-1 ring-emerald-400",
                isWrongPick && "border-rose-400 bg-rose-50 ring-1 ring-rose-300",
              )}
            >
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-bold",
                  selected === o.key && !result && "border-sky-500 bg-sky-600 text-white",
                  isCorrect && "border-emerald-500 bg-emerald-600 text-white",
                  isWrongPick && "border-rose-500 bg-rose-500 text-white",
                  (!selected || (result && !isCorrect && !isWrongPick)) && "border-slate-300 text-slate-600",
                )}
              >
                {o.key}
              </span>
              <span className="text-slate-800">{o.text}</span>
              {isCorrect && <CheckCircle2 className="ml-auto size-5 shrink-0 text-emerald-600" />}
              {isWrongPick && <AlertTriangle className="ml-auto size-5 shrink-0 text-rose-500" />}
            </button>
          );
        })}
      </div>

      {!result && (
        <div className="mt-5 flex items-center gap-3">
          <button
            data-testid={`${testIdPrefix}-check-answer-button`}
            onClick={() => void submit()}
            disabled={!selected || checking}
            className="rounded-full bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {checking ? "Checking…" : "Check Answer"}
          </button>
          {!selected && <span className="text-xs text-slate-400">Select an option first</span>}
        </div>
      )}

      {result && (
        <div className="mt-6 space-y-4" data-testid={`${testIdPrefix}-verdict`}>
          <div
            className={cn(
              "flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold",
              result.correct ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800",
            )}
          >
            {result.correct ? (
              <>
                <CheckCircle2 className="size-5" /> Correct — well played
              </>
            ) : (
              <>
                <AlertTriangle className="size-5" /> Incorrect — the answer is {result.answer_key}
              </>
            )}
            <span className="ml-auto text-xs font-medium opacity-75">+{result.xp_gained} XP</span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">Explanation</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">{result.explanation}</p>
            {result.source && (
              <p className="mt-2 text-xs text-slate-400">Source: {result.source}</p>
            )}
          </div>

          {result.trap_note && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4" data-testid={`${testIdPrefix}-trap-note`}>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-amber-700">
                <Lightbulb className="size-4" /> Examiner's lens — how the trap was built
              </p>
              <p className="mt-2 text-sm leading-relaxed text-amber-900">{result.trap_note}</p>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-4" data-testid={`${testIdPrefix}-community`}>
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              <Users className="size-4" /> How aspirants answered
            </p>
            <div className="mt-3 space-y-2">
              {OPTION_KEYS.map((k) => {
                const pct = result.community[k] ?? 0;
                const correct = k === result.answer_key;
                return (
                  <div key={k} className="flex items-center gap-2 text-xs">
                    <span className="w-4 font-bold text-slate-600">{k}</span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={cn("h-full rounded-full", correct ? "bg-emerald-500" : "bg-slate-300")}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-12 text-right font-mono text-slate-500">
                      {pct}%{correct ? " ✓" : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
