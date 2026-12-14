"use client";
/** Shown for any address that does not exist (HTTP 404), in the visitor's language. */
import "./site.css";
import { SiteFooter, SiteHeader } from "@/components/site/chrome";
import { useT } from "@/lib/i18n";

export default function NotFound() {
  const t = useT();
  return (
    <div className="site">
      <SiteHeader signedIn={null} />
      <main className="wrap narrow not-found">
        <p className="eyebrow">404</p>
        <h1>{t("Page not found")}</h1>
        <p className="muted">{t("This page does not exist, or it has moved.")}</p>
        <p>
          <a className="btn btn-primary" href="/">
            {t("Go to the home page")}
          </a>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
