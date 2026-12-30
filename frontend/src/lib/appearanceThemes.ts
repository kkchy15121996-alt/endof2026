export interface AppearanceTheme {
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
}

export const APPEARANCE_THEMES: readonly AppearanceTheme[] = [
  { id: "kapaglobal-original", name: "KapaGlobal Original", enabled: true, primary: "#4F46E5", secondary: "#059669", accent: "#0284C7", navbar: "#FFFFFF", card: "#FFFFFF", background: "#F8FAFC", text: "#0F172A", font: "Plus Jakarta Sans", heading_font: "Plus Jakarta Sans", surface_style: "editorial" },
  { id: "apple-glass", name: "Apple Glass", enabled: true, primary: "#0A84FF", secondary: "#5AC8FA", accent: "#30D158", navbar: "#F8FAFC", card: "#FFFFFF", background: "#F3F7FC", text: "#172033", font: "Inter", heading_font: "Inter", surface_style: "glass" },
  { id: "notion-paper", name: "Notion Paper", enabled: true, primary: "#37352F", secondary: "#787774", accent: "#9B9A97", navbar: "#FBF9F5", card: "#FFFFFF", background: "#FBF9F5", text: "#292823", font: "Inter", heading_font: "Newsreader", surface_style: "paper" },
  { id: "linear-midnight", name: "Linear Midnight", enabled: true, primary: "#8B5CF6", secondary: "#60A5FA", accent: "#22D3EE", navbar: "#0B0D12", card: "#171A21", background: "#0B0D12", text: "#ECEEF2", font: "Space Grotesk", heading_font: "Space Grotesk", surface_style: "midnight" },
  { id: "stripe-indigo", name: "Stripe Indigo", enabled: true, primary: "#635BFF", secondary: "#00D4FF", accent: "#7A73FF", navbar: "#FFFFFF", card: "#FFFFFF", background: "#F5F6FF", text: "#111827", font: "Inter", heading_font: "Inter", surface_style: "elevated" },
  { id: "duolingo-mint", name: "Duolingo Mint", enabled: true, primary: "#58CC02", secondary: "#1CB0F6", accent: "#FFC800", navbar: "#F7FFF2", card: "#FFFFFF", background: "#F3FBEF", text: "#17251A", font: "Plus Jakarta Sans", heading_font: "Plus Jakarta Sans", surface_style: "mint" },
  { id: "bloomberg-gold", name: "Bloomberg Gold", enabled: true, primary: "#F59E0B", secondary: "#D7A512", accent: "#F5C542", navbar: "#11100D", card: "#1F1C16", background: "#11100D", text: "#F7F2E7", font: "Inter", heading_font: "Space Grotesk", surface_style: "executive" },
];

export function getAppearanceTheme(
  id: string | null | undefined,
  themes: readonly AppearanceTheme[] = APPEARANCE_THEMES,
): AppearanceTheme | undefined {
  return themes.find((theme) => theme.id === id && theme.enabled);
}

export function getEnabledAppearanceThemes(themes?: readonly AppearanceTheme[]): AppearanceTheme[] {
  const source = themes?.length ? themes : APPEARANCE_THEMES;
  return source.filter((theme) => theme.enabled);
}

const SHADES: [string, number][] = [["50", 8], ["100", 16], ["200", 30], ["300", 50], ["400", 75], ["500", 90]];
const FONT_FAMILIES: Record<string, string> = {
  "Plus Jakarta Sans": "Plus Jakarta Sans Variable",
  Inter: "Inter Variable",
  Newsreader: "Newsreader Variable",
  "Space Grotesk": "Space Grotesk Variable",
  "DM Sans": "DM Sans Variable",
  Lora: "Lora Variable",
  Outfit: "Outfit Variable",
  Sora: "Sora Variable",
};

export function applyPalette(root: HTMLElement, name: string, hex: string) {
  for (const [shade, pct] of SHADES) root.style.setProperty(`--color-${name}-${shade}`, `color-mix(in oklab, ${hex} ${pct}%, white)`);
  root.style.setProperty(`--color-${name}-600`, hex);
  root.style.setProperty(`--color-${name}-700`, `color-mix(in oklab, ${hex} 82%, black)`);
  root.style.setProperty(`--color-${name}-800`, `color-mix(in oklab, ${hex} 65%, black)`);
  root.style.setProperty(`--color-${name}-900`, `color-mix(in oklab, ${hex} 50%, black)`);
}

export function applyAppearanceTheme(theme: AppearanceTheme) {
  const root = document.documentElement;
  applyPalette(root, "sky", theme.primary);
  applyPalette(root, "indigo", theme.secondary);
  applyPalette(root, "emerald", theme.accent);
  root.dataset.appearanceTheme = theme.id;
  root.dataset.appearanceSurface = theme.surface_style;
  root.style.setProperty("--appearance-navbar", theme.navbar);
  root.style.setProperty("--appearance-card", theme.card);
  root.style.setProperty("--appearance-background", theme.background);
  root.style.setProperty("--appearance-text", theme.text);
  root.style.setProperty("--appearance-font-body", `"${FONT_FAMILIES[theme.font] ?? theme.font}", system-ui, sans-serif`);
  root.style.setProperty("--appearance-font-heading", `"${FONT_FAMILIES[theme.heading_font] ?? theme.heading_font}", Georgia, serif`);
}
