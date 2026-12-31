"""Content + practice models — mirror in frontend/src/lib/types.ts."""

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Option(BaseModel):
    key: str
    text: str


class MediaItem(BaseModel):
    kind: str  # image | video | audio | pdf
    url: str
    caption: str = ""


# --- Current affairs ---

class LiveUpdate(BaseModel):
    time: datetime = Field(default_factory=_now)
    text: str
    media_url: str = ""


class CurrentAffair(BaseModel):
    id: str = Field(default_factory=_uuid)
    date: str  # YYYY-MM-DD
    title: str
    summary: str
    body: str
    category: str  # "GS-2", "Prelims Pointer", ...
    priority: str  # must_read | important | useful | low
    section: str = "National"
    is_live: bool = False  # pulsing LIVE tag on the news desk
    updates: list[LiveUpdate] = []  # live-blog timeline, newest first  # National | International | Economy | Polity & Governance | Environment | Science & Tech | Sports & Awards | Editorial
    gs_tags: list[str] = []
    key_points: list[str] = []
    source: str = ""
    media: list[MediaItem] = []
    cbt_enabled: bool = True
    allow_early_submit: bool = True
    created_at: datetime = Field(default_factory=_now)


class CurrentAffairOut(CurrentAffair):
    read: bool = False


class CurrentAffairDetail(BaseModel):
    affair: CurrentAffairOut
    questions: list["QuestionPublic"]


# --- Questions (PYQ / CA-linked / AI-generated) ---

class Question(BaseModel):
    id: str = Field(default_factory=_uuid)
    kind: str  # pyq | ca | ai
    year: int | None = None
    exam: str | None = None
    subject: str
    topic: str | None = None
    topic_tag: str | None = None
    question_text: str
    statements: list[str] = []
    options: list[Option]
    answer_key: str
    explanation: str
    heavy_explanation: str | None = None
    source: str | None = None
    pyq_source: str | None = None
    source_url: str | None = None
    trap_note: str | None = None
    trap_analysis: str | None = None
    difficulty: str = "medium"
    ca_id: str | None = None
    image_url: str | None = None
    question_en: str | None = None
    question_hi: str | None = None
    options_en: list[Option] = []
    options_hi: list[Option] = []
    passage_en: str = ""
    passage_hi: str = ""
    passage_group: str = ""
    chapter: str = ""
    created_by: str | None = None
    created_at: datetime = Field(default_factory=_now)

    @model_validator(mode="before")
    @classmethod
    def populate_legacy_fields(cls, value: object) -> object:
        if not isinstance(value, dict):
            return value
        data = value.copy()
        data["topic"] = data.get("topic") or data.get("topic_tag")
        data["topic_tag"] = data.get("topic_tag") or data.get("topic")
        data["explanation"] = data.get("explanation") or data.get("heavy_explanation")
        data["heavy_explanation"] = data.get("heavy_explanation") or data.get("explanation")
        data["source"] = data.get("source") or data.get("pyq_source")
        data["pyq_source"] = data.get("pyq_source") or data.get("source")
        data["trap_note"] = data.get("trap_note") or data.get("trap_analysis")
        data["trap_analysis"] = data.get("trap_analysis") or data.get("trap_note")
        return data


class QuestionPublic(BaseModel):
    """Question as served while practising — no answer_key, no explanation."""
    id: str
    kind: str
    year: int | None = None
    exam: str | None = None
    subject: str
    topic: str | None = None
    topic_tag: str | None = None
    question_text: str
    statements: list[str] = []
    options: list[Option]
    difficulty: str = "medium"
    ca_id: str | None = None
    image_url: str | None = None
    question_en: str | None = None
    question_hi: str | None = None
    options_en: list[Option] = []
    options_hi: list[Option] = []
    passage_en: str = ""
    passage_hi: str = ""
    passage_group: str = ""
    chapter: str = ""


class AttemptCreate(BaseModel):
    selected: str


class AttemptResult(BaseModel):
    correct: bool
    answer_key: str
    explanation: str
    source: str | None = None
    trap_note: str | None = None
    community: dict[str, int]  # option key -> % of aspirants
    xp_gained: int
    streak_count: int


class ExaminerRequest(BaseModel):
    topic: str
    style: str = "statement"  # statement | assertion | elimination


# --- Test series ---

