// Hand-written mirrors of the Pydantic models in backend/models/ — nothing infers across the
// HTTP boundary, so this file must change in the same edit as any model change.

export interface UserOut {
  id: string;
  name: string;
  email: string;
  streak_count: number;
  streak_last: string | null;
  xp: number;
  role: "student" | "admin" | "manager" | "partner";
  portal_role?: "partner" | "seller" | "vendor" | "affiliate" | null;
  demo_role?: "student" | "teacher" | "youtuber" | "seller" | "print_partner" | "affiliate" | null;
  is_admin?: boolean;
  created_at: string;
}

export interface AuthResponse {
  token: string;
  user: UserOut;
}

export interface Option {
  key: string;
  text: string;
}

export type CAPriority = "must_read" | "important" | "useful" | "low";

export interface CurrentAffair {
  id: string;
  date: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  priority: CAPriority;
  section: string;
  is_live: boolean;
  updates: LiveUpdate[];
  gs_tags: string[];
  key_points: string[];
  source: string;
  media: MediaItem[];
  cbt_enabled?: boolean;
  allow_early_submit?: boolean;
  created_at: string;
  read?: boolean;
}

export interface QuestionPublic {
  id: string;
  kind: string;
  year: number | null;
  exam: string | null;
  subject: string;
  topic: string | null;
  topic_tag: string | null;
  question_text: string;
  statements: string[];
  options: Option[];
  difficulty: string;
  ca_id: string | null;
  image_url: string | null;
  question_en: string | null;
  question_hi: string | null;
  options_en: Option[];
  options_hi: Option[];
  passage_en: string;
  passage_hi: string;
  passage_group: string;
  chapter: string;
}

export interface Question extends QuestionPublic {
  answer_key: string;
  explanation: string;
  heavy_explanation: string | null;
  source: string | null;
  pyq_source: string | null;
  source_url: string | null;
  trap_note: string | null;
  trap_analysis: string | null;
  created_by: string | null;
}

export interface CurrentAffairDetail {
  affair: CurrentAffair;
  questions: QuestionPublic[];
}

export interface AttemptResult {
  correct: boolean;
  answer_key: string;
  explanation: string;
  source: string | null;
  trap_note: string | null;
  community: Record<string, number>;
  xp_gained: number;
  streak_count: number;
}

export interface TestSeriesOut {
  id: string;
  title: string;
  description: string;
  subject: string;
  subjects: string[];
  kind: string;
  exam_category: string;
  difficulty: string;
  coverage_year_start: number | null;
  coverage_year_end: number | null;
  content_provenance: string;
  duration_mins: number;
  marks_per_q: number;
  negative: number;
  question_count: number;
  course_id: string;
  locked: boolean;
  category_id?: string;
  exam_id?: string;
  subfolder_id?: string;
  node_id?: string;
  sections?: string[];
  exam_template?: "NTA_JEE_NEET" | "SSC_TCS" | "BANKING_IBPS";
  exam_preset?: string;
  timer_mode?: "overall" | "sectional" | "untimed";
  sectional_lock?: boolean;
  sectional_timer_enabled?: boolean;
  sectional_switching_allowed?: boolean;
  section_durations?: Record<string, number>;
  teacher_id?: string;
  creator_slug?: string;
  marks_correct?: number;
  marks_wrong?: number;
  shuffle_sections?: boolean;
  shuffle_questions?: boolean;
  shuffle_options?: boolean;
  enable_onscreen_calculator?: boolean;
  enforce_fullscreen?: boolean;
  cbt_enabled?: boolean;
  allow_pause_test?: boolean;
  allow_early_submit?: boolean;
  source_url?: string;
  pyq_source?: string;
}

export interface TestDetail {
  test: TestSeriesOut;
  questions: QuestionPublic[];
}

export interface ReviewItem {
  question: Question;
  selected: string | null;
  correct: boolean;
}

export interface TestResult {
  id: string;
  test_id: string;
  test_title: string;
  score: number;
  max_score: number;
  correct: number;
  wrong: number;
  unattempted: number;
  accuracy: number;
  time_taken_seconds: number;
  subject_analysis: { subject: string; attempted: number; correct: number; accuracy: number }[];
  rank: number;
  participants: number;
  percentile: number;
  review: ReviewItem[];
  submitted_at: string;
  analytics?: TestAttemptAnalytics;
}

