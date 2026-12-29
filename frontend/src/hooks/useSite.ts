import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import type { SiteSettings } from "@/lib/types";

export function useSite() {
  return useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site"), staleTime: 60_000, retry: false });
}

export interface PublicSiteSettings {
  brand_name: string;
  footer_watermark: string;
  tagline: string;
  logo_url: string;
  support_email: string;
  android_apk_url: string;
  play_store_url: string;
  motivational_quotes?: string[];
  news_desk_title?: string;
  news_desk_subtitle?: string;
  news_desk_hero_image_url?: string;
  news_desk_ticker_text?: string;
  ui_studio?: {
    preset: string;
    primary_accent: string;
    secondary_accent: string;
    reels_stage_bg: string;
    reels_pill_bg: string;
    reels_pill_text: string;
    card_border: string;
    layout: string;
    animation_intensity: string;
    default_ambient_music_url: string;
    lighting_default: string;
  };
}

export function usePublicSiteSettings() {
  return useQuery({
    queryKey: ["site-settings"],
    queryFn: () => apiGet<PublicSiteSettings>("/site-settings"),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    retry: false,
  });
}

// Admin theme → whole site: the app's Tailwind classes use the sky (primary) and emerald (accent)
// palettes, so re-pointing those CSS variables re-themes every page without touching components.
const SHADES: [string, number][] = [["50", 8], ["100", 16], ["200", 30], ["300", 50], ["400", 75], ["500", 90]];
function palette(root: HTMLElement, name: string, hex: string) {
  for (const [shade, pct] of SHADES) root.style.setProperty(`--color-${name}-${shade}`, `color-mix(in oklab, ${hex} ${pct}%, white)`);
  root.style.setProperty(`--color-${name}-600`, hex);
  root.style.setProperty(`--color-${name}-700`, `color-mix(in oklab, ${hex} 82%, black)`);
  root.style.setProperty(`--color-${name}-800`, `color-mix(in oklab, ${hex} 65%, black)`);
  root.style.setProperty(`--color-${name}-900`, `color-mix(in oklab, ${hex} 50%, black)`);
}

export function ThemeApplier() {
  const { data } = useSite();
  const { data: publicSettings } = usePublicSiteSettings();
  useEffect(() => {
    if (!data) return;
    const root = document.documentElement;
    if (/^#[0-9a-f]{6}$/i.test(data.primary_color)) palette(root, "sky", data.primary_color);
    if (/^#[0-9a-f]{6}$/i.test(data.accent_color)) palette(root, "emerald", data.accent_color);
    if (data.heading_font) root.style.setProperty("--font-heading", `'${data.heading_font}', serif`);
    const header = data.brand_header_config;
    const brandName = publicSettings?.brand_name?.trim() || header?.title_text?.trim() || data.brand_name;
    const titleSuffix = publicSettings?.tagline?.trim() || "Your AI Mentor for Government Exams";
    document.title = `${brandName} — ${titleSuffix}`;
    const xmlEscapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
    const monogram = (header?.monogram?.trim() || brandName.slice(0, 1) || "K").slice(0, 2)
      .replace(/[&<>"']/g, (character) => xmlEscapes[character] || "");
    const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${header?.logo_gradient_1 || "#0EA5E9"}"/><stop offset="1" stop-color="${header?.logo_gradient_2 || "#8B5CF6"}"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="17" fill="url(#g)"/><text x="32" y="45" text-anchor="middle" font-family="sans-serif" font-size="38" font-weight="800" fill="white">${monogram}</text></svg>`;
    const favicon = header?.favicon_url?.trim()
      || header?.logo_image_url?.trim()
      || data.logo_url
      || `data:image/svg+xml,${encodeURIComponent(faviconSvg)}`;
    if (favicon) {
      let links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
      if (!links.length) {
        const link = document.createElement("link");
        link.rel = "icon";
        document.head.append(link);
        links = [link];
      }
      for (const link of links) {
        link.href = favicon;
        link.removeAttribute("type");
      }
    }
  }, [data, publicSettings]);
  return null;
}