class TestSeries(BaseModel):
    id: str = Field(default_factory=_uuid)
    title: str
    description: str
    subject: str
    subjects: list[str] = []
    kind: str  # sectional | full | pyq
    exam_category: str = "UPSC CSE (IAS/IPS)"
    difficulty: str = "medium"
    coverage_year_start: int | None = Field(default=None, ge=2011, le=2025)
    coverage_year_end: int | None = Field(default=None, ge=2011, le=2025)
    content_provenance: str = "original_practice"
    duration_mins: int = Field(ge=0, le=600)
    marks_per_q: float = 2.0
    negative: float = 0.66
    question_ids: list[str] = []
    owner_id: str | None = None  # set for a student's personal revision test (hidden from catalog)
    course_id: str = ""  # set → only buyers of that course can open it
    cutoffs: dict[str, float] = {}
    source_url: str = ""
    pyq_source: str = ""
    category_id: str = ""
    exam_id: str = ""
    subfolder_id: str = ""
    node_id: str = ""
    sections: list[str] = []
    sectional_timer_enabled: bool = False
    sectional_lock: bool = False
    timer_mode: Literal["overall", "sectional", "untimed"] = "overall"
    exam_preset: str = "custom"
    section_durations: dict[str, int] = {}
    sectional_switching_allowed: bool = True
    shuffle_sections: bool = False
    shuffle_questions: bool = False
    shuffle_options: bool = False
    enable_onscreen_calculator: bool = False
    enforce_fullscreen: bool = True
    cbt_enabled: bool = True
    allow_pause_test: bool = True
    allow_early_submit: bool = True
    exam_template: str = "NTA_JEE_NEET"
    marks_correct: float = 2.0
    marks_wrong: float = 0.5
    teacher_id: str = ""
    creator_slug: str = ""
    created_at: datetime = Field(default_factory=_now)

    @model_validator(mode="after")
    def normalize_timer_rules(self) -> "TestSeries":
        if "marks_correct" not in self.model_fields_set:
            self.marks_correct = self.marks_per_q
        if "marks_wrong" not in self.model_fields_set:
            self.marks_wrong = self.negative
        # Backfill semantics for tests saved before timer_mode/sectional_lock existed.
        if "timer_mode" not in self.model_fields_set and self.sectional_timer_enabled:
            self.timer_mode = "sectional"
        if "sectional_lock" not in self.model_fields_set and self.sectional_timer_enabled and not self.sectional_switching_allowed:
            self.sectional_lock = True
        if self.timer_mode == "untimed":
            self.duration_mins = 0
            self.sectional_timer_enabled = False
            self.sectional_lock = False
            self.sectional_switching_allowed = True
        elif self.timer_mode == "sectional":
            self.sectional_timer_enabled = True
            if not self.section_durations:
                each = max(1, self.duration_mins // max(1, len(self.sections)))
                self.section_durations = {section: each for section in self.sections}
        else:
            self.sectional_timer_enabled = False
            self.sectional_lock = False
        if self.sectional_lock:
            self.sectional_switching_allowed = False
        return self

    @field_validator("section_durations", mode="before")
    @classmethod
    def parse_section_durations(cls, value: object) -> object:
        if isinstance(value, str):
            import json
            try:
                return json.loads(value)
            except json.JSONDecodeError:
                return {}
        return value


class TestSeriesOut(BaseModel):
    id: str
    title: str
    description: str
    subject: str
    subjects: list[str] = []
    kind: str
    exam_category: str = "UPSC CSE (IAS/IPS)"
    difficulty: str = "medium"
    coverage_year_start: int | None = None
    coverage_year_end: int | None = None
    content_provenance: str = "legacy"
    duration_mins: int
    marks_per_q: float
    negative: float
    question_count: int
    course_id: str = ""
    locked: bool = False
    category_id: str = ""
    exam_id: str = ""
    subfolder_id: str = ""
    node_id: str = ""
    sections: list[str] = []
    sectional_timer_enabled: bool = False
    sectional_lock: bool = False
    timer_mode: str = "overall"
    exam_preset: str = "custom"
    section_durations: dict[str, int] = {}
    sectional_switching_allowed: bool = True
    shuffle_sections: bool = False
    shuffle_questions: bool = False
    shuffle_options: bool = False
    enable_onscreen_calculator: bool = False
    enforce_fullscreen: bool = True
    cbt_enabled: bool = True
    allow_pause_test: bool = True
    allow_early_submit: bool = True
    exam_template: str = "NTA_JEE_NEET"
    marks_correct: float = 2.0
    marks_wrong: float = 0.5
    teacher_id: str = ""
    creator_slug: str = ""
    source_url: str = ""
    pyq_source: str = ""


class TestDetail(BaseModel):
    test: TestSeriesOut
    questions: list[QuestionPublic]


class TestSubmit(BaseModel):
    answers: dict[str, str]  # question_id -> selected key (unanswered omitted)
    time_taken_seconds: int = Field(default=0, ge=0, le=36000)
    answer_key_map: dict[str, dict[str, str]] = {}
    client_attempt_id: str = Field(default="", max_length=120)


class ReviewItem(BaseModel):
    question: Question
    selected: str | None
    correct: bool


class TestSubjectResult(BaseModel):
    subject: str
    attempted: int
    correct: int
    accuracy: float


class TestResult(BaseModel):
    id: str = Field(default_factory=_uuid)
    test_id: str
    test_title: str
    score: float
    max_score: float
    correct: int
    wrong: int
    unattempted: int
    accuracy: float
    time_taken_seconds: int = 0
    subject_analysis: list[TestSubjectResult] = []
    rank: int = 1
    participants: int = 1
    percentile: int = 100
    review: list[ReviewItem]
    submitted_at: datetime = Field(default_factory=_now)


class TestAttemptOut(BaseModel):
    id: str
    test_id: str
    test_title: str
    score: float
    max_score: float
    correct: int
    wrong: int
    unattempted: int
    accuracy: float = 0
    time_taken_seconds: int = 0
    has_analysis: bool = False
    submitted_at: datetime


class TestAnalyticsSubject(BaseModel):
    subject: str
    attempts: int
    correct: int
    accuracy: float


class TestFilterOption(BaseModel):
    value: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=100)

    @field_validator("value", "label")
    @classmethod
    def strip_option_text(cls, value: str) -> str:
        return value.strip()