export interface TestAttemptAnalytics {
  overall: { score: number; max_score: number; rank: number; total_participants: number; percentile: number; attempted: number; total_questions: number; correct: number; wrong: number; unattempted: number; accuracy: number; total_time_seconds: number; max_time_seconds: number };
  cutoffs: Record<"UR" | "OBC" | "EWS" | "SC" | "ST", number>;
  cutoff_gap: number;
  sectional_summary: { name: string; score: number; max_score: number; cutoff: number; attempted: number; total: number; correct: number; wrong: number; accuracy: number; time_seconds: number; allocated_seconds: number }[];
  weak_chapters: ChapterAnalytics[];
  strong_chapters: ChapterAnalytics[];
  uncategorized_chapters: ChapterAnalytics[];
  question_bubbles: QuestionBubble[];
  compare: { overall: { you: ComparisonMetric; topper: ComparisonMetric; average: ComparisonMetric }; sections: Record<string, { you: ComparisonMetric; topper: ComparisonMetric; average: ComparisonMetric }> };
  distribution: { label: string; count: number }[];
  rank_marker: { rank: number; score: number; position_pct: number };
  time_trap_questions: DiagnosticQuestion[];
  silly_mistakes: DiagnosticQuestion[];
  accuracy_vs_speed_quadrant: { q_no: number; question_id: string; speed: string; accuracy: string; time_spent: number }[];
  ai_study_plan: string[];
  difficulty_mastery: { difficulty: string; correct_pct: number; attempted: number }[];
  readiness_radar: { axis: string; value: number }[];
  what_if: { score: number; score_gain: number; rank: number };
  question_pace: { q_no: number; you_seconds: number; topper_seconds: number }[];
  question_analysis: { q_no: number; question_id: string; status: "correct" | "wrong" | "skipped"; user_time_seconds: number; topper_time_seconds: number; avg_time_seconds: number; cohort_correct_pct: number; cohort_wrong_pct: number; cohort_skipped_pct: number; running_cumulative_score: number; pace_tag: "Fast & Correct" | "Time Trap" | "Silly Mistake" | "Overtime" | "Skipped"; solution_en: string; solution_hi: string; key_concept: string; shortcut_formula: string }[];
  chapter_mastery: { name: string; correct: number; wrong: number; skipped: number; total: number }[];
  stamina_curve: { q_no: number; rolling_accuracy: number }[];
}
export interface ChapterAnalytics { name: string; correct: number; attempted: number; total: number; correct_pct: number; question_bubbles: QuestionBubble[] }
export interface QuestionBubble { q_no: number; question_id: string; status: "correct" | "wrong" | "skipped"; time_spent: number }
export interface ComparisonMetric { score: number; accuracy: number; correct: number; wrong: number; time_seconds: number }
export interface DiagnosticQuestion { q_no: number; question_id: string; time_spent: number; reason: string }

export interface TestAttemptOut {
  id: string;
  test_id: string;
  test_title: string;
  score: number;
  max_score: number;
  correct: number;
  wrong: number;
  unattempted: number;
  accuracy: number;
  time_taken_seconds: number;
  has_analysis: boolean;
  submitted_at: string;
}

export interface TestAnalyticsOut {
  attempts: number;
  average_accuracy: number;
  average_score_percent: number;
  best_score_percent: number;
  average_time_seconds: number;
  total_time_seconds: number;
  subjects: { subject: string; attempts: number; correct: number; accuracy: number }[];
  score_trend: TrendPoint[];
}

export interface TestUiConfig {
  texts: Record<string, string>;
  category_options: TestFilterOption[];
  subject_options: TestFilterOption[];
  type_options: TestFilterOption[];
  difficulty_options: TestFilterOption[];
  question_plate_background: string;
  question_plate_border: string;
  question_plate_text: string;
  answered_color: string;
  not_answered_color: string;
  marked_color: string;
  not_visited_color: string;
}

