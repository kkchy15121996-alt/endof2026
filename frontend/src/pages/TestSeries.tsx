import { useEffect, useMemo, useRef, useState } from "react";
import { useMe } from "@/hooks/useMe";
import { useSite } from "@/hooks/useSite";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { ChevronRight, Clock, Layers, Lock, Play, Search, Star, Trophy } from "lucide-react";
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

interface ExamSlider { id: string; title: string; subtitle: string; image_url: string; badge_text: string; target_exam_id: string; order: number; is_active: boolean }
interface ExamCategory { id: string; name: string; image_url: string; icon_url: string; accent_color: string; order: number; is_active: boolean }
interface ExamFolder { id: string; category_id: string; name: string; logo_url: string; banner_url: string; tagline: string; order: number; is_active: boolean }
interface ExamSubfolder { id: string; exam_id: string; name: string; icon_url: string; order: number }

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
  const catalog = useQuery({
    queryKey: ["exams", "catalog"],
    queryFn: () => apiGet<{ sliders: ExamSlider[]; categories: ExamCategory[]; folders: ExamFolder[]; subfolders: ExamSubfolder[]; tests: TestSeriesOut[] }>("/exams/catalog"),
  });
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedExam, setSelectedExam] = useState("");
  const [selectedSubfolder, setSelectedSubfolder] = useState("");
  const [catalogSearch, setCatalogSearch] = useState("");
  const sliderRef = useRef<HTMLDivElement>(null);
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
    && (difficulty === "all" || String(test.difficulty ?? "medium").toLowerCase() === difficulty)
    && (!selectedExam || test.exam_id === selectedExam)
    && (!selectedSubfolder || test.subfolder_id === selectedSubfolder),
  ), [tests.data, category, kind, subject, difficulty, selectedExam, selectedSubfolder]);
  const selectedExamData = (catalog.data?.folders ?? []).find((exam) => exam.id === selectedExam);
  const categoryFolders = (catalog.data?.folders ?? []).filter((exam) => exam.category_id === selectedCategory);
  const visibleFolders = categoryFolders.filter((exam) => `${exam.name} ${exam.tagline}`.toLowerCase().includes(catalogSearch.toLowerCase()));
  const examSubfolders = (catalog.data?.subfolders ?? []).filter((item) => item.exam_id === selectedExam);
  const catalogTests = catalog.data?.tests ?? tests.data ?? [];
  const visibleCatalogTests = catalogTests.filter((test) =>
    (!selectedExam || test.exam_id === selectedExam)
    && (!selectedSubfolder || test.subfolder_id === selectedSubfolder),
  );

  useEffect(() => {
    const slider = sliderRef.current;
    if (!slider || (catalog.data?.sliders?.length ?? 0) < 2) return;
    const interval = window.setInterval(() => {
      const width = slider.clientWidth;
      const next = slider.scrollLeft + width >= slider.scrollWidth - 2 ? 0 : slider.scrollLeft + width;
      slider.scrollTo({ left: next, behavior: "smooth" });
    }, 4500);
    return () => window.clearInterval(interval);
  }, [catalog.data?.sliders?.length]);

  return (
    <div className="space-y-8" data-testid="test-series-page">
      <section className="overflow-hidden rounded-3xl bg-slate-950 text-white" data-testid="exam-slider">
        <div ref={sliderRef} className="flex snap-x overflow-x-auto scroll-smooth">{(catalog.data?.sliders ?? []).map((slide) => (
          <article key={slide.id} className="relative min-w-full snap-start">
            <img src={slide.image_url} alt={slide.title} className="h-56 w-full object-cover opacity-70 sm:h-72"/>
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/70 to-transparent"/>
            <div className="absolute inset-y-0 left-0 flex max-w-xl flex-col justify-center p-6 sm:p-10">
              {slide.badge_text && <span className="w-fit rounded-full bg-amber-400 px-3 py-1 text-xs font-black text-slate-950">{slide.badge_text}</span>}
              <h2 className="mt-3 font-heading text-3xl font-bold sm:text-5xl">{slide.title}</h2>
              <p className="mt-2 text-sm text-sky-100">{slide.subtitle}</p>
              <button onClick={() => { setSelectedExam(slide.target_exam_id); setSelectedCategory((catalog.data?.folders ?? []).find((x) => x.id === slide.target_exam_id)?.category_id || ""); }} className="mt-5 w-fit rounded-full bg-sky-500 px-5 py-2 text-sm font-bold">Explore Exam</button>
            </div>
          </article>
        ))}</div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-heading text-2xl">Choose Your Exam</h2>
          <label className="flex items-center gap-2 rounded-full border px-4 py-2 text-sm"><Search className="size-4"/><input value={catalogSearch} onChange={(e)=>setCatalogSearch(e.target.value)} placeholder="Search exam..." className="w-full outline-none"/></label>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {(catalog.data?.categories ?? []).map((item) => (
            <button key={item.id} onClick={()=>{setSelectedCategory(item.id);setSelectedExam("");setSelectedSubfolder("");}} className={`overflow-hidden rounded-2xl border text-left ${selectedCategory===item.id?"border-sky-500 ring-2 ring-sky-100":"border-slate-200"}`}>
              <img src={item.image_url || "https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=500"} alt="" className="h-24 w-full object-cover"/>
              <div className="p-3"><b className="text-sm">{item.name}</b></div>
            </button>
          ))}
        </div>
        {selectedCategory && <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{visibleFolders.map((exam)=>(
          <button key={exam.id} onClick={()=>{setSelectedExam(exam.id);setSelectedSubfolder("");}} className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3 text-left hover:border-sky-400">
            {exam.logo_url ? <img src={exam.logo_url} alt="" className="size-10 rounded-xl object-contain"/> : <span className="flex size-10 items-center justify-center rounded-xl bg-sky-100 font-bold text-sky-700">{exam.name.slice(0,2)}</span>}
            <span className="min-w-0 flex-1"><b className="block text-sm">{exam.name}</b><span className="block truncate text-xs text-slate-500">{exam.tagline}</span></span><ChevronRight className="size-4"/>
          </button>
        ))}</div>}
      </section>

      {selectedExamData && <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
        <div className="relative h-48">
          <img src={selectedExamData.banner_url || selectedExamData.logo_url || "https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=1200"} alt="" className="h-full w-full object-cover"/>
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 to-slate-950/20"/>
          <button onClick={()=>setSelectedExam("")} className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-sm font-bold text-slate-900">&lt; Exams</button>
          <div className="absolute bottom-5 left-5 flex items-center gap-3 text-white">{selectedExamData.logo_url && <img src={selectedExamData.logo_url} alt="" className="size-16 rounded-2xl bg-white object-contain p-1"/>}<div><h2 className="font-heading text-3xl font-bold">{selectedExamData.name}</h2><p>{selectedExamData.tagline}</p></div></div>
        </div>
        <div className="flex gap-2 overflow-x-auto p-4">
          <button onClick={()=>setSelectedSubfolder("")} className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold ${!selectedSubfolder?"bg-sky-600 text-white":"bg-slate-100"}`}>All</button>
          {examSubfolders.map((item)=><button key={item.id} onClick={()=>setSelectedSubfolder(item.id)} className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold ${selectedSubfolder===item.id?"bg-sky-600 text-white":"bg-slate-100"}`}>{item.name}</button>)}
        </div>
      </section>}
      <section className="rounded-3xl border border-slate-200 bg-white p-5" data-testid="exam-test-cards">
        <h2 className="font-heading text-2xl">{selectedExamData ? `${selectedExamData.name} Tests` : "All Exam Tests"}</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleCatalogTests.map((test) => {
            const attempt = latestAttempt.get(test.id);
            return (
              <article key={test.id} className="rounded-2xl border border-slate-200 p-5">
                <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700">{test.exam_category}</span>
                <h3 className="mt-3 font-heading text-xl">{test.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{test.description}</p>
                <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-500">
                  <span><Layers className="mr-1 inline size-3.5"/>{test.question_count} Questions</span>
                  <span><Clock className="mr-1 inline size-3.5"/>{test.duration_mins} Mins</span>
                  <span><Star className="mr-1 inline size-3.5"/>+{test.marks_per_q} / −{test.negative}</span>
                  <span>{test.question_count * test.marks_per_q} Marks</span>
                </div>
                <div className="mt-5 flex gap-2">
                  {attempt?.has_analysis && <Link to={`/test-series/${test.id}?attempt=${attempt.id}`} className="flex-1 rounded-full border border-sky-600 px-3 py-2.5 text-center text-sm font-semibold text-sky-700">Analysis</Link>}
                  <Link to={`/test-series/${test.id}`} className="flex-1 rounded-full bg-sky-600 px-3 py-2.5 text-center text-sm font-semibold text-white">{attempt ? "Reattempt" : "Start Now"}</Link>
                </div>
              </article>
            );
          })}
          {visibleCatalogTests.length === 0 && <p className="col-span-full rounded-2xl bg-slate-50 p-8 text-center text-sm text-slate-500">No tests in this sub-folder yet.</p>}
        </div>
      </section>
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

      <section className="hidden rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]" data-testid="test-catalog-filters">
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

      <div className="hidden">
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
      </div>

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
