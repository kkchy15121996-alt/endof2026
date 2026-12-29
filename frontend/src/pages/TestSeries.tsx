import { useMemo, useState } from "react";
import { useMe } from "@/hooks/useMe";
import { useSite } from "@/hooks/useSite";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Clock, Layers, Lock, Play, Star, Trophy } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { TestAnalyticsOut, TestAttemptOut, TestSeriesOut } from "@/lib/types";
import { testCopy } from "@/lib/testUi";
import { PageLoader } from "@/components/AppShell";

const CATEGORIES: [string, string][] = [
  ["UPSC CSE (IAS/IPS)", "category_upsc"], ["State PCS (RAS/UPPSC/BPSC/MPPSC)", "category_state_pcs"],
  ["SSC (CGL/CHSL/CPO)", "category_ssc"], ["Banking (IBPS/SBI/RBI)", "category_banking"],
  ["Defence (CDS/NDA/AFCAT)", "category_defence"], ["Railways (RRB NTPC/Group D)", "category_railways"],
];
const SUBJECTS: [string, string][] = [
  ["Polity", "subject_polity"], ["History", "subject_history"], ["Geography", "subject_geography"],
  ["Economy", "subject_economy"], ["Science & Technology", "subject_science"], ["Environment", "subject_environment"],
  ["Quantitative Aptitude", "subject_quant"], ["Reasoning", "subject_reasoning"], ["English", "subject_english"],
  ["Current Affairs", "subject_current_affairs"], ["Mixed", "subject_mixed"],
];
const KINDS: [string, string][] = [
  ["full", "type_full"], ["sectional", "type_sectional"], ["pyq", "type_pyq"],
  ["current_affairs", "type_current_affairs"],
];
const DIFFICULTIES: [string, string][] = [["easy", "difficulty_easy"], ["medium", "difficulty_medium"], ["hard", "difficulty_hard"]];

function FilterSelect({ label, value, onChange, children }: {
  label: string; value: string; onChange: (value: string) => void; children: React.ReactNode;
}) {
  return (
    <label className="space-y-1 text-xs font-semibold text-slate-600">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800">
        {children}
      </select>
    </label>
  );
}

function formatDuration(seconds: number, minuteLabel: string): string {
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  return minutes ? `${minutes} ${minuteLabel} ${remaining}s` : `${remaining}s`;
}

