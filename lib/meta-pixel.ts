/**
 * Meta Pixel for the website (measures which Facebook / Instagram ads bring visitors and trial sign-ups).
 * It loads only after the visitor accepts it in the cookie notice, and never in the desktop app.
 * Leave META_PIXEL_ID empty to turn it off: the cookie notice then goes back to "necessary cookies only".
 */

/** The Pixel (dataset) ID from Meta Events Manager, digits only. */
export const META_PIXEL_ID = "1472700956676983";

export const pixelEnabled = () => /^\d{6,20}$/.test(META_PIXEL_ID);

const CONSENT_KEY = "jeo-ads-consent";
const PENDING_KEY = "jeo-pixel-pending";

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...a: unknown[]) => void;
  queue: unknown[];
  loaded: boolean;
  version: string;
  push: unknown;
};
declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

/** "yes", "no", or null when the visitor has not chosen yet. */
export function adsConsent(): "yes" | "no" | null {
  try {
    const v = localStorage.getItem(CONSENT_KEY);
    return v === "yes" || v === "no" ? v : null;
  } catch {
    return "no";
  }
}

export function setAdsConsent(v: "yes" | "no") {
  try {
    localStorage.setItem(CONSENT_KEY, v);
  } catch {}
  if (v === "yes") startPixel();
  else removePixelCookies();
}

/** Lets the visitor choose again (shown on the Cookie Policy page). */
export function resetAdsConsent() {
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {}
  removePixelCookies();
}

function removePixelCookies() {
  const host = location.hostname.replace(/^www\./, "");
  for (const name of ["_fbp", "_fbc"])
    for (const domain of ["", `; domain=${host}`, `; domain=.${host}`])
      document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
}

let started = false;
/** Loads the Pixel and sends a page view, if it is set up and the visitor accepted it. */
export function startPixel() {
  if (started || !pixelEnabled() || adsConsent() !== "yes") return;
  if (navigator.userAgent.includes("Electron")) return;
  started = true;
  if (!window.fbq) {
    const q = function (...args: unknown[]) {
      if (q.callMethod) q.callMethod(...args);
      else q.queue.push(args);
    } as Fbq;
    q.push = q;
    q.loaded = true;
    q.version = "2.0";
    q.queue = [];
    window.fbq = q;
    window._fbq = q;
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(s);
  }
  window.fbq("init", META_PIXEL_ID);
  window.fbq("track", "PageView");
  // An event saved on the previous page (e.g. the sign-up, which moves straight on to the account page).
  try {
    const pending = sessionStorage.getItem(PENDING_KEY);
    if (pending) {
      sessionStorage.removeItem(PENDING_KEY);
      window.fbq("track", pending);
    }
  } catch {}
}

/**
 * Records a standard event such as "CompleteRegistration". It is sent on the next page that
 * loads the Pixel, so leaving the page straight away does not lose it.
 */
export function trackNextPage(event: string) {
  if (!pixelEnabled() || adsConsent() !== "yes") return;
  try {
    sessionStorage.setItem(PENDING_KEY, event);
  } catch {}
}