export interface TestFilterOption {
  value: string;
  label: string;
}

export interface MainsQuestion {
  id: string;
  date: string;
  paper: string;
  subject: string;
  topic: string;
  question_text: string;
  directive: string;
  marks: number;
  word_limit: number;
  created_at: string;
}

export interface RubricItem {
  criterion: string;
  score: number;
  max: number;
  comment: string;
}

export interface UpgradeItem {
  impact: string;
  title: string;
  detail: string;
  example: string;
}

export interface MainsEvaluation {
  band: number;
  band_label: string;
  rubric: RubricItem[];
  key_findings: string[];
  upgrade_plan: UpgradeItem[];
  summary: string;
}

export interface MainsAnswerOut {
  id: string;
  question: MainsQuestion;
  answer_text: string;
  word_count: number;
  submitted_at: string;
  evaluation: MainsEvaluation;
}

export interface MentorMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface DailyTarget {
  key: string;
  label: string;
  done: number;
  target: number;
}

export interface SubjectStat {
  subject: string;
  attempted: number;
  correct: number;
  accuracy: number;
}

export interface WeeklyStat {
  date: string;
  attempts: number;
  correct: number;
}

export interface DashboardOut {
  user: UserOut;
  exam_date: string;
  days_to_exam: number;
  targets: DailyTarget[];
  weekly: WeeklyStat[];
  subjects: SubjectStat[];
}

export interface MediaItem {
  kind: string; // image | video | audio | pdf
  url: string;
  caption: string;
}

export interface Material {
  id: string;
  title: string;
  description: string;
  subject: string;
  kind: string; // video | audio | pdf | image | article
  url: string;
  thumbnail_url: string;
  body: string;
  course_id: string;
  locked: boolean;
  created_at: string;
}

export interface Banner { title: string; subtitle: string; image_url: string; link: string }
export interface Stat { value: string; label: string }
export interface Testimonial { name: string; air: string; quote: string }

export interface LiveUpdate { time: string; text: string; media_url: string }
export interface BlockItem { title: string; body: string; image_url: string; link: string; tag: string }
export interface Block {
  id: string; type: string; title: string; subtitle: string; body: string; media_url: string;
  button_label: string; button_link: string; bg_color: string; text_color: string; items: BlockItem[]; limit: number; visible: boolean; animation: string;
}
export interface NavItem { label: string; to: string; group: string; highlight: boolean; badge: string }
export interface ProductLink { name: string; url: string }

export interface HeroBannerConfig { id: string; headline: string; subtext: string; media_url: string; media_type: string; cta_text: string; cta_link: string; enabled: boolean; style_3d: boolean }
export interface CountdownConfig { enabled: boolean; title: string; target: string; banner_color: string }
export interface TickerItem { id: string; text: string; link: string; enabled: boolean }
export interface PromoBlockConfig { id: string; title: string; type: string; media_url: string; link: string; enabled: boolean }
export interface LoginSlide { id: string; media_type: "image" | "gif" | "video"; media_url: string; badge: string; headline: string; subtitle: string; highlight: string; active: boolean }
export interface LoginSliderConfig { enabled: boolean; autoplay: boolean; interval_seconds: number; gradient_from: string; gradient_to: string; overlay_color: string; welcome_title: string; welcome_subtitle: string; slides: LoginSlide[] }
export interface FooterLink { id: string; label: string; url: string }
export interface FooterColumn { id: string; title: string; links: FooterLink[] }
export interface FooterSocial { label: string; url: string; icon?: string; icon_url?: string }
export interface FooterConfig { watermark_text: string; glow_color_1: string; glow_color_2: string; watermark_color: string; watermark_glow_color: string; depth_color: string; grid_color: string; background_color: string; text_color: string; spotlight_enabled: boolean; logo_url: string; brand_title: string; subtitle: string; address: string; phone: string; support_email: string; copyright_text: string; columns: FooterColumn[]; socials: FooterSocial[]; highlights: string[] }
export interface ExamNotificationsHeroConfig { title: string; subtitle: string; watermark_text: string; primary_color: string; secondary_color: string; text_color: string; spotlight_color: string; media_type: string; media_url: string; animation_style: string; cursor_glow_enabled: boolean }
export interface BrandHeaderConfig {
  title_text: string; punchline_text: string; monogram: string; logo_image_url: string; favicon_url: string;
  animation_style: "rotating-cube" | "continuous-spin" | "floating-orbit" | "hover-tilt" | "static";
  animation_speed: number; text_hover_animation: "cursor-spotlight" | "gradient-shimmer" | "pop-highlight" | "none";
  logo_gradient_1: string; logo_gradient_2: string; title_color: string; punchline_color: string; spotlight_color: string;
}