class TestUiConfig(BaseModel):
    texts: dict[str, str] = Field(default_factory=lambda: {
        "catalog_eyebrow": "Test Series",
        "loading_catalog": "Loading the catalogue",
        "loading_analytics": "Loading your saved results…",
        "catalog_title": "Practice with purpose.",
        "catalog_description": "Timed papers, clear diagnostics, and detailed explanations for every question.",
        "filters_title": "Find your next test",
        "reset_filters": "Reset Filters",
        "category_filter": "Exam category",
        "type_filter": "Test type",
        "subject_filter": "Subject",
        "difficulty_filter": "Difficulty",
        "all_tests": "All tests",
        "attempts_title": "Your test history",
        "analytics_title": "Your test analytics",
        "question_label": "Question",
        "palette_title": "Question Palette",
        "previous": "Previous",
        "mark_review_next": "Mark for Review & Next",
        "clear_response": "Clear Response",
        "save_next": "Save & Next",
        "submit_test": "Submit Test",
        "submit_prompt": "Submit the test?",
        "submit_description": "You answered {answered} of {total} questions. The timer will keep running otherwise — negative marking applies (−{negative} per wrong answer).",
        "solutions_title": "Solutions & Review",
        "explanation_label": "Detailed explanation",
        "trap_label": "Examiner trap",
        "source_label": "PYQ source / concept reference",
        "source_link": "Source link",
        "original_practice_badge": "Original practice",
        "authorized_import_badge": "Authorized source import",
        "study_window_label": "Study window",
        "start_test": "Start Test",
        "view_analysis": "View Analysis",
        "total_marks": "Total marks",
        "negative_marking": "Negative marking",
        "time_taken": "Time taken",
        "subject_breakdown": "Subject-wise performance",
        "tests_attempted": "Tests attempted",
        "average_accuracy": "Average accuracy",
        "average_score": "Average score",
        "best_score": "Best score",
        "average_time": "Average time / test",
        "practice_time": "Practice time",
        "recent_score_trend": "Recent score trend",
        "no_subject_analysis": "Subject analysis appears after your next test.",
        "answered_label": "Answered",
        "marked_label": "Marked",
        "visited_unanswered_label": "Visited, unanswered",
        "not_visited_label": "Not visited",
        "attempted_status": "Attempted",
        "correct_label": "Correct",
        "wrong_label": "Wrong",
        "unattempted_label": "Unattempted",
        "correct_answer_label": "Correct answer",
        "keep_writing": "Keep writing",
        "no_filter_results": "No tests match these filters yet.",
        "catalog_error": "The catalogue could not load — refresh in a moment.",
        "sign_in_history": "Sign in to see your attempt history.",
        "no_attempts": "No attempts yet — your first diagnostic awaits above.",
        "report_prompt": "Briefly describe the issue with this question:",
        "report_success": "Question report sent to the review team",
        "report_error": "Could not send this report — sign in and try again",
        "your_average": "avg",
        "time_remaining": "remaining",
        "saving_submission": "Submitting…",
        "category_upsc": "UPSC CSE (IAS/IPS)",
        "category_state_pcs": "State PCS (RAS/UPPSC/BPSC/MPPSC)",
        "category_ssc": "SSC (CGL/CHSL/CPO)",
        "category_banking": "Banking (IBPS/SBI/RBI)",
        "category_defence": "Defence (CDS/NDA/AFCAT)",
        "category_railways": "Railways (RRB NTPC/Group D)",
        "type_full": "Full-Length Mock",
        "type_sectional": "Subject-Wise",
        "type_pyq": "Official PYQ Paper",
        "type_current_affairs": "Current Affairs Sectional",
        "difficulty_easy": "Easy",
        "difficulty_medium": "Moderate",
        "difficulty_hard": "UPSC Hard",
        "subject_polity": "Polity",
        "subject_history": "History",
        "subject_geography": "Geography",
        "subject_economy": "Economy",
        "subject_science": "Science & Technology",
        "subject_environment": "Environment",
        "subject_quant": "Quantitative Aptitude",
        "subject_reasoning": "Reasoning",
        "subject_english": "English",
        "subject_current_affairs": "Current Affairs",
        "subject_mixed": "Mixed",
        "score_label": "Score",
        "table_test": "Test",
        "table_score": "Score",
        "table_accuracy": "Accuracy",
        "table_time": "Time",
        "table_correct": "Correct",
        "table_wrong": "Wrong",
        "table_date": "Date",
        "unlock_course": "Unlock with course",
        "answered_count": "{count} answered",
        "chart_score": "Score",
        "percent_accuracy": "accuracy",
        "questions_count": "Qs",
        "minutes_unit": "mins",
        "marks_per_question": "/q",
        "sign_in_submit": "Sign in to submit tests",
        "submission_error": "Submission failed — check your connection and retry",
        "loading_saved_analysis": "Loading your saved analysis",
        "setting_paper": "Setting the paper",
        "saved_analysis_error": "This saved test analysis could not load.",
        "test_load_error": "This test could not load.",
        "toggle_language": "Toggle question language",
        "english_label": "English",
        "hindi_label": "हिन्दी",
        "remove_bookmark": "Remove bookmark",
        "bookmark_question": "Bookmark question",
        "report_question": "Report question",
        "question_figure_alt": "Question figure",
        "answered_and_marked": "Answered and marked",
        "result_back": "Back to Test Series",
        "retake_test": "Retake Test",
        "rank_score": "Score",
    })
    category_options: list[TestFilterOption] = Field(default_factory=lambda: [
        TestFilterOption(value="UPSC CSE (IAS/IPS)", label="UPSC CSE (IAS/IPS)"),
        TestFilterOption(value="State PCS (RAS/UPPSC/BPSC/MPPSC)", label="State PCS (RAS/UPPSC/BPSC/MPPSC)"),
        TestFilterOption(value="SSC (CGL/CHSL/CPO)", label="SSC (CGL/CHSL/CPO)"),
        TestFilterOption(value="Banking (IBPS/SBI/RBI)", label="Banking (IBPS/SBI/RBI)"),
        TestFilterOption(value="Defence (CDS/NDA/AFCAT)", label="Defence (CDS/NDA/AFCAT)"),
        TestFilterOption(value="Railways (RRB NTPC/Group D)", label="Railways (RRB NTPC/Group D)"),
    ])
    subject_options: list[TestFilterOption] = Field(default_factory=lambda: [
        TestFilterOption(value=value, label=value)
        for value in [
            "Polity", "History", "Geography", "Economy", "Science & Technology", "Environment",
            "Quantitative Aptitude", "Reasoning", "English", "Current Affairs", "General Awareness",
            "State Special", "Banking Awareness", "Data Interpretation", "General Science", "Static GK",
            "Defence GK", "Mixed",
        ]
    ])
    type_options: list[TestFilterOption] = Field(default_factory=lambda: [
        TestFilterOption(value="full", label="Full-Length Mock"),
        TestFilterOption(value="sectional", label="Subject-Wise"),
        TestFilterOption(value="pyq", label="Official PYQ Paper"),
        TestFilterOption(value="current_affairs", label="Current Affairs Sectional"),
    ])
    difficulty_options: list[TestFilterOption] = Field(default_factory=lambda: [
        TestFilterOption(value="easy", label="Easy"),
        TestFilterOption(value="medium", label="Moderate"),
        TestFilterOption(value="hard", label="UPSC Hard"),
    ])

    @field_validator("category_options", "subject_options", "type_options", "difficulty_options")
    @classmethod
    def require_unique_filter_values(cls, options: list[TestFilterOption]) -> list[TestFilterOption]:
        values = [option.value.strip() for option in options]
        labels = [option.label.strip() for option in options]
        if not options or any(not value for value in values) or any(not label for label in labels):
            raise ValueError("Filter options must have non-empty values and labels")
        if len(values) != len(set(values)):
            raise ValueError("Filter option values must be unique within each list")
        return options
    question_plate_background: str = Field(default="#FFFFFF", pattern=r"^#[0-9a-fA-F]{6}$")
    question_plate_border: str = Field(default="#E2E8F0", pattern=r"^#[0-9a-fA-F]{6}$")
    question_plate_text: str = Field(default="#0F172A", pattern=r"^#[0-9a-fA-F]{6}$")
    answered_color: str = Field(default="#34D399", pattern=r"^#[0-9a-fA-F]{6}$")
    not_answered_color: str = Field(default="#FCA5A5", pattern=r"^#[0-9a-fA-F]{6}$")
    marked_color: str = Field(default="#C4B5FD", pattern=r"^#[0-9a-fA-F]{6}$")
    not_visited_color: str = Field(default="#E2E8F0", pattern=r"^#[0-9a-fA-F]{6}$")


