/**
 * Google Analytics 4 on the public website pages (the ones with the site footer).
 * It loads only after the visitor accepts analytics cookies in the cookie notice;
 * the studio, the Office, customer links, the admin and the desktop app never load it.
 * Set the Measurement ID here, or with NEXT_PUBLIC_GA_ID at build time. Empty: off.
 */
export const GA_ID = process.env.NEXT_PUBLIC_GA_ID ?? "G-ZT83Q8GS5B";

/** The visitor's choice, kept in this browser: "granted", "denied" or null (not asked yet). */
const CONSENT_KEY = "jeo-analytics-consent";
export type Consent = "granted" | "denied";

export function getConsent(): Consent | null {
  try {
    const v = localStorage.getItem(CONSENT_KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}

export function setConsent(c: Consent) {
  try {
    localStorage.setItem(CONSENT_KEY, c);
  } catch {}
  if (c === "granted") loadAnalytics();
  else removeAnalyticsCookies();
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

let loaded = false;
/** Adds the gtag.js script once; it counts this page view. */
export function loadAnalytics() {
  if (loaded || !GA_ID || typeof window === "undefined") return;
  if (navigator.userAgent.includes("Electron")) return; // never in the desktop app
  loaded = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // gtag.js reads the arguments object, not an array.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", GA_ID);
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GA_ID);
  document.head.appendChild(s);
}

/** On withdrawal: delete the _ga cookies Google Analytics set on this site and stop counting. */
function removeAnalyticsCookies() {
  if (typeof document === "undefined") return;
  if (GA_ID) (window as unknown as Record<string, boolean>)["ga-disable-" + GA_ID] = true;
  const host = location.hostname;
  const domains = ["", host, "." + host, "." + host.split(".").slice(-2).join(".")];
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0].trim();
    if (name !== "_ga" && !name.startsWith("_ga_")) continue;
    for (const d of domains) document.cookie = `${name}=; Max-Age=0; path=/${d ? "; domain=" + d : ""}`;
  }
}

/** Opens the cookie notice again (footer "Cookie settings" link). */
export const OPEN_COOKIE_SETTINGS = "jeo-cookie-settings";
export function openCookieSettings() {
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS));
}
