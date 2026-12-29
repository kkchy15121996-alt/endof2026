import { useSyncExternalStore } from "react";

// Hindi Medium mode: one global language, persisted in localStorage, shared via an external store.
export type Lang = "en" | "hi";
const KEY = "kr_lang";
const listeners = new Set<() => void>();

function read(): Lang {
  try {
    return localStorage.getItem(KEY) === "hi" ? "hi" : "en";
  } catch {
    return "en";
  }
}

export function setLang(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* private mode — keep in memory only */
  }
  listeners.forEach((l) => l());
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => "en",
  );
}

// Append ?lang=hi (or &lang=hi) to an /api path when Hindi mode is on.
export function withLang(path: string, lang: Lang): string {
  if (lang !== "hi") return path;
  return `${path}${path.includes("?") ? "&" : "?"}lang=hi`;
}

const UI: Record<string, string> = {
  Dashboard: "डैशबोर्ड", "Current Affairs": "करेंट अफेयर्स", "PYQ Practice": "PYQ अभ्यास", "Test Series": "टेस्ट सीरीज़",
  Mains: "मुख्य परीक्षा", "AI Examiner": "AI परीक्षक", "AI Mentor": "AI मेंटर", Material: "अध्ययन सामग्री", Analytics: "विश्लेषण", Admin: "एडमिन",
};
export function t(label: string, lang: Lang): string {
  return lang === "hi" ? UI[label] ?? label : label;
}
