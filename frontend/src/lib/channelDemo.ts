import type { TeacherBatch } from "@/components/TeacherBatchExplorer";

export type DemoQuizQuestion = {
  prompt: string;
  options: string[];
  answer: number;
};
export const DEMO_QUIZ_QUESTIONS: DemoQuizQuestion[] = [
  { prompt: "A value increases from 80 to 100. What is the percentage increase?", options: ["20%", "25%", "30%", "40%"], answer: 1 },
  { prompt: "Choose the word closest in meaning to “concise”.", options: ["Brief", "Unclear", "Ordinary", "Careless"], answer: 0 },
  { prompt: "If all roses are flowers and some flowers fade quickly, which statement must be true?", options: ["All roses fade quickly", "Some roses fade quickly", "All roses are flowers", "No flowers are roses"], answer: 2 },
  { prompt: "Which institution audits the accounts of the Union Government of India?", options: ["UPSC", "CAG", "NITI Aayog", "Finance Commission"], answer: 1 },
  { prompt: "What is the next number in the sequence 3, 8, 15, 24, ...?", options: ["30", "32", "35", "36"], answer: 2 },
];

const shortTitles = [
  "Fast percentage tricks for SSC CGL",
  "One-minute syllogism challenge",
  "Spot the grammar error",
  "Indian Polity: a quick revision",
  "Ratio and proportion shortcut",
  "Reasoning: number series sprint",
  "Vocabulary for competitive exams",
  "General Studies rapid-fire facts",
];
const subjects = ["Quant", "Reasoning", "English", "GS"];

export const demoCreatorSlug = "exam-crackers-official";

export function createChannelDemoStorefront() {
  const tests = Array.from({ length: 32 }, (_, index) => {
    const subject = subjects[index % subjects.length];
    return {
      id: `demo-cbt-${index + 1}`,
      title: `${subject} Mock Test ${String(index + 1).padStart(2, "0")}`,
      subject,
      duration_mins: 20,
      question_count: 25,
      node_id: `demo-folder-${subject.toLowerCase()}`,
      creator_slug: demoCreatorSlug,
    };
  });
  const folders = subjects.map((subject) => ({
    id: `demo-folder-${subject.toLowerCase()}`,
    name: subject,
    subject,
    node_type: "subject",
  }));
  const reels = shortTitles.map((title, index) => {
    const videoId = `ecDemo${String(index + 1).padStart(2, "0")}aXY`;
    return {
      id: `demo-short-${index + 1}`,
      title,
      video_url: `https://www.youtube.com/shorts/${videoId}`,
      thumbnail_url: `https://i.ytimg.com/vi_webp/${videoId}/hqdefault.webp`,
      media_type: "youtube_short",
      category: subjects[index % subjects.length],
      teacher_slug: demoCreatorSlug,
      views_count: 18500 + index * 3270,
      linked_cbt_test_id: tests[index].id,
      quiz_questions: DEMO_QUIZ_QUESTIONS,
      demo: true,
    };
  });
  const batches: TeacherBatch[] = [
    { id: "demo-batch-quant", title: "Quant Foundation: SSC & Banking", description: "A structured practice course with concept lessons, timed drills, and weekly mock tests.", mrp: 2499, offer_price: 999, category: "SSC & Banking", sub_category: "Quantitative Aptitude", modules: [{ title: "Arithmetic foundations" }, { title: "Percentages, profit and loss" }, { title: "Timed mock practice" }], lessons: [], coin_discount_allowed: true },
    { id: "demo-batch-reasoning", title: "Reasoning Masterclass", description: "Build speed and accuracy across verbal and non-verbal reasoning.", mrp: 1999, offer_price: 799, category: "SSC & Banking", sub_category: "Reasoning", modules: [{ title: "Series and analogy" }, { title: "Syllogism and puzzles" }], lessons: [], coin_discount_allowed: true },
    { id: "demo-batch-english", title: "English Exam Booster", description: "Grammar, vocabulary, reading practice, and compact revision plans.", mrp: 1499, offer_price: 599, category: "All Exams", sub_category: "English", modules: [{ title: "Core grammar" }, { title: "Vocabulary and usage" }], lessons: [], coin_discount_allowed: true },
    { id: "demo-batch-gs", title: "General Studies Sprint", description: "Focused GS revision and practice for SSC, Railways, and state exams.", mrp: 1799, offer_price: 699, category: "All Exams", sub_category: "General Studies", modules: [{ title: "Polity and history" }, { title: "Science and current affairs" }], lessons: [], coin_discount_allowed: true },
  ];
  const articles = [
    { id: "demo-post-1", title: "A 30-day plan for SSC CGL revision", subject: "Study Plan", summary: "Make each revision session measurable with focused practice blocks.", content: "Alternate concept review with timed questions. Keep an error log, revisit weak topics every week, and protect one full mock-test session in your schedule." },
    { id: "demo-post-2", title: "How to review a mock test", subject: "Test Strategy", summary: "Turn wrong answers into a practical next step.", content: "Classify each miss as a concept gap, a reading error, or a time-management issue. Re-solve it after a short break, then schedule a similar question for spaced revision." },
    { id: "demo-post-3", title: "Five small habits for exam-day accuracy", subject: "Exam Tips", summary: "Build a steady, repeatable approach.", content: "Read the full question, eliminate deliberately, track time by section, save answers before moving on, and reserve time to review marked questions." },
  ];
  return {
    creator: {
      slug: demoCreatorSlug,
      name: "Exam Crackers Official",
      brand_name: "Exam Crackers Official",
      bio: "Practical exam preparation, quick lessons, and focused CBT mock tests for government-exam aspirants.",
      tagline: "Learn smarter. Practice with purpose. Crack your exam.",
      accent_color: "#7C3AED",
      card_style: "Glass",
      banner_url: "",
      avatar_url: "",
      channel_url: "https://www.youtube.com/@exam-crackers-official",
      followers: 124800,
      following: false,
      handle: "exam-crackers-official",
      featured_video_url: `https://www.youtube.com/watch?v=${reels[0].video_url.split("/").pop()}`,
      featured_video_id: reels[0].video_url.split("/").pop(),
      featured_video_title: "Welcome to Exam Crackers Official",
      glass_opacity: 0.78,
      ambient_motion_enabled: true,
      ambient_motion: "aurora",
      views: 1800000,
      synced_at: new Date().toISOString(),
      demo: true,
    },
    subjects: subjects.map((subject) => ({
      subject,
      folders: folders.filter((folder) => folder.subject === subject),
      tests: tests.filter((test) => test.subject === subject),
    })),
    folders,
    tests,
    reels,
    articles,
    playlists: [{ title: "Exam Crackers Official · Video Classes", url: "https://www.youtube.com/@exam-crackers-official" }],
    batches,
    partner_page_layout: { blocks: [] },
    demo_questions: DEMO_QUIZ_QUESTIONS,
  };
}
