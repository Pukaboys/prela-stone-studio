/**
 * Translations for the website, the Office, the studio and the customer pages.
 *
 * The English text is the key: `t("Save project")`. Each other language has
 * a dictionary (lib/i18n/<lang>.ts) from English to its text; a missing entry
 * shows the English text. Placeholders: t("Shared {date}", { date }).
 * tests/i18n.test.ts checks that every t(text) and msg(text) literal in the code is translated.
 *
 * The chosen language is kept in this browser / computer. Server rendering
 * always uses English; the saved choice applies right after the page loads.
 * Only the dictionary of the language in use is downloaded: until it is
 * there, texts show in the language used so far (English at first).
 *
 * A new language: add it to LANGS, LOCALES and LOADERS, and translate.
 */
import { useEffect, useSyncExternalStore } from "react";
import { fill, type T, type Vars } from "@/lib/msg";

export const LANGS = {
  en: "English",
  sq: "Shqip",
  it: "Italiano",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  pt: "Português",
  el: "Ελληνικά",
  tr: "Türkçe",
  pl: "Polski",
} as const;
export type Lang = keyof typeof LANGS;
export type { T, Vars };
type Dict = Record<string, string>;

const LOCALES: Record<Lang, string> = { en: "en-GB", sq: "sq-AL", it: "it-IT", de: "de-DE", es: "es-ES", fr: "fr-FR", pt: "pt-PT", el: "el-GR", tr: "tr-TR", pl: "pl-PL" };
const LOADERS: Record<Exclude<Lang, "en">, () => Promise<{ default: Dict }>> = {
  sq: () => import("@/lib/i18n/sq"),
  it: () => import("@/lib/i18n/it"),
  de: () => import("@/lib/i18n/de"),
  es: () => import("@/lib/i18n/es"),
  fr: () => import("@/lib/i18n/fr"),
  pt: () => import("@/lib/i18n/pt"),
  el: () => import("@/lib/i18n/el"),
  tr: () => import("@/lib/i18n/tr"),
  pl: () => import("@/lib/i18n/pl"),
};
const dicts: Partial<Record<Lang, Dict>> = { en: {} };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

/** Download a language's texts (once). Resolves to false when that failed, e.g. without internet. */
export async function loadLang(l: Lang): Promise<boolean> {
  if (l === "en" || dicts[l]) return true;
  try {
    dicts[l] = (await LOADERS[l]()).default;
  } catch {
    return false;
  }
  notify();
  return true;
}

const KEY = "jeo-lang";

export const isLang = (v: unknown): v is Lang => typeof v === "string" && Object.hasOwn(LANGS, v);

/** The text in a loaded language (see loadLang); English while it is not loaded. */
export const translate = (lang: Lang, text: string, vars?: Vars) => fill(dicts[lang]?.[text] ?? text, vars);
export const translator = (lang: Lang): T => (text, vars) => translate(lang, text, vars);

/** Language of the browser, if we have it (else English). */
export function browserLang(): Lang {
  if (typeof navigator === "undefined") return "en";
  for (const l of navigator.languages ?? [navigator.language]) {
    const code = l.slice(0, 2).toLowerCase();
    if (isLang(code)) return code;
  }
  return "en";
}

/** Also kept as a cookie: the desktop app reads it for its own menu and messages. */
const saveCookie = (l: Lang) => (document.cookie = `${KEY}=${l}; path=/; max-age=31536000; samesite=lax`);

/** The language chosen in this browser, else the browser's own. */
function chosenLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLang(saved)) {
      // Choices made before the cookie existed (see setLang).
      if (!document.cookie.includes(`${KEY}=${saved}`)) saveCookie(saved);
      return saved;
    }
  } catch {
    // storage blocked
  }
  return browserLang();
}

let wanted: Lang | null = null;
/** The language on the screen: follows `wanted` once its texts are loaded. */
let shown: Lang = "en";
async function show(l: Lang) {
  wanted = l;
  if (!(await loadLang(l)) || wanted !== l) return;
  shown = l;
  document.documentElement.lang = l;
  // The browser tab (the admin page keeps its own title).
  if (document.title.startsWith("Jeo Stone Studio · ")) document.title = "Jeo Stone Studio · " + translate(l, "Slab planning & vein matching");
  notify();
}
/** Choose the language (kept in this browser). */
export function setLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {}
  saveCookie(l);
  void show(l);
}
const listen = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
const subscribe = (f: () => void) => {
  if (!wanted) void show(chosenLang());
  return listen(f);
};

/** The studio language (saved in this browser), re-rendering when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, () => shown, () => "en");
}
/** `l` once its texts are loaded, English until then: for pages that show another language than the studio's. */
export function useLoadedLang(l: Lang): Lang {
  useEffect(() => void loadLang(l), [l]);
  return useSyncExternalStore(listen, () => (dicts[l] ? l : "en"), () => "en");
}
/** `t` for the studio language. */
export function useT(): T {
  return translator(useLang());
}

/** Dates and numbers in the language's usual format. */
export const locale = (l: Lang) => LOCALES[l];

export { msg } from "@/lib/msg";