export interface SiteSettings {
  brand_name: string;
  cbt_theme?: {
    header_bg: string;
    header_text: string;
    answered_color: string;
    not_answered_color: string;
    marked_color: string;
    save_btn_color: string;
    submit_btn_color: string;
    cbt_font_family: string;
  };
  brand_tag: string;
  logo_url: string;
  brand_header_config: BrandHeaderConfig;
  test_ui_config: TestUiConfig;
  primary_color: string;
  accent_color: string;
  secondary_gradient_color: string;
  navbar_background: string;
  card_background: string;
  live_badge_color: string;
  new_badge_text: string;
  new_badge_visible: boolean;
  new_badge_color: string;
  hero_banners: HeroBannerConfig[];
  countdown: CountdownConfig;
  ticker_items: TickerItem[];
  promo_blocks: PromoBlockConfig[];
  login_slider: LoginSliderConfig;
  footer_config: FooterConfig;
  exam_notifications_hero: ExamNotificationsHeroConfig;
  heading_font: string;
  footer_text: string;
  explore_label: string;
  explore_link: string;
  products: ProductLink[];
  blocks: Block[];
  hero_title: string;
  hero_subtitle: string;
  hero_image_url: string;
  hero_video_url: string;
  hero_style: string;
  exam_chips: BlockItem[];
  contact_phone: string;
  contact_whatsapp: string;
  contact_email: string;
  app_links: ProductLink[];
  nav_items: NavItem[];
  ui_controls?: Record<string, boolean | string | undefined>;
  theme_presets?: {
    default_id: string;
    presets: {
      id: string;
      name: string;
      enabled: boolean;
      primary: string;
      secondary: string;
      accent: string;
      navbar: string;
      card: string;
      background: string;
      text: string;
      font: string;
      heading_font: string;
      surface_style: string;
    }[];
  };
  portal_acl?: Record<string, Record<string, Record<string, boolean>>>;
  mentor_name: string;
  header_cta_label: string;
  header_cta_link: string;
  header_ticker: string;
  hero_badge: string;
  cta_label: string;
  announcement: string;
  banners: Banner[];
  stats: Stat[];
  testimonials: Testimonial[];
}

export interface MediaFile {
  id: string;
  url: string;
  original_filename: string;
  content_type: string;
  size: number;
  created_at: string;
}

export interface PdfDraftQuestion {
  question_text: string;
  options: Option[];
  answer_key: string;
  explanation: string;
  trap_note?: string | null;
  subject: string;
  topic: string | null;
  difficulty: string;
  year: number | null;
}

export interface PdfDraft {
  filename: string;
  pages: number;
  questions: PdfDraftQuestion[];
}

export interface Bucket { label: string; attempted: number; correct: number; accuracy: number }
export interface TrendPoint { label: string; value: number; max: number | null }

export interface StudentAnalytics {
  total_attempts: number;
  total_correct: number;
  accuracy: number;
  xp: number;
  streak: number;
  percentile: number;
  ca_read: number;
  tests_taken: number;
  mains_written: number;
  avg_band: number;
  by_subject: Bucket[];
  by_difficulty: Bucket[];
  by_year: Bucket[];
  weak_topics: Bucket[];
  daily: TrendPoint[];
  test_trend: TrendPoint[];
  mains_trend: TrendPoint[];
  rubric_avg: TrendPoint[];
}

export interface AdminOverview {
  users: number;
  new_users_7d: number;
  attempts: number;
  tests_taken: number;
  mains_answers: number;
  content: Record<string, number>;
  most_missed: Bucket[];
  signups: TrendPoint[];
}