# --- Mains ---

class MainsQuestion(BaseModel):
    id: str = Field(default_factory=_uuid)
    date: str  # YYYY-MM-DD
    paper: str  # GS-1 | GS-2 | GS-3 | GS-4 | Essay
    subject: str
    topic: str
    question_text: str
    directive: str  # Examine | Discuss | ...
    marks: int = 10
    word_limit: int = 250
    created_at: datetime = Field(default_factory=_now)


class MainsSubmit(BaseModel):
    answer_text: str
    lang: str = "en"


class RubricItem(BaseModel):
    criterion: str
    score: int
    max: int
    comment: str


class UpgradeItem(BaseModel):
    impact: str  # high | medium
    title: str
    detail: str
    example: str = ""


class MainsEvaluation(BaseModel):
    band: float
    band_label: str
    rubric: list[RubricItem]
    key_findings: list[str]
    upgrade_plan: list[UpgradeItem]
    summary: str


class MainsAnswerOut(BaseModel):
    id: str = Field(default_factory=_uuid)
    question: MainsQuestion
    answer_text: str
    word_count: int
    submitted_at: datetime = Field(default_factory=_now)
    evaluation: MainsEvaluation


# --- Mentor ---

class MentorChatRequest(BaseModel):
    message: str
    lang: str = "en"


class MentorMessage(BaseModel):
    id: str
    role: str  # user | assistant
    content: str
    created_at: datetime


# --- Dashboard ---

class DailyTarget(BaseModel):
    key: str  # ca | mcq | mains
    label: str
    done: int
    target: int


class SubjectStat(BaseModel):
    subject: str
    attempted: int
    correct: int
    accuracy: int  # percent


class WeeklyStat(BaseModel):
    date: str
    attempts: int
    correct: int


class DashboardOut(BaseModel):
    user: "UserOut"
    exam_date: str
    days_to_exam: int
    targets: list[DailyTarget]
    weekly: list[WeeklyStat]
    subjects: list[SubjectStat]


from models.auth import UserOut  # noqa: E402  (needed by DashboardOut forward ref)

DashboardOut.model_rebuild()


# --- Study material, site settings (admin-editable) ---

