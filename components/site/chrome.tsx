"use client";
/** Website header and footer (shared by the home, sign-in and account pages). */
import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { LANGS, isLang, msg, setLang, useLang, useT } from "@/lib/i18n";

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
      <select value={lang} aria-label={t("Language")} onChange={(e) => isLang(e.target.value) && setLang(e.target.value)}>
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
        <button className="menu-toggle" aria-expanded={open} aria-controls="mobile-nav" aria-label={t("Menu")} onClick={() => setOpen(!open)}>
          <span></span>
          <span></span>
        </button>
      </div>
      <nav id="mobile-nav" className="mobile-nav" aria-label={t("Main menu")} hidden={!open}>
        {LINKS.map(([href, label]) => (
          <a key={href} href={href} onClick={() => setOpen(false)}>
            {t(label)}
          </a>
        ))}
        <a href={signedIn ? "/account" : "/login"}>{signedIn ? t("My account") : t("Sign in")}</a>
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
          © {new Date().getFullYear()} Jeo Stone Studio. {t("Planning documents; confirm measurements on site before cutting.")}
          <span className="footer-legal">
            {LEGAL_LINKS.map(([href, label]) => (
              <a key={href} href={href}>
                {t(label)}
              </a>
            ))}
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
/** Tells visitors that only necessary cookies are used, until they close it (kept in this browser). */
function CookieNotice() {
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let seen = true;
    try {
      seen = localStorage.getItem(NOTICE_KEY) === "1";
    } catch {
      // storage blocked: don't show a notice that can't be closed for good
    }
    if (!seen) Promise.resolve().then(() => setOpen(true));
  }, []);
  if (!open) return null;
  const close = () => {
    try {
      localStorage.setItem(NOTICE_KEY, "1");
    } catch {}
    setOpen(false);
  };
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
