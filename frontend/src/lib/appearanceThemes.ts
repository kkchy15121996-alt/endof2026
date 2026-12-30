export const APPEARANCE_THEMES = [
  { id: "kapaglobal-original", name: "KapaGlobal Original", primary: "#4F46E5", secondary: "#059669", accent: "#0284C7", navbar: "#FFFFFF", card: "#FFFFFF" },
  { id: "apple-glass", name: "Apple Glass", primary: "#0A84FF", secondary: "#5AC8FA", accent: "#30D158", navbar: "#F8FAFC", card: "#FFFFFF" },
  { id: "notion-paper", name: "Notion Paper", primary: "#37352F", secondary: "#787774", accent: "#9B9A97", navbar: "#FBFBFA", card: "#FFFFFF" },
  { id: "linear-midnight", name: "Linear Midnight", primary: "#8B5CF6", secondary: "#60A5FA", accent: "#22D3EE", navbar: "#111827", card: "#1F2937" },
  { id: "stripe-indigo", name: "Stripe Indigo", primary: "#635BFF", secondary: "#00D4FF", accent: "#7A73FF", navbar: "#F8FAFC", card: "#FFFFFF" },
  { id: "duolingo-mint", name: "Duolingo Mint", primary: "#58CC02", secondary: "#1CB0F6", accent: "#FFC800", navbar: "#F7FFF2", card: "#FFFFFF" },
  { id: "bloomberg-gold", name: "Bloomberg Gold", primary: "#D7A512", secondary: "#A67C00", accent: "#F5C542", navbar: "#111111", card: "#1F1F1F" },
] as const;

export type AppearanceTheme = (typeof APPEARANCE_THEMES)[number];

export function getAppearanceTheme(id: string | null | undefined): AppearanceTheme | undefined {
  return APPEARANCE_THEMES.find((theme) => theme.id === id);
}

const SHADES: [string, number][] = [["50", 8], ["100", 16], ["200", 30], ["300", 50], ["400", 75], ["500", 90]];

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
  root.style.setProperty("--appearance-navbar", theme.navbar);
  root.style.setProperty("--appearance-card", theme.card);
}