export interface LeaderRow { rank: number; name: string; score: number; max_score: number; is_me: boolean }
export interface Leaderboard { test_id: string; participants: number; rows: LeaderRow[]; my_rank: number | null; my_percentile: number | null }
export interface SectionCount { section: string; count: number }
export interface RevisionStart { test_id: string; question_count: number; subjects: string[] }
export interface NewsQuizOut { date: string; test: TestSeriesOut; stories: string[] }
export interface Board { id: string; name: string; slug: string; tagline: string; color: string; categories: string[]; show_in_nav: boolean; created_at: string }
export interface KV { label: string; value: string }
export interface VacancyRow { post: string; post_name?: string; total: string; eligibility: string }
export interface ImportantLink { label: string; url: string; button_text?: string }
export interface CategoryVacancy { post_name: string; ur: string; ews: string; obc: string; sc: string; st: string; pwd: string; total: string }
export interface CustomSection { id: string; title: string; type: "table" | "text" | "image" | "video"; content: string; media_url: string; rows: Record<string, string>[] }
export interface BoardPost {
  id: string; board_id: string; category: string; title: string; org: string; post_date: string; last_date: string;
  link: string; body: string; media: MediaItem[]; is_new: boolean; is_live: boolean; created_at: string;
  total_posts: string; total_vacancies: string; important_dates: KV[]; fees: KV[]; age_limit: KV[]; vacancies: VacancyRow[]; important_links: ImportantLink[]; category_vacancies: CategoryVacancy[]; application_fee: KV[]; custom_sections: CustomSection[]; admin_edited: boolean;
  slug: string; categories: string[]; department: string; short_description: string; description_html: string;
  image_url: string; image_alt: string; logo_url: string; state: string; publish_at: string | null; featured: boolean; important: boolean;
  status_override: string; release_date: string; application_start: string; fee_last_date: string; correction_window: string;
  admit_card_date: string; exam_date: string; result_date: string; answer_key_date: string; post_names: string[]; qualification: string;
  min_age: string; max_age: string; age_relaxation: string; age_cutoff_date: string; selection_process: string; exam_pattern: string; syllabus: string;
  how_to_apply: string; instructions: string; links: NotifLink[]; documents: NotifDoc[]; meta_title: string; meta_description: string;
  seo_keywords: string; canonical_url: string; source_id: string; source_key: string; source_data: Record<string, string>;
  sync_enabled: boolean; protected_fields: string[]; edited_fields: string[]; status: string; updated_at: string;
}
export interface NotifLink { id: string; type: string; title: string; url: string; color: string; active: boolean; visible: boolean; new_tab: boolean; order: number }
export interface NotifDoc { kind: string; title: string; url: string }
export interface NotifCategory { id: string; name: string; slug: string; description: string; icon_url: string; order: number; enabled: boolean; created_at: string }
export interface NotifSource {
  id: string; name: string; kind: string; url: string; board_id: string; default_category: string; enabled: boolean; auto_publish: boolean;
  last_run: string | null; last_status: string; last_error: string; created_at: string;
}
export interface NotifSettings {
  section_heading: string; section_description: string; home_count: number; page_size: number; show_search: boolean; show_featured: boolean;
  card_show_description: boolean; hidden_categories: string[]; require_approval: boolean; sync_interval_mins: number;
  default_meta_title: string; default_meta_description: string;
}
export interface NotifPage { items: BoardPost[]; total: number; page: number; pages: number }
export interface NotifDetail { post: BoardPost; board: Board | null; related: BoardPost[] }
export interface SyncLog { id: string; source_id: string; source_name: string; at: string; ok: boolean; attempts: number; created: number; updated: number; skipped: number; message: string }
export interface NotifOverview {
  total: number; published: number; drafts: number; pending: number; archived: number; scheduled: number; categories: number;
  upcoming_exams: BoardPost[]; recently_updated: BoardPost[]; last_sync: SyncLog | null; failed_syncs: number; sources: number;
}
export interface BoardPage { board: Board; posts: BoardPost[] }
export interface Course {
  id: string; title: string; subtitle: string; exam: string; kind: string; period: string; price: number; mrp: number;
  thumbnail_url: string; video_url: string; features: string[]; badge: string; published: boolean; includes_premium: boolean;
  ships_kit: boolean; kit_title: string; created_at: string;
}