class Material(BaseModel):
    id: str = Field(default_factory=_uuid)
    title: str
    description: str = ""
    subject: str = "General"
    kind: str = "video"  # video | audio | pdf | image | article
    url: str = ""  # uploaded file (/api/files/...) or external link (YouTube etc.)
    thumbnail_url: str = ""
    body: str = ""
    course_id: str = ""  # set → lesson of a paid course (locked for non-buyers)
    locked: bool = False  # output only
    created_at: datetime = Field(default_factory=_now)


class Banner(BaseModel):
    title: str
    subtitle: str = ""
    image_url: str = ""
    link: str = ""


class Stat(BaseModel):
    value: str
    label: str


class Testimonial(BaseModel):
    name: str
    air: str = ""
    quote: str


class BlockItem(BaseModel):
    title: str = ""
    body: str = ""
    image_url: str = ""
    link: str = ""
    tag: str = ""  # small extra (subscriber count, emoji icon, price…)


class Block(BaseModel):
    id: str = Field(default_factory=_uuid)
    type: str = "text"  # text | image | video | audio | features | cta | courses
    title: str = ""
    subtitle: str = ""
    body: str = ""
    media_url: str = ""
    button_label: str = ""
    button_link: str = ""
    bg_color: str = "#FFFFFF"
    text_color: str = "#0F172A"
    items: list[BlockItem] = []
    limit: int = 6  # for "notifications" blocks
    visible: bool = True
    animation: str = "fade-up"  # fade-up | slide-left | zoom | none


class ProductLink(BaseModel):
    name: str
    url: str


class NavItem(BaseModel):
    label: str
    to: str
    group: str = "main"  # main | more | hidden
    highlight: bool = False  # glowing pill (e.g. LIVE / NEW)
    badge: str = ""  # tiny tag like "NEW" or "LIVE"


class HeroBannerConfig(BaseModel):
    id: str = Field(default_factory=_uuid)
    headline: str = ""
    subtext: str = ""
    media_url: str = ""
    media_type: str = "image"
    cta_text: str = ""
    cta_link: str = ""
    enabled: bool = True
    style_3d: bool = True


class CountdownConfig(BaseModel):
    enabled: bool = False
    title: str = ""
    target: str = ""
    banner_color: str = "#DC2626"


class TickerItem(BaseModel):
    id: str = Field(default_factory=_uuid)
    text: str = ""
    link: str = ""
    enabled: bool = True


class PromoBlockConfig(BaseModel):
    id: str = Field(default_factory=_uuid)
    title: str = ""
    type: str = "announcement"
    media_url: str = ""
    link: str = ""
    enabled: bool = True


class FooterLink(BaseModel):
    id: str = Field(default_factory=_uuid)
    label: str = ""
    url: str = ""


class FooterColumn(BaseModel):
    id: str = Field(default_factory=_uuid)
    title: str = ""
    links: list[FooterLink] = []


class FooterSocial(BaseModel):
    label: str = ""
    url: str = ""
    icon: str = ""
    icon_url: str = ""


class FooterConfig(BaseModel):
    watermark_text: str = "KALAMROBOT"
    glow_color_1: str = "#38BDF8"
    glow_color_2: str = "#A855F7"
    watermark_color: str = "#E2E8F0"
    watermark_glow_color: str = "#38BDF8"
    depth_color: str = "#64748B"
    grid_color: str = "#FFFFFF"
    background_color: str = "#0B1220"
    text_color: str = "#E2E8F0"
    spotlight_enabled: bool = True
    logo_url: str = ""
    brand_title: str = "KalamRobot"
    subtitle: str = "Government Exam Intelligence"
    address: str = ""
    phone: str = ""
    support_email: str = ""
    copyright_text: str = "All rights reserved."
    columns: list[FooterColumn] = []
    socials: list[FooterSocial] = []
    highlights: list[str] = []


class ExamNotificationsHeroConfig(BaseModel):
    title: str = "Exam Notifications"
    subtitle: str = "Jobs, admit cards, results and answer keys – updated daily."
    watermark_text: str = "EXAM NOTIFICATIONS"
    primary_color: str = "#BE123C"
    secondary_color: str = "#0F172A"
    text_color: str = "#FFFFFF"
    spotlight_color: str = "#FB7185"
    media_type: str = "gradient"
    media_url: str = ""
    animation_style: str = "spotlight"
    cursor_glow_enabled: bool = True


class LoginSlide(BaseModel):
    id: str = Field(default_factory=_uuid)
    media_type: str = "image"
    media_url: str = ""
    badge: str = ""
    headline: str = ""
    subtitle: str = ""
    highlight: str = ""
    active: bool = True


class LoginSliderConfig(BaseModel):
    enabled: bool = True
    autoplay: bool = True
    interval_seconds: int = 5
    gradient_from: str = "#0F172A"
    gradient_to: str = "#0369A1"
    overlay_color: str = "#0F172A"
    welcome_title: str = "Begin your ascent."
    welcome_subtitle: str = "Streaks, targets and pattern intelligence — saved to your account."
    slides: list[LoginSlide] = [
        LoginSlide(id="login-live-current-affairs", media_type="image", badge="LIVE CURRENT AFFAIRS", headline="News that matters for exams.", subtitle="Priority-filtered daily updates, explainers and linked questions.", highlight="Updated continuously"),
        LoginSlide(id="login-real-time-alerts", media_type="image", badge="REAL-TIME EXAM ALERTS", headline="Never miss an important update.", subtitle="Track jobs, admit cards, results and admissions in one desk.", highlight="One tap follows"),
        LoginSlide(id="login-ai-mentor", media_type="image", badge="AI MENTOR & MAINS", headline="Mains evaluation in minutes.", subtitle="Rubrics, examiner insights and an always-on AI mentor.", highlight="7-point rubric"),
        LoginSlide(id="login-test-series", media_type="image", badge="ALL-INDIA TEST SERIES", headline="Practice under real exam pressure.", subtitle="Timed mocks, instant analysis and performance trends.", highlight="Live rankings"),
    ]


