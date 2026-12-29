import { useMe } from "@/hooks/useMe";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BrainCircuit, Loader2, Sparkles } from "lucide-react";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import type { Question } from "@/lib/types";
import Mcq from "@/components/Mcq";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const STYLES = [
  { value: "statement", label: "Statement Combinations (2023-24 style)" },
  { value: "assertion", label: "Assertion-Reasoning" },
  { value: "elimination", label: "Elimination Resistant" },
];

const STYLE_LABEL: Record<string, string> = Object.fromEntries(STYLES.map((s) => [s.value, s.label]));

export default function AiExaminer() {
  const queryClient = useQueryClient();
  const [topic, setTopic] = useState("");
  const [style, setStyle] = useState("statement");

  const { data: meUser } = useMe();
  const myQuestions = useQuery({
    queryKey: ["examiner", "my-questions"],
    queryFn: () => apiGet<Question[]>("/examiner/my-questions"),
    retry: false,
    enabled: !!meUser,
  });

  const generate = useMutation({
    mutationFn: () => apiPost<Question>("/examiner/generate", { topic, style }),
    onSuccess: () => {
      toast.success("Question framed — now beat the examiner at their own game");
      queryClient.invalidateQueries({ queryKey: ["examiner", "my-questions"] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401) toast.error("Sign in to generate questions");
      else if (err instanceof ApiError && err.status === 502) toast.error(String((err.body as { detail?: string }).detail ?? "The examiner AI is busy — try again"));
      else toast.error("Generation failed — try again in a moment");
    },
  });

  return (
    <div className="space-y-8" data-testid="ai-examiner-page">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">The Trap Architect</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight text-slate-900">Stop guessing the paper. Start setting it.</h1>
        <p className="mt-1 text-sm text-slate-500">
          Give the AI examiner a topic — it frames a UPSC-grade MCQ, engineers the trap, and explains how the trap was built.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] sm:p-8" data-testid="examiner-input-card">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-7">
            <label className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500" htmlFor="examiner-topic">
              Topic or source text
            </label>
            <Input
              id="examiner-topic"
              data-testid="examiner-topic-input"
              className="mt-2"
              placeholder="e.g. Monetary Policy Committee inflation targeting — or paste a paragraph from The Hindu"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </div>
          <div className="md:col-span-3">
            <label className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500" htmlFor="examiner-style">
              Examiner persona
            </label>
            <Select value={style} onValueChange={(v: string) => setStyle(v)}>
              <SelectTrigger id="examiner-style" data-testid="examiner-style-select" className="mt-2 w-full">
                <SelectValue>{STYLE_LABEL[style]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {STYLES.map((s) => (
                  <SelectItem key={s.value} value={s.value} data-testid={`examiner-style-${s.value}`}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end md:col-span-2">
            <Button
              data-testid="ai-examiner-generate-btn"
              className="w-full rounded-full bg-sky-600 hover:bg-sky-700"
              size="lg"
              disabled={!topic.trim() || generate.isPending}
              onClick={() => generate.mutate()}
            >
              {generate.isPending ? (<><Loader2 className="size-4 animate-spin" /> Framing…</>) : (<><Sparkles className="size-4" /> Generate</>)}
            </Button>
          </div>
        </div>
        {generate.isPending && (
          <div className="mt-6 rounded-xl border border-sky-200 bg-[#F0F9FF] p-6 text-center" data-testid="examiner-analyzing">
            <div className="mx-auto flex size-16 items-center justify-center rounded-full border-4 border-sky-100 border-t-sky-500">
              <BrainCircuit className="size-6 text-sky-600" />
            </div>
            <p className="mt-4 text-sm font-medium text-sky-900">Scanning 15 years of PYQ patterns, recent trends and gap zones…</p>
            <p className="mt-1 text-xs text-sky-700">Gap found · Importance rated · Trap potential assessed</p>
          </div>
        )}
      </div>

      {generate.data && (
        <div className="rounded-2xl border-2 border-sky-300 bg-white p-6 shadow-[0_8px_24px_-8px_rgba(2,132,199,0.25)] sm:p-8" data-testid="examiner-generated-card">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">AI Generated</span>
            <span className="rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-800">{generate.data.subject}</span>
            <span className="rounded-full border border-slate-200 px-2.5 py-1 text-slate-600">{generate.data.difficulty}</span>
          </div>
          <p className="mt-4 whitespace-pre-line font-heading text-xl leading-relaxed text-slate-900">
            {generate.data.question_text}
          </p>
          <Mcq
            question={generate.data}
            testIdPrefix="examiner-q"
            checkFn={async (selected) => apiPost(`/questions/${generate.data!.id}/attempt`, { selected })}
          />
        </div>
      )}

      {/* History */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8" data-testid="examiner-history">
        <h2 className="font-heading text-2xl text-slate-900">Questions you've generated</h2>
        {myQuestions.isError && <p className="mt-3 text-sm text-slate-500">Sign in to keep your generated papers.</p>}
        {myQuestions.data && myQuestions.data.length === 0 && (
          <p className="mt-3 text-sm text-slate-400">Nothing yet — frame your first question above.</p>
        )}
        <div className="mt-4 space-y-3">
          {myQuestions.data?.map((q) => (
            <details key={q.id} className="rounded-xl border border-slate-200 p-4" data-testid={`examiner-history-${q.id}`}>
              <summary className="cursor-pointer text-sm font-medium text-slate-800">
                <span className="mr-2 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">{q.subject}</span>
                {q.topic ?? q.question_text.slice(0, 80)}
              </summary>
              <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700">{q.question_text}</p>
              <p className="mt-2 text-xs text-emerald-700">Answer: {q.answer_key}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