// models/billing.py
export interface BillingConfig { enabled: boolean; key_id: string; mode: "" | "test" | "live"; demo: boolean; webhook: boolean }
export interface CheckoutOut {
  mode: "order" | "subscription" | "demo" | "coins"; key_id: string; order_id: string; subscription_id: string; amount: number; currency: string;
  name: string; description: string; prefill_name: string; prefill_email: string; original_amount: number; coins_used: number; coin_discount_paise: number;
}
export interface EntitlementOut { course_id: string; course_title: string; kind: string; active: boolean; cancelled: boolean; expires_at: string | null }
export interface AiUsage { mains_used: number; mains_limit: number; mentor_used: number; mentor_limit: number }
export interface MyAccess { premium: boolean; course_ids: string[]; entitlements: EntitlementOut[]; usage: AiUsage }
export interface CourseLessonTest { id: string; title: string; duration_mins: number; question_count: number; locked: boolean }
export interface CourseContents { course_id: string; unlocked: boolean; materials: Material[]; tests: CourseLessonTest[] }
export interface AlertPrefs { exams: string[]; email_alerts: boolean; phone: string; phone_verified: boolean; available_exams: string[]; sms_enabled: boolean }
export interface AlertItem { post: BoardPost; board_slug: string; unread: boolean }
export interface AlertFeed { unread: number; items: AlertItem[] }

// models/store.py
export interface Product {
  id: string; title: string; subtitle: string; description: string; kind: string; price: number; mrp: number;
  image_url: string; weight_grams: number; published: boolean; created_at: string;
}
export interface Address { name: string; phone: string; line1: string; line2: string; city: string; state: string; pincode: string }
export interface CartItemIn { product_id: string; qty: number }
export interface QuoteIn { items: CartItemIn[]; course_id: string; state: string; pincode: string; coins_to_apply?: number }
export interface OrderLine { kind: "product" | "course"; ref_id: string; title: string; qty: number; unit_price: number; amount: number }
export type PayMethodKey = "razorpay" | "upi_qr" | "cod";
export interface PayMethod { key: PayMethodKey; label: string; available: boolean; note: string }
export interface QuoteOut {
  lines: OrderLine[]; subtotal: number; gst_amount: number; delivery_fee: number; delivery_label: string; cod_fee: number; total: number; coin_discount: number;
  needs_shipping: boolean; serviceable: boolean; serviceable_message: string; methods: PayMethod[]; states: string[];
}
export interface OrderIn extends QuoteIn { address: Address; payment_method: PayMethodKey }
export interface OrderPayment { method: PayMethodKey; status: string; demo: boolean; utr: string; customer_utr: string; reject_reason: string }
export interface OrderOut {
  order_id: string; customer_name: string; email: string; lines: OrderLine[]; subtotal: number; gst_amount: number; coin_discount: number; coins_used: number; delivery_fee: number; cod_fee: number;
  total: number; address: Address; needs_shipping: boolean; payment: OrderPayment; shipping_status: string; carrier: string; awb: string; created_at: string;
}
export interface RazorpayOpen { key_id: string; order_id: string; amount: number; name: string; prefill_name: string; prefill_email: string; prefill_contact: string }
export interface UpiQr {
  order_id: string; amount: number; vpa: string; merchant_name: string; upi_uri: string; qr_png: string; expires_at: number;
  time_to_pay_mins: number; verification_mode: string; deep_links: Record<string, string>;
}
export interface PlaceOrderOut { order: OrderOut; razorpay: RazorpayOpen | null; upi: UpiQr | null; demo: boolean }
export interface TrackStep { key: string; label: string; done: boolean; current: boolean }
export interface TimelineEvent { status: string; timestamp: string; description: string }
export interface TrackingOut {
  order_id: string; customer_name: string; total: number; lines: OrderLine[]; needs_shipping: boolean; payment: OrderPayment; status: string;
  carrier: string; carrier_name: string; awb: string; tracking_url: string; rider_name: string; rider_phone: string; hyperlocal: boolean;
  steps: TrackStep[]; timeline: TimelineEvent[]; returns: ReturnsPolicy;
}

