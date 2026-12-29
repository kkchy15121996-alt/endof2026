import { describe, expect, it } from "vitest";
import type { BoardPost } from "@/lib/types";
import type { EligibilityRules, ExamProfile } from "./ExamEligibility";
import { calculateExactAge, calculateExamEligibility, getExamTargetMatch } from "./ExamEligibility";

const profile = (patch: Partial<ExamProfile> = {}): ExamProfile => ({
  dob: "1994-09-10", category: "OBC", gender: "Prefer not to say", qualification: "Graduate",
  home_state: "", target_exams: ["UPSC CSE"], used_attempts: { upsccse: 2 }, ...patch,
});

const rules: EligibilityRules = {
  default_relaxation_years: { "General / UR": 0, EWS: 0, OBC: 3, SC: 5, ST: 5, PwD: 10 },
  exams: [{
    id: "upsc-cse", name: "UPSC CSE", exam_group: "Civil Services & State PCS", match_terms: ["Civil Services Examination"],
    min_age: 21, max_age: 32, qualification: "Graduate", age_cutoff_date: "",
    cutoff_month_day: "", cutoff_rule: "", category_relaxation_years: { OBC: 3 },
    category_max_age: {}, max_attempts: { "General / UR": 6, EWS: 6, OBC: 9, SC: 0, ST: 0, PwD: null },
    official_reference_url: "https://upsc.gov.in/notice", official_cycle: "2026", verified: true, verification_notes: "",
  }],
};

function notification(patch: Partial<BoardPost> = {}): BoardPost {
  return {
    id: "post-1", title: "UPSC CSE 2027", org: "UPSC", department: "", seo_keywords: "",
    age_cutoff_date: "2026-08-01", exam_date: "", last_date: "", min_age: "21", max_age: "32",
    qualification: "Graduate",
    ...patch,
  } as BoardPost;
}

describe("exam eligibility calculations", () => {
  it("calculates exact years, months, and days as of the cutoff", () => {
    expect(calculateExactAge("2000-01-01", "2026-12-29")).toEqual({ years: 26, months: 11, days: 28 });
  });

  it("applies category relaxation and subtracts used attempts from the exam cap", () => {
    const result = calculateExamEligibility(notification(), profile(), rules);
    expect(result).toMatchObject({ known: true, eligible: true, maxAge: 35, remaining: 7, lastYear: 2030 });
  });

  it("marks candidates over the category-adjusted maximum age ineligible", () => {
    const result = calculateExamEligibility(notification(), profile({
      dob: "1993-07-30", category: "General / UR", used_attempts: { upsccse: 5 },
    }), rules);
    expect(result).toMatchObject({ known: true, eligible: false, maxAge: 32, remaining: 1 });
    expect(result?.reasons.join(" ")).toContain("Maximum age is 32 years");
  });

  it("does not claim eligibility when the notification has no usable criteria", () => {
    const result = calculateExamEligibility(notification({
      min_age: "", max_age: "", qualification: "", title: "Admissions open",
    }), profile(), { default_relaxation_years: {}, exams: [] });
    expect(result).toMatchObject({ known: false, eligible: false });
  });

  it("uses notice cutoff and post-wise category limits before the verified registry", () => {
    const result = calculateExamEligibility(notification({
      age_cutoff_date: "",
      min_age: "",
      max_age: "",
      age_limit: [
        { label: "Age Limit as on", value: "01/08/2026" },
        { label: "Minimum age", value: "21 years" },
        { label: "Maximum age", value: "32 years" },
        { label: "OBC age limit", value: "35 years" },
      ],
      age_relaxation: "OBC candidates: maximum 8 attempts",
    }), profile(), rules);
    expect(result).toMatchObject({
      cutoff: "2026-08-01",
      cutoffSource: "Age cutoff extracted from notification",
      maxAge: 35,
      categoryMaxSource: "Notification category limit",
      attemptLimit: 8,
      attemptSource: "Notification",
      known: true,
    });
  });

  it("does not treat unverified registry numbers or baseline relaxation as an eligibility decision", () => {
    const unverifiedRules: EligibilityRules = {
      default_relaxation_years: { OBC: 3 },
      exams: [{ ...rules.exams[0], verified: false, official_reference_url: "", official_cycle: "" }],
    };
    const result = calculateExamEligibility(notification(), profile(), unverifiedRules);
    expect(result).toMatchObject({ known: false, eligible: false, maxAge: null, baseMax: 32, attemptConfigured: false });
  });

  it("does not use an exam date as a substitute for an official age cutoff", () => {
    const result = calculateExamEligibility(notification({
      age_cutoff_date: "",
      exam_date: "2026-11-01",
    }), profile(), rules);
    expect(result).toMatchObject({
      cutoffAuthoritative: false,
      cutoffSource: "Today estimate (official cutoff not found)",
      known: false,
      eligible: false,
    });
  });

  it("matches grouped all-India target names against notice titles", () => {
    expect(getExamTargetMatch(notification(), ["UPSC CSE (IAS/IPS/IFS)"])).toBe(true);
    expect(getExamTargetMatch(notification({ title: "SSC CGL Recruitment" }), ["UPSC CSE (IAS/IPS/IFS)"])).toBe(false);
  });
});
