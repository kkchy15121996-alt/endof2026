import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { apiGet, apiPut } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import type { BoardPost } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const EXAM_CATEGORIES = ["General / UR", "EWS", "OBC", "SC", "ST", "PwD"] as const;
const EXAM_GROUPS = [
  { name: "Civil Services & State PCS", exams: ["UPSC CSE (IAS/IPS/IFS)", "UPSC CAPF (AC)", "UPSC CMS", "UPSC ESE", "RPSC RAS (Rajasthan)", "UPPSC PCS", "BPSC (Bihar)", "MPPSC (Madhya Pradesh)", "HPSC HCS", "UKPSC", "WBCS", "MPSC", "GPSC", "TNPSC", "KPSC"] },
  { name: "SSC & Central Govt", exams: ["SSC CGL", "SSC CHSL", "SSC MTS", "SSC CPO", "SSC GD Constable", "SSC JE", "SSC Stenographer", "IB ACIO"] },
  { name: "Banking & Insurance", exams: ["IBPS PO", "IBPS Clerk", "IBPS RRB PO/Clerk", "SBI PO", "SBI Clerk", "RBI Grade B", "RBI Assistant", "NABARD Grade A", "LIC AAO / ADO", "NIACL AO"] },
  { name: "Railways (RRB)", exams: ["RRB NTPC (Graduate & Undergraduate)", "RRB Group D", "RRB ALP", "RRB Technician", "RRB JE", "RPF SI / Constable"] },
  { name: "Defence & Paramilitary", exams: ["UPSC CDS", "UPSC NDA", "AFCAT", "Indian Coast Guard", "Agniveer (Army/Navy/Airforce)"] },
  { name: "Teaching & Research", exams: ["CTET", "UGC NET / JRF", "KVS (PRT/TGT/PGT)", "NVS", "DSSSB", "REET / State TET"] },
  { name: "Management & PSU Entrance", exams: ["CAT (IIM)", "XAT", "CMAT", "MAT", "GATE (PSU Recruitment)", "CUET PG"] },
];
const TARGET_EXAMS = EXAM_GROUPS.flatMap((group) => group.exams);
const QUALIFICATIONS = ["10th", "12th", "Graduate", "Post-Graduate"] as const;
const STATES = ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Other"];
const selectClass = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-sky-500 focus:outline-none";
const fieldClass = "space-y-1 text-xs font-semibold text-slate-600";

export interface ExamProfile {
  dob: string;
  category: typeof EXAM_CATEGORIES[number];
  gender: "Female" | "Male" | "Other" | "Prefer not to say";
  qualification: typeof QUALIFICATIONS[number];
  home_state: string;
  target_exams: string[];
  used_attempts: Record<string, number>;
}

export interface ExamRule {
  id: string;
  name: string;
  exam_group: string;
  match_terms: string[];
  min_age: number | null;
  max_age: number | null;
  qualification: string;
  age_cutoff_date: string;
  cutoff_month_day: string;
  cutoff_rule: string;
  category_relaxation_years: Record<string, number>;
  category_max_age: Record<string, number>;
  max_attempts: Record<string, number | null>;
  official_reference_url: string;
  official_cycle: string;
  verified: boolean;
  verification_notes: string;
}

export interface EligibilityRules {
  default_relaxation_years: Record<string, number>;
  exams: ExamRule[];
}

const EMPTY_PROFILE: ExamProfile = {
  dob: "", category: "General / UR", gender: "Prefer not to say", qualification: "10th",
  home_state: "", target_exams: [], used_attempts: {},
};

export function useProfileAndRules() {
  const { data: user } = useMe();
  const profile = useQuery({
    queryKey: ["exam-profile"],
    queryFn: () => apiGet<ExamProfile>("/exam-profile"),
    enabled: Boolean(user),
    staleTime: 60_000,
  });
  const rules = useQuery({
    queryKey: ["exam-eligibility-rules"],
    queryFn: () => apiGet<EligibilityRules>("/exam-eligibility/rules"),
    staleTime: 60_000,
  });
  return { user, profile, rules };
}

function parseAge(text: string, takeLast: boolean): number | null {
  const values = text.match(/\d{1,2}/g)?.map(Number) ?? [];
  return values.length ? values[takeLast ? values.length - 1 : 0] : null;
}

function noticeText(post: BoardPost) {
  const ageRows = (post.age_limit ?? []).map((row) => `${row.label}: ${row.value}`).join("\n");
  return [post.min_age, post.max_age, post.age_relaxation, post.qualification, ageRows, post.short_description, post.body]
    .filter(Boolean).join("\n").replace(/<[^>]*>/g, " ");
}

function isValidIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function notificationCutoff(post: BoardPost): { date: string; source: string } | null {
  const candidates = [
    { date: post.age_cutoff_date, source: "Notification cutoff field" },
  ];
  for (const candidate of candidates) {
    if (isValidIsoDate(candidate.date)) return candidate;
  }
  const text = noticeText(post);
  const numeric = text.match(/age\s*(?:limit)?\s*(?:as\s*on|as\s*of)\s*:?\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})/i);
  if (numeric) {
    const [, day, month, year] = numeric;
    const value = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    if (isValidIsoDate(value)) return { date: value, source: "Age cutoff extracted from notification" };
  }
  const months = "jan feb mar apr may jun jul aug sep oct nov dec";
  const named = text.match(/age\s*(?:limit)?\s*(?:as\s*on|as\s*of)\s*:?\s*(\d{1,2})(?:st|nd|rd|th)?[\s/-]+([a-z]{3,9})[,\s/-]+(20\d{2})/i);
  if (named) {
    const monthIndex = months.split(" ").findIndex((month) => named[2].toLocaleLowerCase().startsWith(month));
    if (monthIndex >= 0) {
      const value = `${named[3]}-${String(monthIndex + 1).padStart(2, "0")}-${named[1].padStart(2, "0")}`;
      if (isValidIsoDate(value)) return { date: value, source: "Age cutoff extracted from notification" };
    }
  }
  return null;
}