class BrandHeaderConfig(BaseModel):
    title_text: str = Field(default="", max_length=80)
    punchline_text: str = Field(default="", max_length=120)
    monogram: str = Field(default="K", max_length=4)
    logo_image_url: str = Field(default="", max_length=1000)
    favicon_url: str = Field(default="", max_length=1000)
    animation_style: Literal["rotating-cube", "continuous-spin", "floating-orbit", "hover-tilt", "static"] = "rotating-cube"
    animation_speed: float = Field(default=1.0, ge=0.3, le=3.0)
    text_hover_animation: Literal["cursor-spotlight", "gradient-shimmer", "pop-highlight", "none"] = "cursor-spotlight"
    logo_gradient_1: str = Field(default="#0EA5E9", pattern=r"^#[0-9a-fA-F]{6}$")
    logo_gradient_2: str = Field(default="#8B5CF6", pattern=r"^#[0-9a-fA-F]{6}$")
    title_color: str = Field(default="#0F172A", pattern=r"^#[0-9a-fA-F]{6}$")
    punchline_color: str = Field(default="#D97706", pattern=r"^#[0-9a-fA-F]{6}$")
    spotlight_color: str = Field(default="#22D3EE", pattern=r"^#[0-9a-fA-F]{6}$")

    @field_validator("logo_image_url", "favicon_url")
    @classmethod
    def safe_image_url(cls, value: str) -> str:
        value = value.strip()
        if value and not (value.startswith("https://") or (value.startswith("/") and not value.startswith("//"))):
            raise ValueError("Brand images must use HTTPS or a same-site absolute path")
        return value


class SiteSettings(BaseModel):
    brand_name: str = "KalamRobot"
    brand_tag: str = "UPSC CSE · AI"
    logo_url: str = ""
    brand_header_config: BrandHeaderConfig = Field(default_factory=BrandHeaderConfig)
    test_ui_config: TestUiConfig = Field(default_factory=TestUiConfig)
    primary_color: str = "#0284C7"
    accent_color: str = "#059669"
    secondary_gradient_color: str = "#8B5CF6"
    navbar_background: str = "#FFFFFF"
    card_background: str = "#FFFFFF"
    live_badge_color: str = "#E11D48"
    new_badge_text: str = "NEW"
    new_badge_visible: bool = True
    new_badge_color: str = "#F59E0B"
    hero_banners: list[HeroBannerConfig] = []
    countdown: CountdownConfig = CountdownConfig()
    ticker_items: list[TickerItem] = []
    promo_blocks: list[PromoBlockConfig] = []
    login_slider: LoginSliderConfig = LoginSliderConfig()
    footer_config: FooterConfig = FooterConfig(
        columns=[
            FooterColumn(title="Pages", links=[FooterLink(label="Current Affairs", url="/current-affairs"), FooterLink(label="Exam Notifications", url="/desk/exam-notifications"), FooterLink(label="Test Series", url="/test-series"), FooterLink(label="Login", url="/login")]),
            FooterColumn(title="Exam Help", links=[FooterLink(label="Mains PYQ Practice", url="/pyq-practice"), FooterLink(label="AI Examiner", url="/ai-examiner"), FooterLink(label="AI Mentor", url="/ai-mentor"), FooterLink(label="Study Material", url="/study-material")]),
            FooterColumn(title="Policies", links=[FooterLink(label="Privacy Policy", url="/privacy"), FooterLink(label="Terms & Conditions", url="/terms"), FooterLink(label="Disclaimer", url="/disclaimer"), FooterLink(label="Refund / Support", url="/support")]),
        ],
        socials=[FooterSocial(label="YouTube", url="#"), FooterSocial(label="Telegram", url="#"), FooterSocial(label="Instagram", url="#"), FooterSocial(label="X / Twitter", url="#"), FooterSocial(label="WhatsApp", url="#")],
        highlights=["Live exam alerts", "AI-powered prep", "Daily current affairs"],
    )
    exam_notifications_hero: ExamNotificationsHeroConfig = ExamNotificationsHeroConfig()
    heading_font: str = "Lora Variable"
    footer_text: str = "An independent study aid for all government exams."
    explore_label: str = "Explore more features"
    explore_link: str = "/courses"
    products: list[ProductLink] = []
    blocks: list[Block] = []
    hero_title: str = "Your Journey to LBSNAA Starts Today"
    hero_subtitle: str = "Your personal AI mentor for UPSC — daily current affairs, 15+ years of PYQ patterns, AI-evaluated mains answers and a mentor that never sleeps."
    hero_image_url: str = ""
    hero_video_url: str = ""
    hero_style: str = "spotlight"  # spotlight (dark, video/presenter) | classic (sky arc + LBSNAA)
    exam_chips: list[BlockItem] = []  # "Choose your exam" chips in the hero
    contact_phone: str = ""
    contact_whatsapp: str = ""
    contact_email: str = ""
    app_links: list[ProductLink] = []  # uploaded / external mp4 → animated hero background
    nav_items: list[NavItem] = []  # empty → app's default menu
    ui_controls: dict[str, bool | str] = Field(default_factory=dict)
    theme_presets: dict[str, Any] = Field(default_factory=dict)
    portal_acl: dict[str, Any] = Field(default_factory=dict)
    mentor_name: str = "Kalam Sir"  # AI mentor's display name (chat box, headings)
    header_cta_label: str = "Explore Courses"
    header_cta_link: str = "/courses"
    header_ticker: str = ""  # scrolling strip above the header (blank = hidden)
    hero_badge: str = "6 Lakh+ MCQs practised last month"
    cta_label: str = "Get Started Free"
    announcement: str = ""
    banners: list[Banner] = []
    stats: list[Stat] = []
    testimonials: list[Testimonial] = []
    cbt_theme: dict[str, str] = {
        "header_bg": "#0c4a6e",
        "header_text": "#ffffff",
        "answered_color": "#16a34a",
        "not_answered_color": "#dc2626",
        "marked_color": "#7c3aed",
        "save_btn_color": "#15803d",
        "submit_btn_color": "#0284c7",
        "cbt_font_family": "Inter",
    }