// routers/payments_admin.py + lib/pay_settings.py (free-form settings documents)
export interface RazorpaySettings {
  enabled: boolean; mode: "test" | "live"; test_key_id: string; test_key_secret: string; live_key_id: string; live_key_secret: string;
  webhook_secret: string; status_test: string; status_live: string;
}
export type GatewaySettings = Record<string, string | boolean>;
export interface PaymentSettings {
  cod: { enabled: boolean; extra_fee: number; allow_customer_cancellation: boolean };
  india_gateways: { active_provider: string; razorpay: RazorpaySettings } & Record<string, GatewaySettings | RazorpaySettings | string>;
  international_gateways: { active_provider: string } & Record<string, GatewaySettings | string>;
  gokwik: GatewaySettings;
  upi_direct: { enabled: boolean; vpa: string; merchant_name: string; time_to_pay_mins: number; verification_mode: string; webhook_secret: string };
  updated_at?: string;
}
export interface TestResult { success: boolean; message: string; verified?: boolean }
export interface PaymentCallback {
  id: string; provider: string; source: string; received_at: string; signature_status: string; result: string;
  order_id: string | null; amount: number | string | null; utr: string | null;
}
export interface PendingSummary { pending_orders: number; awaiting_review: number; attention_events: number }
export interface ConfirmRow {
  order_id: string; customer_name: string; amount: number; status: string; customer_utr: string; utr: string; txn_ref: string; reject_reason: string; created_at: string;
}

// routers/shipping.py
export interface CarrierField { key: string; label: string; secret: boolean; placeholder: string }
export interface CarrierInfo { key: string; name: string; blurb: string; verify: "real" | "format"; webhook: boolean; fields: CarrierField[] }
export interface CarrierCatalogue { carriers: CarrierInfo[]; states: string[] }
export type CarrierState = Record<string, string | boolean> & { connected: boolean; status: string; last_error: string };
export interface DeliveryCharge {
  charge_id: string; charge_name: string; charge_type: "flat" | "free" | "per_item" | "weight_tier"; charge_amount: number;
  free_above_order_value: number; min_delivery_days: number; max_delivery_days: number;
}
export interface DeliveryGroup { group_id: string; name: string; applies_to: "all_india" | "states"; selected_states: string[]; charges: DeliveryCharge[] }
export interface ReturnsPolicy { enabled: boolean; accept_damaged_wrong_only: boolean; return_window_days: number }
export interface Hyperlocal {
  enabled: boolean; environment: string; api_token: string; store_code: string; store_pincode: string; latitude: number; longitude: number;
  max_radius_km: number; packing_time_mins: number; send_cod_orders: boolean;
  pricing: { base_fare: number; base_covers_first_km: number; then_per_km: number; cod_collection_fee: number; gst_on_freight_pct: number; road_distance_factor: number };
  eta: { rider_dispatch_time_mins: number; riding_time_per_km_mins: number };
}
export interface ShippingSettings {
  stats: { connected_carriers_count: number; hyperlocal_enabled: boolean; pickup_address_configured: boolean; total_shipments_booked: number };
  pickup_address: { label: string; pincode: string; city: string; state: string; address_line_1: string; address_line_2: string; contact_name: string; contact_phone: string };
  courier_partners: Record<string, CarrierState>;
  delivery_charge_groups: DeliveryGroup[];
  serviceable_area: { restrict_pincodes: boolean; allowed_pincodes: string[] };
  hyperlocal_shadowfax: Hyperlocal;
  returns_policy: ReturnsPolicy;
}
export interface ConnectResult extends TestResult { settings: ShippingSettings }
export interface HyperlocalQuote { distance_km: number; road_km: number; freight: number; total: number; eta_mins: number }
export interface ShipCallback { id: string; carrier: string; source: string; received_at: string; auth: string; result: string; order_id: string | null; status: string; raw_status: string | null; awb: string | null }