function postAge(post: BoardPost, kind: "min" | "max"): number | null {
  const explicit = kind === "min" ? post.min_age : post.max_age;
  if (explicit) return parseAge(explicit, kind === "max");
  const rows = post.age_limit ?? [];
  const labelPattern = kind === "min" ? /min(?:imum)?\s*age/i : /max(?:imum)?\s*age|upper\s*age/i;
  const row = rows.find((item) => labelPattern.test(item.label));
  if (row) return parseAge(`${row.label} ${row.value}`, kind === "max");
  const match = kind === "min"
    ? noticeText(post).match(/minimum\s+age[^.\n]{0,30}?(\d{1,2})\s*(?:years?|yrs?)?/i)
    : noticeText(post).match(/(?:maximum|max|upper)\s+age[^.\n]{0,30}?(\d{1,2})\s*(?:years?|yrs?)?/i);
  return match ? Number(match[1]) : null;
}

function notificationRelaxation(post: BoardPost, category: string): number | undefined {
  const categoryPattern: Record<string, RegExp> = {
    "General / UR": /\b(?:General|UR|Unreserved)\b/i,
    EWS: /\bEWS\b/i,
    OBC: /\bOBC(?:-NCL)?\b/i,
    SC: /\b(?:SC\s*\/\s*ST|SC)\b/i,
    ST: /\b(?:SC\s*\/\s*ST|ST)\b/i,
    PwD: /\b(?:PwD|PwBD|PH|Persons with Benchmark Disabilities)\b/i,
  };
  const relaxationText = (post.age_relaxation || "").split(/[\n;]+/)
    .filter((line) => !/attempt/i.test(line) && /relax|exempt|additional|\d+\s*(?:years?|yrs?)/i.test(line));
  const text = [
    ...relaxationText,
    ...(post.age_limit ?? []).filter((row) => /relax|exempt|additional/i.test(row.label)).map((row) => `${row.label}: ${row.value}`),
  ].join("\n");
  const categoryRe = categoryPattern[category];
  if (!categoryRe) return undefined;
  const row = text.split(/[\n;]+/).find((line) => categoryRe.test(line));
  if (!row) return undefined;
  const adjacent = row.match(/(?:\b(\d{1,2})\s*(?:years?|yrs?)[^,\n]{0,25}\b(?:OBC|SC|ST|EWS|UR|PwD|PwBD|PH)\b|\b(?:OBC|SC|ST|EWS|UR|PwD|PwBD|PH)\b[^,\n]{0,25}?(\d{1,2})\s*(?:years?|yrs?))/i);
  return adjacent ? Number(adjacent[1] || adjacent[2]) : parseAge(row, false) ?? undefined;
}

function notificationCategoryMaxAge(post: BoardPost, category: string): number | undefined {
  const categoryPattern: Record<string, RegExp> = {
    "General / UR": /\b(?:General|UR|Unreserved)\b/i,
    EWS: /\bEWS\b/i,
    OBC: /\bOBC(?:-NCL)?\b/i,
    SC: /\b(?:SC\s*\/\s*ST|SC)\b/i,
    ST: /\b(?:SC\s*\/\s*ST|ST)\b/i,
    PwD: /\b(?:PwD|PwBD|PH|Persons with Benchmark Disabilities)\b/i,
  };
  const categoryRe = categoryPattern[category];
  if (!categoryRe) return undefined;
  for (const row of post.age_limit ?? []) {
    if (!categoryRe.test(row.label) || /relax|exempt|additional/i.test(`${row.label} ${row.value}`)) continue;
    if (/age|limit|max|upper/i.test(row.label) || categoryRe.test(row.label.trim())) {
      const age = parseAge(row.value, true);
      if (age !== null) return age;
    }
  }
  const ageRows = (post.age_limit ?? []).map((row) => `${row.label}: ${row.value}`).join("\n");
  const ageText = `${post.max_age}\n${ageRows}`;
  for (const line of ageText.split(/[\n;,]+/)) {
    const categoryMatch = line.match(categoryRe);
    if (!categoryMatch || /relax|exempt|additional/i.test(line)) continue;
    const categoryIndex = categoryMatch.index ?? 0;
    const afterCategory = line.slice(categoryIndex + categoryMatch[0].length);
    const afterMatch = afterCategory.match(/^[^\d]{0,20}(\d{1,2})/);
    if (afterMatch) return Number(afterMatch[1]);
    const beforeNumbers = line.slice(0, categoryIndex).match(/\d{1,2}/g);
    if (beforeNumbers?.length) return Number(beforeNumbers[beforeNumbers.length - 1]);
  }
  return undefined;
}

function notificationQualification(post: BoardPost): string {
  if ((post.qualification || "").trim()) return post.qualification.trim();
  const match = noticeText(post).match(/(?:educational\s+)?qualification\s*[:\-]\s*([^.\n;]{3,100})/i);
  return match?.[1]?.trim() ?? "";
}

function notificationAttemptLimit(post: BoardPost, category: string): number | undefined {
  const categoryPattern: Record<string, RegExp> = {
    "General / UR": /\b(?:General|UR|Unreserved)\b/i,
    EWS: /\bEWS\b/i,
    OBC: /\bOBC(?:-NCL)?\b/i,
    SC: /\b(?:SC\s*\/\s*ST|SC)\b/i,
    ST: /\b(?:SC\s*\/\s*ST|ST)\b/i,
    PwD: /\b(?:PwD|PwBD|PH|Persons with Benchmark Disabilities)\b/i,
  };
  const categoryRe = categoryPattern[category];
  if (!categoryRe) return undefined;
  const rows = [
    ...(post.age_limit ?? []).map((row) => `${row.label}: ${row.value}`),
    (post.age_relaxation || ""),
    (post.body || "").replace(/<[^>]*>/g, " "),
  ].join("\n").split(/[\n;]+/);
  const row = rows.find((line) => /attempt/i.test(line) && categoryRe.test(line));
  if (!row) return undefined;
  if (/\bunlimited\b|\bno\s+limit\b/i.test(row)) return 0;
  const match = row.match(/(?:attempts?[^0-9]{0,20}(\d{1,2})|(\d{1,2})[^.\n]{0,20}attempts?)/i);
  return match ? Number(match[1] || match[2]) : undefined;
}

function dateParts(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return { year, month, day };
}

function makeDate(year: number, month: number, day: number): Date {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1, Math.min(day, lastDay)));
}

