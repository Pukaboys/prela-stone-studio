"use client";
/** Website header and footer (shared by the home, sign-in and account pages). */
import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { LANGS, isLang, msg, setLang, useLang, useT } from "@/lib/i18n";
import {
  adsConsent,
  pixelEnabled,
  setAdsConsent,
  startPixel,
} from "@/lib/meta-pixel";
import { GA_ID, OPEN_COOKIE_SETTINGS, getConsent, loadAnalytics, openCookieSettings, setConsent } from "@/lib/analytics";

/** Credit for the website's designer, shown in the footer. */
const CREDIT = { name: "JeoTech", url: "https://jeotech.com" };

const LEGAL_LINKS = [
  ["/terms", msg("Terms of Service")],
  ["/privacy", msg("Privacy Policy")],
  ["/cookies", msg("Cookies")],
] as const;

const LINKS = [
  ["/#how", msg("How it works")],
  ["/#features", msg("Features")],
  ["/#pricing", msg("Pricing")],
  ["/#faq", msg("FAQ")],
  ["/#contact", msg("Contact")],
] as const;

/** Language of the website (and the studio, in this browser). */
export function LangPicker() {
  const lang = useLang();
  const t = useT();
  return (
    <label className="lang-pick">
      <Globe size={16} aria-hidden />
      <select
        value={lang}
        aria-label={t("Language")}
        onChange={(e) => isLang(e.target.value) && setLang(e.target.value)}
      >
        {Object.entries(LANGS).map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SiteHeader({ signedIn }: { signedIn?: boolean | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <header className="site-header">
      <div className="wrap header-row">
        <a className="brand" href="/" aria-label={t("Jeo Stone Studio home")}>
          <img src="/favicon.svg" alt="" width={34} height={34} />
          <span>
            <b>JEO</b> STONE STUDIO
          </span>
        </a>
        <nav className="nav" aria-label={t("Main menu")}>
          {LINKS.map(([href, label]) => (
            <a key={href} href={href}>
              {t(label)}
            </a>
          ))}
        </nav>
        <LangPicker />
        {signedIn ? (
          <a className="btn btn-primary btn-sm" href="/account">
            {t("My account")}
          </a>
        ) : (
          <span className="header-auth">
            <a className="header-signin" href="/login">
              {t("Sign in")}
            </a>
            <a className="btn btn-primary btn-sm" href="/login?mode=signup">
              {t("Free trial")}
            </a>
          </span>
        )}
        <button
          className="menu-toggle"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={t("Menu")}
          onClick={() => setOpen(!open)}
        >
          <span></span>
          <span></span>
        </button>
      </div>
      <nav
        id="mobile-nav"
        className="mobile-nav"
        aria-label={t("Main menu")}
        hidden={!open}
      >
        {LINKS.map(([href, label]) => (
          <a key={href} href={href} onClick={() => setOpen(false)}>
            {t(label)}
          </a>
        ))}
        <a href={signedIn ? "/account" : "/login"}>
          {signedIn ? t("My account") : t("Sign in")}
        </a>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  const t = useT();
  // The name is a link, so the translated sentence is split around it.
  const [before, after = ""] = t("Website by {name}").split("{name}");
  return (
    <footer className="site-footer">
      <div className="wrap footer-row">
        <a className="brand" href="/">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>
            <b>JEO</b> STONE STUDIO
          </span>
        </a>
        <nav aria-label={t("Footer")}>
          {LINKS.map(([href, label]) => (
            <a key={href} href={href}>
              {t(label)}
            </a>
          ))}
          <a href="/login">{t("Sign in")}</a>
        </nav>
        <p>
          © {new Date().getFullYear()} Jeo Stone Studio.{" "}
          {t(
            "Planning documents; confirm measurements on site before cutting.",
          )}
          <span className="footer-legal">
            {LEGAL_LINKS.map(([href, label]) => (
              <a key={href} href={href}>
                {t(label)}
              </a>
            ))}
            {(GA_ID || pixelEnabled()) && (
              <button type="button" className="link-button" onClick={openCookieSettings}>
                {t("Cookie settings")}
              </button>
            )}
          </span>
          <span className="footer-credit">
            {before}
            <a href={CREDIT.url} rel="author">
              {CREDIT.name}
            </a>
            {after}
          </span>
        </p>
      </div>
      <CookieNotice />
    </footer>
  );
}

const NOTICE_KEY = "jeo-cookie-notice";
/**
 * Cookie notice. With nothing optional set up it only tells visitors that necessary cookies are used, until they close it.
 * With Google Analytics and/or the Meta Pixel set up it asks first: "Accept" turns on both, "Necessary only" neither,
 * and they load only after "Accept" (kept in this browser). The footer's "Cookie settings" opens it again.
 */
function CookieNotice() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const pixel = pixelEnabled();
  const ga = Boolean(GA_ID);
  const ask = pixel || ga;
  useEffect(() => {
    let seen = true;
    try {
      seen = ask
        ? (!pixel || adsConsent() !== null) && (!ga || getConsent() !== null)
        : localStorage.getItem(NOTICE_KEY) === "1";
    } catch {
      // storage blocked: don't show a notice that can't be closed for good
    }
    if (pixel) startPixel();
    if (ga && getConsent() === "granted") loadAnalytics();
    if (!seen) Promise.resolve().then(() => setOpen(true));
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_COOKIE_SETTINGS, reopen);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS, reopen);
  }, [ask, pixel, ga]);
  if (!open) return null;
  const close = () => {
    try {
      localStorage.setItem(NOTICE_KEY, "1");
    } catch {}
    setOpen(false);
  };
  const choose = (yes: boolean) => {
    if (pixel) setAdsConsent(yes ? "yes" : "no");
    if (ga) setConsent(yes ? "granted" : "denied");
    close();
  };
  if (ask)
    return (
      <div className="cookie-notice" role="region" aria-label={t("Cookies")}>
        <p>
          {pixel && ga
            ? t("We use the cookies needed to sign you in. With your OK, we also use Google Analytics to see how visitors use the website, and the Meta Pixel to see which of our ads bring visitors.")
            : pixel
              ? t("We use the cookies needed to sign you in. With your OK, we also use the Meta Pixel to see which of our ads bring visitors.")
              : t("We use necessary cookies to sign you in and remember your settings. With your consent, we also use Google Analytics cookies to see how visitors use the website. No advertising.")}{" "}
          <a href="/cookies">{t("Cookie Policy")}</a>
        </p>
        <span className="cookie-actions">
          <button className="btn btn-ghost" onClick={() => choose(false)}>
            {t("Necessary only")}
          </button>
          <button className="btn btn-primary" onClick={() => choose(true)}>
            {t("Accept")}
          </button>
        </span>
      </div>
    );
  return (
    <div className="cookie-notice" role="region" aria-label={t("Cookies")}>
      <p>
        {t("We use only the cookies needed to sign you in and remember your settings. No tracking or advertising.")}{" "}
        <a href="/cookies">{t("Cookie Policy")}</a>
      </p>
      <button className="btn btn-primary" onClick={close}>
        {t("OK")}
      </button>
    </div>
  );
}