class MediaFile(BaseModel):
    id: str
    url: str
    original_filename: str
    content_type: str
    size: int
    created_at: datetime


# --- PDF → test ---

class PdfDraftQuestion(BaseModel):
    question_text: str
    options: list[Option]
    answer_key: str
    explanation: str = ""
    trap_note: str | None = None
    subject: str = "General"
    topic: str | None = None
    difficulty: str = "medium"
    year: int | None = None


class PdfDraft(BaseModel):
    filename: str
    pages: int
    questions: list[PdfDraftQuestion]


class PdfSaveRequest(BaseModel):
    title: str
    description: str = ""
    subject: str = "Mixed"
    kind: str = "sectional"
    exam_category: str = "UPSC CSE (IAS/IPS)"
    difficulty: str = "medium"
    duration_mins: int = 30
    marks_per_q: float = 2.0
    negative: float = 0.66
    questions: list[PdfDraftQuestion]


# --- Analytics ---

class Bucket(BaseModel):
    label: str
    attempted: int
    correct: int
    accuracy: int


class TrendPoint(BaseModel):
    label: str
    value: float
    max: float | None = None


class TestAnalyticsOut(BaseModel):
    attempts: int
    average_accuracy: float
    average_score_percent: float
    best_score_percent: float
    average_time_seconds: int
    total_time_seconds: int
    subjects: list[TestAnalyticsSubject]
    score_trend: list[TrendPoint]


class StudentAnalytics(BaseModel):
    total_attempts: int
    total_correct: int
    accuracy: int
    xp: int
    streak: int
    percentile: int
    ca_read: int
    tests_taken: int
    mains_written: int
    avg_band: float
    by_subject: list[Bucket]
    by_difficulty: list[Bucket]
    by_year: list[Bucket]
    weak_topics: list[Bucket]
    daily: list[TrendPoint]
    test_trend: list[TrendPoint]
    mains_trend: list[TrendPoint]
    rubric_avg: list[TrendPoint]


class AdminOverview(BaseModel):
    users: int
    new_users_7d: int
    attempts: int
    tests_taken: int
    mains_answers: int
    content: dict[str, int]
    most_missed: list[Bucket]
    signups: list[TrendPoint]


class LeaderRow(BaseModel):
    rank: int
    name: str
    score: float
    max_score: float
    is_me: bool = False


class Leaderboard(BaseModel):
    test_id: str
    participants: int
    rows: list[LeaderRow]
    my_rank: int | None = None
    my_percentile: int | None = None


class SectionCount(BaseModel):
    section: str
    count: int


class NewsQuizOut(BaseModel):
    date: str
    test: "TestSeriesOut"
    stories: list[str]


# --- Duplicable desks (e.g. Sarkari exam notifications) ---

class Board(BaseModel):
    id: str = Field(default_factory=_uuid)
    name: str
    slug: str
    tagline: str = ""
    color: str = "#B91C1C"
    categories: list[str] = []
    show_in_nav: bool = True
    created_at: datetime = Field(default_factory=_now)


class KV(BaseModel):
    label: str
    value: str = ""


class VacancyRow(BaseModel):
    post: str
    total: str = ""
    eligibility: str = ""
    post_name: str = ""


class NotifLink(BaseModel):
    id: str = Field(default_factory=_uuid)
    type: str = "Other Important Links"
    title: str
    url: str
    color: str = "#0284C7"
    active: bool = True
    visible: bool = True
    new_tab: bool = True
    order: int = 0


class NotifDoc(BaseModel):
    kind: str = "Official Notification"  # Official Notification | Admit Card | Syllabus | Other
    title: str = ""
    url: str


class ImportantLink(BaseModel):
    label: str
    url: str
    button_text: str = "Click Here"


class CategoryVacancy(BaseModel):
    post_name: str = ""
    ur: str = ""
    ews: str = ""
    obc: str = ""
    sc: str = ""
    st: str = ""
    pwd: str = ""
    total: str = ""


