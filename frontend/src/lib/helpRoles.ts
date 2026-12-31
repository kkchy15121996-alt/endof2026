export const HELP_ROLE_OPTIONS = [
  { id: "student", label: "Student" },
  { id: "teacher", label: "Teacher / Partner" },
  { id: "youtuber", label: "YouTuber / Creator" },
  { id: "seller", label: "Seller / Vendor" },
  { id: "print_partner", label: "Print Partner" },
  { id: "affiliate", label: "Affiliate" },
  { id: "guest", label: "Guest" },
] as const;
export type HelpRole = (typeof HELP_ROLE_OPTIONS)[number]["id"];

export function resolveHelpRole(user?: { role?: string; portal_role?: string | null; partner_type?: string } | null, forced?: HelpRole): HelpRole {
  if (forced) return forced;
  if (!user) return "guest";
  const raw = `${user.portal_role ?? ""} ${user.partner_type ?? ""}`.toLowerCase();
  if (/print/.test(raw)) return "print_partner";
  if (/affiliate|creator/.test(raw)) return "affiliate";
  if (/seller|vendor/.test(raw)) return "seller";
  if (/youtube/.test(raw)) return "youtuber";
  if (/teacher|partner/.test(raw) || user.role === "partner") return "teacher";
  return user.role === "admin" ? "guest" : "student";
}