export function calculateExactAge(dob: string, cutoff: string) {
  const birth = dateParts(dob);
  const asOf = dateParts(cutoff);
  let years = asOf.year - birth.year;
  const birthdayThisYear = makeDate(asOf.year, birth.month, birth.day);
  const cutoffDate = makeDate(asOf.year, asOf.month, asOf.day);
  if (cutoffDate < birthdayThisYear) years -= 1;
  const lastBirthday = makeDate(birth.year + years, birth.month, birth.day);
  let months = (cutoffDate.getUTCFullYear() - lastBirthday.getUTCFullYear()) * 12
    + cutoffDate.getUTCMonth() - lastBirthday.getUTCMonth();
  if (cutoffDate.getUTCDate() < lastBirthday.getUTCDate()) months -= 1;
  const monthAnchor = makeDate(lastBirthday.getUTCFullYear(), lastBirthday.getUTCMonth() + months + 1, lastBirthday.getUTCDate());
  const days = Math.floor((cutoffDate.getTime() - monthAnchor.getTime()) / 86_400_000);
  return { years, months, days };
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

function findRule(post: BoardPost, rules: EligibilityRules | undefined): ExamRule | undefined {
  const haystack = normalize(`${post.title} ${post.org} ${post.department} ${post.seo_keywords}`);
  return rules?.exams.find((rule) => [rule.name, ...rule.match_terms].some((term) => term && haystack.includes(normalize(term))));
}

function findTargetRule(target: string, rules: EligibilityRules | undefined): ExamRule | undefined {
  const targetText = normalize(target);
  return rules?.exams.find((rule) => [rule.name, ...rule.match_terms].some((term) => {
    const ruleText = normalize(term);
    return ruleText.length >= 3 && (targetText.includes(ruleText) || ruleText.includes(targetText));
  }));
}

function qualificationLevel(value: string): number {
  const lower = value.toLocaleLowerCase();
  if (lower.includes("post") && lower.includes("graduate")) return 3;
  if (lower.includes("graduat") || lower.includes("degree")) return 2;
  if (lower.includes("12th") || lower.includes("higher secondary")) return 1.5;
  if (lower.includes("10th") || lower.includes("matric")) return 1;
  return 0;
}

export function calculateExamEligibility(post: BoardPost, profile: ExamProfile, rules: EligibilityRules | undefined) {
  if (!profile.dob) return null;
  const rule = findRule(post, rules);
  const noticeDate = notificationCutoff(post);
  const verifiedRule = rule?.verified ? rule : undefined;
  const ruleYear = verifiedRule?.official_cycle.match(/20\d{2}/)?.[0] || "";
  const annualRuleDate = verifiedRule?.cutoff_month_day
    ? `${ruleYear}-${verifiedRule.cutoff_month_day}`
    : "";
  const dateCandidates = [
    noticeDate && { date: noticeDate.date, source: noticeDate.source },
    verifiedRule?.age_cutoff_date && { date: verifiedRule.age_cutoff_date, source: "Verified registry cutoff date" },
    annualRuleDate && { date: annualRuleDate, source: `Verified registry annual cutoff (${verifiedRule?.cutoff_rule || verifiedRule?.cutoff_month_day})` },
  ].filter((candidate): candidate is { date: string; source: string } => Boolean(candidate));
  const selectedDate = dateCandidates.find(({ date }) => isValidIsoDate(date));
  const cutoff = selectedDate?.date || new Date().toISOString().slice(0, 10);
  const cutoffSource = selectedDate?.source || "Today estimate (official cutoff not found)";
  const cutoffAuthoritative = Boolean(selectedDate);
  const age = calculateExactAge(profile.dob, cutoff);
  const minAge = postAge(post, "min") ?? verifiedRule?.min_age ?? null;
  const baseMax = postAge(post, "max") ?? verifiedRule?.max_age ?? null;
  const postCategoryMax = notificationCategoryMaxAge(post, profile.category);
  const categoryMax = postCategoryMax ?? verifiedRule?.category_max_age?.[profile.category];
  const notificationRelax = notificationRelaxation(post, profile.category);
  const configuredRegistryRelax = verifiedRule?.category_relaxation_years?.[profile.category];
  const registryRelax = verifiedRule ? configuredRegistryRelax ?? 0 : undefined;
  const relaxation = notificationRelax ?? registryRelax ?? rules?.default_relaxation_years?.[profile.category] ?? 0;
  const relaxationSource = notificationRelax !== undefined
    ? "Notification category relaxation"
    : registryRelax !== undefined
      ? "Verified official registry"
      : "General baseline — not verified for this notice";
  const maxAge = categoryMax ?? (baseMax === null || (notificationRelax === undefined && registryRelax === undefined)
    ? null
    : baseMax + relaxation);
  const qualificationText = notificationQualification(post) || verifiedRule?.qualification || "";
  const qualificationMatch = qualificationLevel(qualificationText) > 0
    ? qualificationLevel(profile.qualification) >= qualificationLevel(qualificationText)
    : null;
  const needsCategoryVerification = baseMax !== null && categoryMax === undefined
    && notificationRelax === undefined && registryRelax === undefined;
  const known = cutoffAuthoritative && minAge !== null && maxAge !== null && !needsCategoryVerification
    && (qualificationText ? qualificationMatch !== null : true);
  const qualificationTooLow = Boolean(qualificationText)
    && qualificationLevel(profile.qualification) < qualificationLevel(qualificationText);
  const ageTooYoung = minAge !== null && age.years < minAge;
  const ageTooOld = maxAge !== null && age.years > maxAge;
  const reasons = [
    ageTooYoung ? `Minimum age is ${minAge} years as of ${formatDate(cutoff)}.` : "",
    ageTooOld ? `Maximum age is ${maxAge} years as of ${formatDate(cutoff)} (${relaxation ? `${relaxation}-year category relaxation included` : "category-specific limit"}).` : "",
    qualificationTooLow ? `Required qualification: ${qualificationText}.` : "",
  ].filter(Boolean);
  const noticeAttemptLimit = notificationAttemptLimit(post, profile.category);
  const attemptLimit = noticeAttemptLimit ?? verifiedRule?.max_attempts?.[profile.category];
  const used = profile.used_attempts[normalize(rule?.name || post.org || post.title)] ?? 0;
  const remaining = attemptLimit === 0 ? null : typeof attemptLimit === "number" ? Math.max(0, attemptLimit - used) : undefined;
  let lastYear: number | null = null;
  if (maxAge !== null) {
    const birth = dateParts(profile.dob);
    const lastValidDay = makeDate(birth.year + maxAge + 1, birth.month, birth.day);
    lastValidDay.setUTCDate(lastValidDay.getUTCDate() - 1);
    const cutoffParts = dateParts(cutoff);
    lastYear = lastValidDay.getUTCFullYear();
    if (makeDate(lastYear, cutoffParts.month, cutoffParts.day) > lastValidDay) lastYear -= 1;
  }
  return {
    age, cutoff, cutoffSource, cutoffAuthoritative, maxAge, baseMax, minAge, relaxation, relaxationSource,
    known, eligible: known && cutoff >= profile.dob && !ageTooYoung && !ageTooOld && !qualificationTooLow,
    qualificationText, qualificationMatch, reasons, remaining, attemptsUsed: used, attemptLimit,
    attemptSource: noticeAttemptLimit !== undefined ? "Notification" : verifiedRule ? "Verified official registry" : "",
    categoryMaxSource: postCategoryMax !== undefined ? "Notification category limit" : verifiedRule?.category_max_age?.[profile.category] !== undefined ? "Verified official registry" : "",
    unlimited: attemptLimit === 0, attemptConfigured: typeof attemptLimit === "number",
    lastYear, rule, verifiedRule,
  };
}

function formatDate(value: string) {
  const { year, month, day } = dateParts(value);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function FormFields({ profile, setProfile }: { profile: ExamProfile; setProfile: (value: ExamProfile) => void }) {
  const [targetSearch, setTargetSearch] = useState("");
  const [targetMenuOpen, setTargetMenuOpen] = useState(false);
  const set = <K extends keyof ExamProfile>(key: K, value: ExamProfile[K]) => setProfile({ ...profile, [key]: value });
  const legacyTargets = profile.target_exams.filter((exam) => !TARGET_EXAMS.includes(exam));
  const toggleTarget = (exam: string) => set("target_exams", profile.target_exams.includes(exam)
    ? profile.target_exams.filter((target) => target !== exam)
    : [...profile.target_exams, exam]);
  return <div className="grid gap-3 sm:grid-cols-2">
    <label className={fieldClass}>Date of birth<Input type="date" max={new Date().toISOString().slice(0, 10)} value={profile.dob} onChange={(e) => set("dob", e.target.value)} /></label>
    <label className={fieldClass}>Category<select className={selectClass} value={profile.category} onChange={(e) => set("category", e.target.value as ExamProfile["category"])}>{EXAM_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></label>
    <label className={fieldClass}>Gender<select className={selectClass} value={profile.gender} onChange={(e) => set("gender", e.target.value as ExamProfile["gender"])}>{["Female", "Male", "Other", "Prefer not to say"].map((item) => <option key={item}>{item}</option>)}</select></label>
    <label className={fieldClass}>Highest qualification<select className={selectClass} value={profile.qualification} onChange={(e) => set("qualification", e.target.value as ExamProfile["qualification"])}>{QUALIFICATIONS.map((item) => <option key={item}>{item}</option>)}</select></label>
    <label className={fieldClass}>Home state<select className={selectClass} value={profile.home_state} onChange={(e) => set("home_state", e.target.value)}><option value="">Select a state</option>{STATES.map((item) => <option key={item}>{item}</option>)}</select></label>
    <fieldset className="space-y-2 sm:col-span-2">
      <legend className="text-xs font-semibold text-slate-600">Target exams</legend>
      <button type="button" aria-expanded={targetMenuOpen} aria-controls="target-exam-options" onClick={() => setTargetMenuOpen((open) => !open)} className={`${selectClass} flex items-center justify-between text-left`} data-testid="target-exam-dropdown">
        <span>{profile.target_exams.length ? `${profile.target_exams.length} exam${profile.target_exams.length === 1 ? "" : "s"} selected` : "Search and choose target exams"}</span><span aria-hidden="true">{targetMenuOpen ? "−" : "+"}</span>
      </button>
      {targetMenuOpen && <div id="target-exam-options" className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-sm" data-testid="target-exam-options">
        <Input type="search" value={targetSearch} onChange={(e) => setTargetSearch(e.target.value)} placeholder="Search exams (e.g. RAS, SSC CGL, IBPS PO)" aria-label="Search target exams" data-testid="target-exam-search" />
        {EXAM_GROUPS.map((group) => {
          const exams = group.exams.filter((exam) => !targetSearch || exam.toLocaleLowerCase().includes(targetSearch.trim().toLocaleLowerCase()));
          if (!exams.length) return null;
          return <fieldset key={group.name} className="space-y-1">
            <legend className="sticky top-0 w-full bg-white py-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">{group.name}</legend>
            <div className="grid gap-1 sm:grid-cols-2">{exams.map((exam) => <label key={exam} className="flex min-h-9 items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-sky-50">
              <input type="checkbox" checked={profile.target_exams.includes(exam)} onChange={() => toggleTarget(exam)} />{exam}
            </label>)}</div>
          </fieldset>;
        })}
        {legacyTargets.length > 0 && <fieldset className="space-y-1">
          <legend className="text-[11px] font-bold uppercase tracking-wide text-amber-700">Previously saved targets</legend>
          {legacyTargets.filter((exam) => !targetSearch || exam.toLocaleLowerCase().includes(targetSearch.trim().toLocaleLowerCase())).map((exam) => <label key={exam} className="flex min-h-9 items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-amber-50">
            <input type="checkbox" checked onChange={() => toggleTarget(exam)} />{exam}
          </label>)}
        </fieldset>}
        {!EXAM_GROUPS.some((group) => group.exams.some((exam) => !targetSearch || exam.toLocaleLowerCase().includes(targetSearch.trim().toLocaleLowerCase()))) && legacyTargets.length === 0 && <p className="p-2 text-xs text-slate-500">No exams match this search.</p>}
      </div>}
      {profile.target_exams.length > 0 && <div className="flex flex-wrap gap-1.5">{profile.target_exams.map((exam) => <button key={exam} type="button" onClick={() => toggleTarget(exam)} className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800" aria-label={`Remove ${exam}`}>{exam} ×</button>)}</div>}
    </fieldset>
  </div>;
}

export function ExamProfilePanel() {
  const { user, profile: saved, rules } = useProfileAndRules();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<ExamProfile>(EMPTY_PROFILE);
  useEffect(() => { if (saved.data) setDraft(saved.data); }, [saved.data]);
  const save = useMutation({
    mutationFn: (body: ExamProfile) => apiPut<ExamProfile>("/exam-profile", body),
    onSuccess: (body) => { setDraft(body); void qc.invalidateQueries({ queryKey: ["exam-profile"] }); toast.success("Exam profile saved"); },
    onError: () => toast.error("Could not save your exam profile"),
  });
  if (!user) return <p className="text-sm text-slate-500">Sign in to save your exam profile and personalized recommendations.</p>;
  return <section className="max-w-3xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" data-testid="exam-profile-panel">
    <div><h2 className="font-heading text-xl font-bold">Exam profile & targets</h2><p className="mt-1 text-sm text-slate-500">Use your details to estimate age eligibility and find matching notifications. Rules can vary by post; verify the official notice.</p></div>
    {saved.isLoading ? <p className="text-sm text-slate-500">Loading your saved profile…</p> : <FormFields profile={draft} setProfile={setDraft} />}
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
      {draft.target_exams.map((exam) => <label key={exam} className={fieldClass}>Attempts already used — {exam}<Input type="number" min={0} max={100} value={draft.used_attempts[normalize(exam)] ?? draft.used_attempts[exam] ?? 0} onChange={(e) => setDraft({ ...draft, used_attempts: { ...draft.used_attempts, [normalize(exam)]: Math.max(0, Number(e.target.value)) } })} /></label>)}
      <Button type="button" disabled={save.isPending || saved.isLoading || !draft.dob} onClick={() => save.mutate(draft)}>{save.isPending ? "Saving…" : "Save exam profile"}</Button>
    </div>
    {draft.dob && <section className="space-y-2 rounded-xl border border-sky-100 bg-sky-50/60 p-4" data-testid="dashboard-eligibility-calculator">
      <h3 className="text-sm font-bold text-slate-800">Age & attempt calculator preview</h3>
      <p className="text-xs text-slate-600">Exact age is shown at each configured rule cutoff, or as of today when that exam has no cutoff date.</p>
      {draft.target_exams.length ? <div className="grid gap-2 sm:grid-cols-2">{draft.target_exams.map((target) => {
        const rule = findTargetRule(target, rules.data);
        const syntheticPost = rule ? {
          title: rule.name, org: "", department: "", seo_keywords: "", age_cutoff_date: rule.age_cutoff_date,
          min_age: "", max_age: "", qualification: "", exam_date: "", last_date: "",
        } as BoardPost : null;
        const result = syntheticPost && rules.data ? calculateExamEligibility(syntheticPost, draft, rules.data) : null;
        const age = result?.age ?? calculateExactAge(draft.dob, new Date().toISOString().slice(0, 10));
        return <div key={target} className="rounded-lg border border-white bg-white p-3 text-xs">
          <p className="font-bold text-slate-800">{target}</p>
          <p className="mt-1 text-slate-600">Age: {age.years} years, {age.months} months, {age.days} days{result?.cutoff && ` · as of ${formatDate(result.cutoff)}`}</p>
          {!rule && <p className="mt-1 text-slate-500">Exam-specific age and attempt rules are not configured yet.</p>}
          {rule && result?.known && <p className={`mt-1 font-semibold ${result.eligible ? "text-emerald-700" : "text-rose-700"}`}>{result.eligible ? "Eligible by configured rules" : result.reasons[0] || "Not eligible"}</p>}
          {rule && !result?.known && <p className="mt-1 text-slate-500">Age/qualification limits need configuration.</p>}
          {result?.attemptConfigured && <p className="mt-1 font-semibold text-sky-800">{result.unlimited ? "Unlimited attempts" : `${result.remaining} of ${rule?.max_attempts[draft.category]} attempts remaining`}{result.lastYear !== null && ` · Last eligible year ${result.lastYear}`}</p>}
        </div>;
      })}</div> : <p className="text-xs text-slate-600">Select target exams above to see your configured age and attempt estimates.</p>}
    </section>}
    {rules.isError && <p role="alert" className="text-sm text-rose-700">Eligibility rules could not be loaded. Please try again before saving a profile.</p>}
  </section>;
}

export function EligibilityMatchBadge({ post }: { post: BoardPost }) {
  const { user, profile, rules } = useProfileAndRules();
  const result = useMemo(() => profile.data && rules.data ? calculateExamEligibility(post, profile.data, rules.data) : null, [post, profile.data, rules.data]);
  if (!user || !result) return null;
  const style = result.eligible ? "bg-emerald-100 text-emerald-800" : result.known ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700";
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${style}`} title={result.eligible ? `Age ${result.age.years}y ${result.age.months}m ${result.age.days}d as of ${formatDate(result.cutoff)}` : result.reasons.join(" ")}>
    {result.eligible ? <CheckCircle2 className="size-3" /> : <ShieldAlert className="size-3" />}{result.eligible ? "Eligibility match" : result.known ? "Check eligibility" : "Rules unavailable"}
  </span>;
}

type EligibilityResult = NonNullable<ReturnType<typeof calculateExamEligibility>>;

function OfficialRuleBreakdown({ result, category }: { result: EligibilityResult; category: string }) {
  const qualificationStatus = !result.qualificationText
    ? "Not specified"
    : result.qualificationMatch === true
      ? "Matches your profile"
      : result.qualificationMatch === false
        ? "Does not match your profile"
        : "Could not automatically confirm";
  const attemptStatus = !result.attemptConfigured
    ? "No verified attempt cap configured"
    : result.unlimited
      ? `Unlimited attempts; ${result.attemptsUsed} recorded as used`
      : `${result.remaining} of ${result.attemptLimit} attempts remaining (${result.attemptsUsed} recorded as used)`;
  return <details className="mt-4 rounded-lg border border-slate-200 bg-white/80 p-3 text-xs text-slate-700" data-testid="official-rule-breakdown">
    <summary className="cursor-pointer font-bold text-slate-800">Official Rule Breakdown</summary>
    <dl className="mt-3 grid gap-2 sm:grid-cols-2">
      <div><dt className="font-semibold">Cutoff date used</dt><dd>{formatDate(result.cutoff)} · {result.cutoffSource}</dd></div>
      <div><dt className="font-semibold">Exact age at cutoff</dt><dd>{result.age.years} years, {result.age.months} months, {result.age.days} days</dd></div>
      <div><dt className="font-semibold">Minimum age</dt><dd>{result.minAge === null ? "Not found in notice or verified rule" : `${result.minAge} years`}</dd></div>
      <div><dt className="font-semibold">Maximum age calculation</dt><dd>{result.maxAge === null
        ? result.baseMax !== null
          ? `Base maximum ${result.baseMax} years found; category limit or relaxation is not verified`
          : "Not found in notice or verified rule"
        : result.categoryMaxSource
          ? `${result.maxAge} years for ${category} · ${result.categoryMaxSource}`
          : `${result.baseMax ?? "Unknown"} base + ${result.relaxation} years (${result.relaxationSource}) = ${result.maxAge} years`}</dd></div>
      <div><dt className="font-semibold">Qualification match</dt><dd>{qualificationStatus}{result.qualificationText ? ` · Required: ${result.qualificationText}` : ""}</dd></div>
      <div><dt className="font-semibold">Remaining official attempts</dt><dd>{attemptStatus}{result.attemptSource ? ` · ${result.attemptSource}` : ""}</dd></div>
      <div><dt className="font-semibold">Registry status</dt><dd>{result.verifiedRule ? `Verified for ${result.verifiedRule.official_cycle}` : "No verified registry rule used"}</dd></div>
      {result.rule?.official_reference_url && <div><dt className="font-semibold">Official reference</dt><dd><a className="text-sky-700 underline" href={result.rule.official_reference_url} target="_blank" rel="noreferrer">{result.rule.official_reference_url}</a></dd></div>}
    </dl>
    {result.verifiedRule?.verification_notes && <p className="mt-2 text-slate-500">{result.verifiedRule.verification_notes}</p>}
  </details>;
}

export function NotificationEligibilityCard({ post }: { post: BoardPost }) {
  const { user, profile, rules } = useProfileAndRules();
  const [quick, setQuick] = useState<ExamProfile>(EMPTY_PROFILE);
  useEffect(() => { if (profile.data && !quick.dob) setQuick(profile.data); }, [profile.data, quick.dob]);
  const [showQuickForm, setShowQuickForm] = useState(!user);
  const activeProfile = showQuickForm ? quick : user && profile.data ? profile.data : quick;
  const result = useMemo(() => rules.data ? calculateExamEligibility(post, activeProfile, rules.data) : null, [post, activeProfile, rules.data]);
  const resultTone = result?.eligible ? "border-emerald-200 bg-emerald-50" : result?.known ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-slate-50";
  const resultText = result?.eligible ? "text-emerald-800" : result?.known ? "text-amber-900" : "text-slate-700";
  return <section className="space-y-3 rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm" data-testid="notification-eligibility-card">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="font-heading text-lg font-bold text-slate-900">Check your eligibility & attempts</h2><p className="text-xs text-slate-600">The notification's age cutoff and post-wise criteria take precedence; otherwise, only a verified registry rule is used. Always confirm the source notice.</p></div>
      {user && <button type="button" className="text-xs font-semibold text-sky-700 underline" onClick={() => setShowQuickForm((value) => !value)}>{showQuickForm ? "Hide profile fields" : "Edit calculator details"}</button>}
    </div>
    {showQuickForm && <FormFields profile={quick} setProfile={setQuick} />}
    {rules.isError && <p role="alert" className="text-sm text-rose-700">Eligibility rules are temporarily unavailable.</p>}
    {result && <div className={`rounded-xl border p-4 ${resultTone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`flex items-center gap-2 font-bold ${resultText}`}>{result.eligible ? <CheckCircle2 className="size-5" /> : <ShieldAlert className="size-5" />}{result.eligible ? "You are eligible!" : result.known ? "Not eligible by the available rules" : "Eligibility cannot be confirmed from this notification"}</p>
        <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-bold text-slate-700">Age: {result.age.years} years, {result.age.months} months, {result.age.days} days</span>
      </div>
      <p className="mt-1 text-xs text-slate-600">As of {formatDate(result.cutoff)} · {result.minAge !== null ? `Minimum ${result.minAge}` : "Minimum age not specified"} · {result.maxAge !== null ? `Maximum ${result.maxAge}` : result.baseMax !== null ? `Base maximum ${result.baseMax}; category adjustment unverified` : "Maximum age not specified"}</p>
      {result.reasons.map((reason) => <p key={reason} className="mt-1 text-sm text-amber-900">{reason}</p>)}
      {!result.known && <p className="mt-1 text-sm text-slate-600">This notice does not specify enough age or qualification criteria for an automatic decision. Please verify the official notice.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {result.attemptConfigured && <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-sky-800">{result.unlimited ? "Unlimited attempts" : `Remaining attempts: ${result.remaining} left`}{result.lastYear !== null && ` · Last eligible year: ${result.lastYear}`}</span>}
        {!result.attemptConfigured && <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-600">Attempt limit not configured for this exam</span>}
        {result.rule && <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-600">Rule: {result.rule.name}</span>}
      </div>
      <OfficialRuleBreakdown result={result} category={activeProfile.category} />
    </div>}
    {!activeProfile.dob && <p className="rounded-lg border border-dashed border-sky-200 bg-white/70 p-3 text-sm text-slate-600">Enter your date of birth and category to see your age estimate and attempt guidance.</p>}
    {user && <p className="text-[11px] text-slate-500">Calculator edits are temporary. Save permanent details from your Dashboard exam profile.</p>}
  </section>;
}

function defaultRule(name: string, exam_group = "Other"): ExamRule {
  return {
    id: crypto.randomUUID(), name, exam_group, match_terms: [], min_age: null, max_age: null, qualification: "",
    age_cutoff_date: "", cutoff_month_day: "", cutoff_rule: "", category_relaxation_years: {}, category_max_age: {},
    max_attempts: {}, official_reference_url: "", official_cycle: "", verified: false, verification_notes: "",
  };
}

export function ExamEligibilityRulesAdmin() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery({ queryKey: ["admin-exam-eligibility-rules"], queryFn: () => apiGet<EligibilityRules>("/admin/exam-eligibility/rules") });
  const [draft, setDraft] = useState<EligibilityRules | null>(null);
  const [search, setSearch] = useState("");
  useEffect(() => { if (data && !draft) setDraft(data); }, [data, draft]);
  const save = useMutation({
    mutationFn: (body: EligibilityRules) => apiPut<EligibilityRules>("/admin/exam-eligibility/rules", body),
    onSuccess: (body) => { setDraft(body); void qc.invalidateQueries({ queryKey: ["exam-eligibility-rules"] }); toast.success("Eligibility rules saved"); },
    onError: () => toast.error("Could not save eligibility rules"),
  });
  if (isLoading || !draft) return <div className="rounded-xl border bg-white p-6 text-sm text-slate-500">{isError ? "Could not load eligibility rules." : "Loading eligibility rules…"}</div>;
  const updateRule = (index: number, patch: Partial<ExamRule>) => setDraft({ ...draft, exams: draft.exams.map((rule, i) => i === index ? { ...rule, ...patch } : rule) });
  const filtered = draft.exams.map((rule, index) => ({ rule, index })).filter(({ rule }) =>
    !search || `${rule.name} ${rule.exam_group} ${rule.match_terms.join(" ")}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const verifiedRulesValid = draft.exams.every((rule) => !rule.verified || (rule.official_reference_url.startsWith("https://") && Boolean(rule.official_cycle.trim())));
  return <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5" data-testid="eligibility-rules-admin">
    <div><h2 className="font-heading text-2xl font-bold">Official Exam Eligibility Rules</h2><p className="mt-1 text-sm text-slate-600">Rules vary by notification cycle and post. Catalog entries are unverified until an admin supplies the official reference and cycle; unverified values are not used to confirm eligibility.</p></div>
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">Default age-relaxation values are informational baselines only. They are never presented as verified exam rules.</div>
    <div className="rounded-xl bg-slate-50 p-4"><h3 className="mb-3 text-sm font-bold">Unverified fallback baseline (years)</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {EXAM_CATEGORIES.map((category) => <label key={category} className={fieldClass}>{category}<Input type="number" min={0} max={100} value={draft.default_relaxation_years[category] ?? 0} onChange={(e) => setDraft({ ...draft, default_relaxation_years: { ...draft.default_relaxation_years, [category]: Number(e.target.value) } })} /></label>)}
    </div></div>
    <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search exams, groups, or match terms" aria-label="Search official exam rules" />
    <div className="space-y-3">{filtered.map(({ rule, index }) => <details key={rule.id} className="rounded-xl border border-slate-200 p-4">
      <summary className="cursor-pointer font-bold">{rule.name || "New exam rule"} <span className="ml-1 text-xs font-medium text-slate-500">· {rule.exam_group || "Other"} · {rule.verified ? "Verified" : "Unverified"}</span></summary>
      <div className="mt-4 space-y-3">
      <div className="flex items-center gap-2"><label className="flex flex-1 items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={rule.verified} onChange={(e) => updateRule(index, { verified: e.target.checked })} /> Mark verified</label><button type="button" aria-label={`Remove ${rule.name}`} onClick={() => setDraft({ ...draft, exams: draft.exams.filter((_, i) => i !== index) })} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 className="size-4" /></button></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={fieldClass}>Exam name<Input value={rule.name} onChange={(e) => updateRule(index, { name: e.target.value })} /></label>
        <label className={fieldClass}>Exam group<select className={selectClass} value={EXAM_GROUPS.some((group) => group.name === rule.exam_group) ? rule.exam_group : "Other"} onChange={(e) => updateRule(index, { exam_group: e.target.value })}><option>Other</option>{EXAM_GROUPS.map((group) => <option key={group.name}>{group.name}</option>)}</select></label>
        <label className={fieldClass}>Match terms (comma-separated)<Input value={rule.match_terms.join(", ")} onChange={(e) => updateRule(index, { match_terms: e.target.value.split(",").map((term) => term.trim()).filter(Boolean) })} /></label>
        <label className={fieldClass}>Minimum age<Input type="number" min={0} max={100} value={rule.min_age ?? ""} onChange={(e) => updateRule(index, { min_age: e.target.value ? Number(e.target.value) : null })} /></label>
        <label className={fieldClass}>Base maximum age<Input type="number" min={0} max={100} value={rule.max_age ?? ""} onChange={(e) => updateRule(index, { max_age: e.target.value ? Number(e.target.value) : null })} /></label>
        <label className={fieldClass}>Minimum qualification<select className={selectClass} value={rule.qualification} onChange={(e) => updateRule(index, { qualification: e.target.value })}><option value="">Not configured</option>{QUALIFICATIONS.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className={fieldClass}>Exact official cutoff date<Input type="date" value={rule.age_cutoff_date} onChange={(e) => updateRule(index, { age_cutoff_date: e.target.value })} /></label>
        <label className={fieldClass}>Annual cutoff (MM-DD)<Input placeholder="08-01" value={rule.cutoff_month_day} onChange={(e) => updateRule(index, { cutoff_month_day: e.target.value })} /></label>
        <label className={fieldClass}>Cutoff rule description<Input placeholder="Age as on 1 August of the exam year" value={rule.cutoff_rule} onChange={(e) => updateRule(index, { cutoff_rule: e.target.value })} /></label>
        <label className={fieldClass}>Official notification cycle<Input placeholder="2026 recruitment" value={rule.official_cycle} onChange={(e) => updateRule(index, { official_cycle: e.target.value })} /></label>
        <label className={`${fieldClass} sm:col-span-2`}>Official notification reference URL<Input type="url" placeholder="https://..." value={rule.official_reference_url} onChange={(e) => updateRule(index, { official_reference_url: e.target.value })} /></label>
        <label className={`${fieldClass} sm:col-span-2`}>Verification notes<Input value={rule.verification_notes} onChange={(e) => updateRule(index, { verification_notes: e.target.value })} /></label>
      </div>
      <p className="text-[11px] text-slate-500">Category-specific maximum ages override base age + relaxation. Leave unknown values blank; use 0 for an official no-relaxation rule and 0 attempts for unlimited.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{EXAM_CATEGORIES.map((category) => <label key={category} className={fieldClass}>Relaxation · {category}<Input type="number" min={0} max={100} placeholder="Blank = not stated" value={rule.category_relaxation_years[category] ?? ""} onChange={(e) => {
        const relax = { ...rule.category_relaxation_years };
        if (e.target.value) relax[category] = Number(e.target.value); else delete relax[category];
        updateRule(index, { category_relaxation_years: relax });
      }} /></label>)}</div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{EXAM_CATEGORIES.map((category) => <label key={category} className={fieldClass}>Max age · {category}<Input type="number" min={0} max={100} placeholder="Use base + relaxation" value={rule.category_max_age[category] ?? ""} onChange={(e) => {
        const categoryMax = { ...rule.category_max_age };
        if (e.target.value) categoryMax[category] = Number(e.target.value); else delete categoryMax[category];
        updateRule(index, { category_max_age: categoryMax });
      }} /></label>)}</div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{EXAM_CATEGORIES.map((category) => <label key={category} className={fieldClass}>Max attempts · {category}<Input type="number" min={0} max={100} placeholder="Blank = not set; 0 = no cap" value={rule.max_attempts[category] ?? ""} onChange={(e) => {
        const maxAttempts = { ...rule.max_attempts };
        if (e.target.value) maxAttempts[category] = Number(e.target.value); else delete maxAttempts[category];
        updateRule(index, { max_attempts: maxAttempts });
      }} /></label>)}</div>
      </div>
    </details>)}</div>
    {!filtered.length && <p className="rounded-lg border border-dashed p-4 text-sm text-slate-500">No exam rules match this search.</p>}
    <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => setDraft({ ...draft, exams: [...draft.exams, defaultRule("New exam")] })}><Plus className="size-4" /> Add exam rule</Button><Button type="button" disabled={save.isPending || !verifiedRulesValid} onClick={() => save.mutate(draft)}>{save.isPending ? "Saving…" : "Save official rules"}</Button></div>
    {!verifiedRulesValid && <p role="alert" className="text-sm text-rose-700">A rule marked verified must include an HTTPS official reference URL and notification cycle.</p>}
  </section>;
}

export function getExamTargetMatch(post: BoardPost, targets: string[]) {
  if (!targets.length) return false;
  const haystack = normalize(`${post.title} ${post.org} ${post.department} ${post.seo_keywords}`);
  return targets.some((target) => {
    const terms = [target, target.replace(/\s*\([^)]*\)/g, " "), ...target.split(/[()/]/)];
    return terms.some((part) => {
      const term = normalize(part.trim());
      return term.length >= 3 && haystack.includes(term);
    });
  });
}

export function isCurrentExamNotification(post: BoardPost) {
  const status = (post.status || "").toLocaleLowerCase();
  const dateText = `${post.title} ${post.release_date || post.post_date} ${post.exam_date} ${post.last_date}`;
  const years = dateText.match(/20\d{2}/g)?.map(Number) ?? [];
  const inWindow = years.some((year) => year === 2026 || year === 2027);
  const activeStatus = ["application open", "closing soon", "upcoming", "admit card released"].includes(status);
  const closedStatus = ["application closed", "examination completed", "result declared"].includes(status);
  const active = activeStatus || (post.is_live && !closedStatus) || (post.last_date >= new Date().toISOString().slice(0, 10) && !!post.last_date);
  return active && inWindow;
}

export function isProfileEligible(post: BoardPost, profile: ExamProfile, rules: EligibilityRules | undefined) {
  const result = rules ? calculateExamEligibility(post, profile, rules) : null;
  return Boolean(result?.eligible);
}

export function DashboardExamRecommendations() {
  const { user, profile, rules } = useProfileAndRules();
  const targets = profile.data?.target_exams ?? [];
  const feed = useInfiniteQuery({
    queryKey: ["dashboard-eligible-exams", targets],
    queryFn: ({ pageParam }) => apiGet<{ items: BoardPost[]; pages: number }>(`/notifications?size=50&sort=deadline&page=${pageParam}`),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (pages.length < last.pages ? pages.length + 1 : undefined),
    enabled: Boolean(user && profile.data?.dob && targets.length),
  });
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = feed;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const items = feed.data?.pages.flatMap((page) => page.items) ?? [];
  const matches = items.filter((post) => isCurrentExamNotification(post)
    && getExamTargetMatch(post, targets)
    && Boolean(profile.data && isProfileEligible(post, profile.data, rules.data)));
  if (!user || !targets.length) return null;
  return <section className="max-w-3xl space-y-3 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm" data-testid="dashboard-eligible-exams">
    <div><h2 className="font-heading text-xl font-bold">Recommended for you</h2><p className="mt-1 text-sm text-slate-500">Open, upcoming, or live 2026–2027 notifications that match your targets and saved profile.</p></div>
    {feed.isLoading && <p className="text-sm text-slate-500">Checking exam notifications…</p>}
    {feed.isError && <p role="alert" className="text-sm text-rose-700">Could not load eligible exam recommendations.</p>}
    <div className="grid gap-2 sm:grid-cols-2">{matches.map((post) => <Link key={post.id} to={`/desk/exam-notifications/${post.slug || post.id}`} className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 text-sm font-semibold text-slate-800 hover:border-emerald-300 hover:bg-emerald-50">{post.title}<span className="mt-1 block text-xs font-medium text-emerald-800">{post.org} · {post.status}</span></Link>)}</div>
    {feed.isFetchingNextPage && <p className="text-xs text-slate-500">Checking more notifications…</p>}
    {!profile.data?.dob && <p className="rounded-lg border border-dashed p-4 text-sm text-slate-600">Add your date of birth to calculate age eligibility for your target exams.</p>}
    {profile.data?.dob && !feed.isLoading && !feed.isFetchingNextPage && !matches.length && <p className="rounded-lg border border-dashed p-4 text-sm text-slate-600">No matching open or upcoming notifications right now. Your profile is saved; check again as notices are published.</p>}
  </section>;
}