class CustomSection(BaseModel):
    id: str = Field(default_factory=_uuid)
    title: str = ""
    type: str = "text"
    content: str = ""
    media_url: str = ""
    rows: list[dict] = []


class BoardPost(BaseModel):
    id: str = Field(default_factory=_uuid)
    board_id: str
    category: str  # primary category (box)
    title: str
    org: str = ""
    post_date: str = ""
    last_date: str = ""
    link: str = ""
    body: str = ""
    media: list[MediaItem] = []
    is_new: bool = True
    is_live: bool = False
    total_posts: str = ""
    total_vacancies: str = ""
    important_dates: list[KV] = []
    fees: list[KV] = []
    age_limit: list[KV] = []
    vacancies: list[VacancyRow] = []
    important_links: list[ImportantLink] = []
    category_vacancies: list[CategoryVacancy] = []
    application_fee: list[KV] = []
    admin_edited: bool = False
    custom_sections: list[CustomSection] = []
    # --- full notification system ---
    slug: str = ""
    categories: list[str] = []  # extra categories (multi-assign)
    department: str = ""
    short_description: str = ""
    description_html: str = ""  # sanitized rich text
    image_url: str = ""
    image_alt: str = ""
    logo_url: str = ""
    state: str = "published"  # draft | pending | published | rejected | archived | trash
    publish_at: datetime | None = None  # scheduled publication
    featured: bool = False
    important: bool = False
    status_override: str = ""
    release_date: str = ""  # dates are YYYY-MM-DD (free text allowed; only ISO dates drive status)
    application_start: str = ""
    fee_last_date: str = ""
    correction_window: str = ""
    admit_card_date: str = ""
    exam_date: str = ""
    result_date: str = ""
    answer_key_date: str = ""
    post_names: list[str] = []
    qualification: str = ""
    min_age: str = ""
    max_age: str = ""
    age_relaxation: str = ""
    age_cutoff_date: str = ""
    selection_process: str = ""
    exam_pattern: str = ""
    syllabus: str = ""
    how_to_apply: str = ""
    instructions: str = ""
    links: list[NotifLink] = []
    documents: list[NotifDoc] = []
    meta_title: str = ""
    meta_description: str = ""
    seo_keywords: str = ""
    canonical_url: str = ""
    source_id: str = ""
    source_key: str = ""  # dedupe key for imported items
    source_data: dict = {}  # original imported values (never shown publicly)
    sync_enabled: bool = True
    protected_fields: list[str] = []  # never overwritten by sync
    edited_fields: list[str] = []  # admin-edited → protected unless explicitly released
    status: str = ""  # computed, output only
    updated_at: datetime = Field(default_factory=_now)
    created_at: datetime = Field(default_factory=_now)


class BoardPage(BaseModel):
    board: Board
    posts: list[BoardPost]


# --- Courses & subscriptions ---

class Course(BaseModel):
    id: str = Field(default_factory=_uuid)
    title: str
    subtitle: str = ""
    exam: str = "UPSC"
    kind: str = "course"  # course | subscription
    period: str = ""  # e.g. "/month" for subscriptions
    price: float = 0
    mrp: float = 0
    thumbnail_url: str = ""
    video_url: str = ""
    features: list[str] = []
    badge: str = ""
    published: bool = True
    includes_premium: bool = False  # unlocks unlimited AI Mentor + Mains evaluation
    ships_kit: bool = False  # one-time course that also delivers a printed kit → checkout with address
    kit_title: str = ""
    created_at: datetime = Field(default_factory=_now)


class NotifCategory(BaseModel):
    id: str = Field(default_factory=_uuid)
    name: str
    slug: str = ""
    description: str = ""
    icon_url: str = ""
    order: int = 0
    enabled: bool = True
    created_at: datetime = Field(default_factory=_now)


class NotifSource(BaseModel):
    id: str = Field(default_factory=_uuid)
    name: str
    kind: str = "rss"  # rss | atom (authorized feeds only)
    url: str
    board_id: str = ""
    default_category: str = "Important Updates"
    enabled: bool = True
    auto_publish: bool = False  # False → imported items wait in Pending Approvals
    last_run: datetime | None = None
    last_status: str = ""
    last_error: str = ""
    created_at: datetime = Field(default_factory=_now)


class NotifSettings(BaseModel):
    section_heading: str = "Latest Exam Notifications"
    section_description: str = "Jobs, admit cards, results and answer keys — updated daily."
    home_count: int = 8
    page_size: int = 12
    show_search: bool = True
    show_featured: bool = True
    card_show_description: bool = True
    hidden_categories: list[str] = []
    require_approval: bool = True
    sync_interval_mins: int = 30
    default_meta_title: str = ""
    default_meta_description: str = ""


class NotifPage(BaseModel):
    items: list[BoardPost]
    total: int
    page: int
    pages: int


class NotifDetail(BaseModel):
    post: BoardPost
    board: Board | None = None
    related: list[BoardPost] = []


class NotifOverview(BaseModel):
    total: int
    published: int
    drafts: int
    pending: int
    archived: int
    scheduled: int
    categories: int
    upcoming_exams: list[BoardPost]
    recently_updated: list[BoardPost]
    last_sync: dict | None = None
    failed_syncs: int
    sources: int


class SyncLog(BaseModel):
    id: str
    source_id: str
    source_name: str
    at: datetime
    ok: bool
    attempts: int
    created: int = 0
    updated: int = 0
    skipped: int = 0
    message: str = ""
