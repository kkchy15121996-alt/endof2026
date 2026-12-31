export type DemoRole = "student" | "teacher" | "youtuber" | "seller" | "print_partner" | "affiliate";

export const DEMO_ROLES: { id: DemoRole; label: string; target: string }[] = [
  { id: "student", label: "Student", target: "/dashboard" },
  { id: "teacher", label: "Teacher / Coaching", target: "/partner" },
  { id: "youtuber", label: "YouTuber Channel", target: "/partner" },
  { id: "seller", label: "Marketplace Seller", target: "/partner" },
  { id: "print_partner", label: "Print & Publish Partner", target: "/print-publish/partner" },
  { id: "affiliate", label: "Creator Affiliate", target: "/affiliate" },
];
