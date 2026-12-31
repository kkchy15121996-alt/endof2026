export const SITE_UI_CONTROLS = [
  { key: "nav_exams", label: "Exams", area: "Header navigation" },
  { key: "nav_exam_alerts", label: "Exam Notifications", area: "Header navigation" },
  { key: "nav_current_affairs", label: "Current Affairs", area: "Header navigation" },
  { key: "nav_reels", label: "Reels", area: "Header navigation" },
  { key: "nav_offers", label: "Best Deals", area: "Header navigation" },
  { key: "nav_print_publish", label: "Print & Publish", area: "Header navigation" },
  { key: "nav_mains_pyq", label: "Mains PYQ", area: "Exam Help menu / mobile drawer" },
  { key: "nav_ai_mentor", label: "AI Mentor", area: "Exam Help menu / mobile drawer" },
  { key: "nav_ai_examiner", label: "AI Examiner", area: "Exam Help menu / mobile drawer" },
  { key: "nav_study_material", label: "Study Material", area: "Exam Help menu / mobile drawer" },
  { key: "nav_partners", label: "Partners", area: "Header navigation" },
  { key: "header_coin_wallet", label: "Coins", area: "Header account controls" },
  { key: "header_theme_wheel", label: "Appearance Studio", area: "Header account controls" },
  { key: "footer_partner_login", label: "Partner / Vendor Login", area: "Site footer" },
  { key: "footer_brand_pitch", label: "Partner / Brand Pitch With Us", area: "Site footer" },
  { key: "footer_affiliate", label: "Affiliate Program (Earn on Instagram & YouTube)", area: "Site footer" },
  { key: "footer_print_partner", label: "Print & Publish Partner", area: "Site footer" },
  { key: "footer_print_tracking", label: "Track Print Order", area: "Site footer" },
  { key: "footer_live_demo", label: "Live Demo", area: "Site footer" },
  { key: "footer_help_support", label: "Help & Support", area: "Site footer" },
  { key: "footer_booksdom", label: "Booksdom", area: "Site footer" },
  { key: "footer_kapamart", label: "KapaMart", area: "Site footer" },
  { key: "login_demo_button", label: "1-Click Demo Student Login →", area: "Login page" },
  { key: "login_google_button", label: "Continue with Google", area: "Login page" },
] as const;

export type SiteUiControlKey = (typeof SITE_UI_CONTROLS)[number]["key"];
export type UiControls = Record<string, boolean | string | undefined>;

export function isUiControlEnabled(controls: UiControls | undefined, key: string): boolean {
  return controls?.[key] !== false;
}

export function uiControlLabel(controls: UiControls | undefined, key: SiteUiControlKey): string {
  const fallback = SITE_UI_CONTROLS.find((control) => control.key === key)?.label ?? key;
  const label = controls?.[`${key}_label`];
  return typeof label === "string" && label.trim() ? label.trim() : fallback;
}

export const PORTAL_ACL_ROLES = [
  { key: "partner", label: "Partner / Teacher" },
  { key: "seller", label: "Seller" },
  { key: "vendor", label: "Vendor" },
  { key: "affiliate", label: "Affiliate / Creator" },
] as const;

export const PORTAL_ACL_MODULES = [
  { key: "sync", label: "Channel & Reel Sync" },
  { key: "folders", label: "Subject Folders & CBT" },
  { key: "quiz", label: "AI Quiz Review" },
  { key: "analytics", label: "Partner Analytics" },
  { key: "offers", label: "Offers & Coupons" },
  { key: "storefront", label: "Storefront & Catalog" },
  { key: "blog", label: "Creator Articles" },
  { key: "seller-offers", label: "Seller Offer Sync" },
  { key: "batches", label: "Courses & Batch Marketplace" },
  { key: "payouts", label: "Seller Payout Requests" },
  { key: "affiliate-links", label: "Affiliate Deal Links" },
  { key: "affiliate-analytics", label: "Affiliate Analytics" },
  { key: "affiliate-payouts", label: "Affiliate Payouts" },
] as const;

export const PORTAL_ACL_ACTIONS = [
  { key: "can_view", label: "View" },
  { key: "can_create", label: "Create" },
  { key: "can_edit", label: "Edit" },
  { key: "can_delete", label: "Delete" },
] as const;

export type PortalRole = (typeof PORTAL_ACL_ROLES)[number]["key"];
export type PortalAcl = Record<string, Record<string, Record<string, boolean>>>;
