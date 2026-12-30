export type AuthStageHighlight = { title: string; subtitle: string };

export type AuthStageSettings = {
  style: "minimal_gradient" | "exam_stats" | "custom_image";
  background_image_url: string;
  default_tab: "login" | "signup";
  login_title: string;
  login_subtitle: string;
  card_accent_color: string;
  default_auth_tab: "phone" | "email" | "password";
  show_side_motto_cards: boolean;
  motto_badge: string;
  motto_headline: string;
  motto_subtext: string;
  side_highlights: AuthStageHighlight[];
};

export const DEFAULT_AUTH_STAGE: AuthStageSettings = {
  style: "minimal_gradient",
  background_image_url: "",
  default_tab: "login",
  login_title: "Welcome to {brand_name}",
  login_subtitle: "Your learning journey, all in one place",
  card_accent_color: "#0EA5E9",
  default_auth_tab: "phone",
  show_side_motto_cards: true,
  motto_badge: "INDIA'S EXAM COMMAND CENTER",
  motto_headline: "Your next rank\nstarts here.",
  motto_subtext: "A focused home for smarter practice, sharper revision, and your next big result.",
  side_highlights: [
    { title: "Exact NTA & TCS iON CBT Engine", subtitle: "Practice in an exam-ready test flow." },
    { title: "AI Mistake Surgery & Rank Analytics", subtitle: "Turn every wrong answer into a clear next step." },
    { title: "1,12,000+ Serious Aspirants", subtitle: "A growing community working toward the same goal." },
    { title: "60-Sec Exam Reels + 5-Q Daily Quiz", subtitle: "Quick revision loops that fit into every day." },
  ],
};