export default function TestSeries() {
  const tests = useQuery({ queryKey: ["tests"], queryFn: () => apiGet<TestSeriesOut[]>("/tests") });
  const { data: meUser } = useMe();
  const site = useSite().data;
  const copy = (key: string) => testCopy(site?.test_ui_config, key);
  const [category, setCategory] = useState("all");
  const [kind, setKind] = useState("all");
  const [subject, setSubject] = useState("all");
  const [difficulty, setDifficulty] = useState("all");
  const config = site?.test_ui_config;
  const categoryOptions = config?.category_options?.length
    ? config.category_options
    : CATEGORIES.map(([value, key]) => ({ value, label: copy(key) }));
  const subjectOptions = config?.subject_options?.length
    ? config.subject_options
    : SUBJECTS.map(([value, key]) => ({ value, label: copy(key) }));
  const typeOptions = config?.type_options?.length
    ? config.type_options
    : KINDS.map(([value, key]) => ({ value, label: copy(key) }));
  const difficultyOptions = config?.difficulty_options?.length
    ? config.difficulty_options
    : DIFFICULTIES.map(([value, key]) => ({ value, label: copy(key) }));

  const attempts = useQuery({
    queryKey: ["tests", "my-attempts"],
    queryFn: () => apiGet<TestAttemptOut[]>("/tests/my-attempts"),
    retry: false,
    enabled: !!meUser,
  });
  const analytics = useQuery({
    queryKey: ["tests", "my-analytics"],
    queryFn: () => apiGet<TestAnalyticsOut>("/tests/my-analytics"),
    retry: false,
    enabled: !!meUser,
  });

  const latestAttempt = useMemo(() => {
    const map = new Map<string, TestAttemptOut>();
    for (const attempt of attempts.data ?? []) {
      if (!map.has(attempt.test_id)) map.set(attempt.test_id, attempt);
    }
    return map;
  }, [attempts.data]);
  const visibleTests = useMemo(() => (tests.data ?? []).filter((test) =>
    (category === "all" || test.exam_category === category)
    && (kind === "all" || test.kind === kind)
    && (subject === "all" || test.subject === subject || test.subjects?.includes(subject))
    && (difficulty === "all" || String(test.difficulty ?? "medium").toLowerCase() === difficulty),
  ), [tests.data, category, kind, subject, difficulty]);

  return (
    <div className="space-y-8" data-testid="test-series-page">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">{copy("catalog_eyebrow")}</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight text-slate-900">{copy("catalog_title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{copy("catalog_description")}</p>
      </header>

      {meUser && (
        <section className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]" data-testid="my-test-analytics">
          <div className="flex items-center gap-2">
            <Trophy className="size-5 text-amber-500" />
            <h2 className="font-heading text-2xl text-slate-900">{copy("analytics_title")}</h2>
          </div>
          {analytics.isLoading ? <p className="text-sm text-slate-500">{copy("loading_analytics")}</p> : analytics.data && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                {[
                  [copy("tests_attempted"), String(analytics.data.attempts)],
                  [copy("average_accuracy"), `${analytics.data.average_accuracy}%`],
                  [copy("average_score"), `${analytics.data.average_score_percent}%`],
                  [copy("best_score"), `${analytics.data.best_score_percent}%`],
                  [copy("average_time"), formatDuration(analytics.data.average_time_seconds, copy("minutes_unit"))],
                  [copy("practice_time"), formatDuration(analytics.data.total_time_seconds, copy("minutes_unit"))],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">{label}</p>
                    <p className="mt-1 text-xl font-bold text-slate-900">{value}</p>
                  </div>
                ))}
              </div>
              {analytics.data.attempts > 0 && (
                <div className="grid gap-5 lg:grid-cols-2">
                  <div className="h-56" aria-label="Recent test score trend">
                    <h3 className="mb-2 text-sm font-semibold text-slate-700">{copy("recent_score_trend")}</h3>
                    <ResponsiveContainer width="100%" height="90%">
                      <BarChart data={analytics.data.score_trend}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(value, _name, item) => [`${value}/${item.payload.max ?? 0}`, copy("chart_score")]} />
                        <Bar dataKey="value" fill="#0284C7" radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div>
                    <h3 className="mb-3 text-sm font-semibold text-slate-700">{copy("subject_breakdown")}</h3>
                    <div className="space-y-3">
                      {analytics.data.subjects.slice(0, 6).map((item) => (
                        <div key={item.subject}>
                          <div className="mb-1 flex justify-between text-xs text-slate-600">
                            <span>{item.subject} · {copy("answered_count").replace("{count}", String(item.attempts))}</span><b>{item.accuracy}%</b>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, item.accuracy)}%` }} />
                          </div>
                        </div>
                      ))}
                      {analytics.data.subjects.length === 0 && <p className="text-sm text-slate-400">{copy("no_subject_analysis")}</p>}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]" data-testid="test-catalog-filters">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-xl text-slate-900">{copy("filters_title")}</h2>
          <button
            type="button"
            data-testid="reset-filters"
            onClick={() => { setCategory("all"); setKind("all"); setSubject("all"); setDifficulty("all"); }}
            className="rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-500 hover:text-sky-700"
          >
            {copy("reset_filters")}
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <FilterSelect label={copy("category_filter")} value={category} onChange={setCategory}>
            <option value="all">{copy("all_tests")}</option>
            {categoryOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </FilterSelect>
          <FilterSelect label={copy("type_filter")} value={kind} onChange={setKind}>
            <option value="all">{copy("all_tests")}</option>
            {typeOptions.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}
          </FilterSelect>
          <FilterSelect label={copy("subject_filter")} value={subject} onChange={setSubject}>
            <option value="all">{copy("all_tests")}</option>
            {subjectOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </FilterSelect>
          <FilterSelect label={copy("difficulty_filter")} value={difficulty} onChange={setDifficulty}>
            <option value="all">{copy("all_tests")}</option>
            {difficultyOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </FilterSelect>
        </div>
      </section>

      {tests.isLoading && <PageLoader label={copy("loading_catalog")} />}
      {tests.isError && <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500" data-testid="tests-error">{copy("catalog_error")}</p>}
      {!tests.isLoading && !tests.isError && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {visibleTests.map((test) => {
            const attempt = latestAttempt.get(test.id);
            return (
              <article key={test.id} data-testid={`test-card-${test.id}`} className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-8px_rgba(15,23,42,0.1)]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">{categoryOptions.find((option) => option.value === test.exam_category)?.label ?? test.exam_category}</span>
                  <span className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600">{typeOptions.find((option) => option.value === test.kind)?.label ?? test.kind}</span>
                  {test.content_provenance === "authorized_import" && (
                    <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs text-violet-800">{copy("authorized_import_badge")}</span>
                  )}
                  {test.content_provenance === "original_practice" && (
                    <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs text-violet-800">{copy("original_practice_badge")}</span>
                  )}
                  {test.coverage_year_start && test.coverage_year_end && (
                    <span className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600">
                      {copy("study_window_label")}: {test.coverage_year_start}–{test.coverage_year_end}
                    </span>
                  )}
                  {attempt && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{copy("attempted_status")} · {attempt.accuracy}% {copy("percent_accuracy")}</span>}
                </div>
                <h2 className="mt-4 font-heading text-xl leading-snug text-slate-900">{test.title}</h2>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{test.description}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(test.subjects?.length ? test.subjects : [test.subject]).slice(0, 5).map((value) => (
                    <span key={value} className="rounded-full bg-slate-100 px-2 py-1 text-[11px] text-slate-600">
                      {subjectOptions.find((option) => option.value === value)?.label ?? value}
                    </span>
                  ))}
                  {(test.subjects?.length ?? 0) > 5 && <span className="px-1 py-1 text-[11px] text-slate-500">+{(test.subjects?.length ?? 0) - 5}</span>}
                </div>
                <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-500">
                  <span className="flex items-center gap-1"><Layers className="size-3.5" /> {test.question_count} {copy("questions_count")}</span>
                  <span className="flex items-center gap-1"><Clock className="size-3.5" /> {test.duration_mins} {copy("minutes_unit")}</span>
                  <span className="flex items-center gap-1"><Star className="size-3.5" /> +{test.marks_per_q} {copy("marks_per_question")} / −{test.negative}</span>
                  <span>{copy("total_marks")}: {test.question_count * test.marks_per_q}</span>
                  <span>{difficultyOptions.find((option) => option.value === String(test.difficulty ?? "medium").toLowerCase())?.label ?? test.difficulty}</span>
                </div>
                {test.locked ? (
                  <Link to="/courses" data-testid={`test-locked-${test.id}`} className="mt-5 flex items-center justify-center gap-2 rounded-full bg-amber-400 py-2.5 text-sm font-bold text-slate-900 transition-colors hover:bg-amber-500"><Lock className="size-4" /> {copy("unlock_course")}</Link>
                ) : (
                  <div className="mt-5 flex gap-2">
                    {attempt?.has_analysis && <Link to={`/test-series/${test.id}?attempt=${attempt.id}`} data-testid={`test-analysis-${test.id}`} className="flex flex-1 items-center justify-center rounded-full border border-sky-600 px-3 py-2.5 text-sm font-semibold text-sky-700 hover:bg-sky-50">{copy("view_analysis")}</Link>}
                    <Link to={`/test-series/${test.id}`} data-testid={`test-start-${test.id}`} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-sky-600 px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700"><Play className="size-4" /> {copy("start_test")}</Link>
                  </div>
                )}
              </article>
            );
          })}
          {visibleTests.length === 0 && <p className="col-span-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">{copy("no_filter_results")}</p>}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] sm:p-8" data-testid="my-attempts-section">
        <h2 className="flex items-center gap-2 font-heading text-2xl text-slate-900"><Trophy className="size-5 text-amber-500" /> {copy("attempts_title")}</h2>
        {(attempts.isError || meUser === null) && <p className="mt-4 text-sm text-slate-500">{copy("sign_in_history")}</p>}
        {attempts.data && (attempts.data.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">{copy("no_attempts")}</p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400"><th className="py-2 pr-4">{copy("table_test")}</th><th className="py-2 pr-4">{copy("table_score")}</th><th className="py-2 pr-4">{copy("table_accuracy")}</th><th className="py-2 pr-4">{copy("table_time")}</th><th className="py-2 pr-4">{copy("table_correct")}</th><th className="py-2 pr-4">{copy("table_wrong")}</th><th className="py-2 pr-4">{copy("table_date")}</th></tr></thead>
              <tbody data-testid="my-attempts-table">
                {attempts.data.map((attempt) => (
                  <tr key={attempt.id} className="border-b border-slate-100" data-testid={`attempt-row-${attempt.id}`}>
                    <td className="py-3 pr-4 font-medium text-slate-800">{attempt.has_analysis ? <Link className="hover:text-sky-700" to={`/test-series/${attempt.test_id}?attempt=${attempt.id}`}>{attempt.test_title}</Link> : attempt.test_title}</td>
                    <td className="py-3 pr-4 font-mono font-bold text-sky-700">{attempt.score}/{attempt.max_score}</td>
                    <td className="py-3 pr-4">{attempt.accuracy}%</td><td className="py-3 pr-4">{formatDuration(attempt.time_taken_seconds, copy("minutes_unit"))}</td>
                    <td className="py-3 pr-4 text-emerald-700">{attempt.correct}</td><td className="py-3 pr-4 text-rose-600">{attempt.wrong}</td>
                    <td className="py-3 pr-4 text-slate-500">{new Date(attempt.submitted_at).toLocaleDateString("en-IN")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
    </div>
  );
}
