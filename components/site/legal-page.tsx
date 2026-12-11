"use client";
/**
 * Layout of the legal pages (/terms, /privacy, /cookies). The legal text is
 * in English, which is the binding version; the page around it follows the
 * site language. Business details come from lib/legal.ts.
 */
import "@/app/site.css";
import { SiteFooter, SiteHeader } from "@/components/site/chrome";
import { useT } from "@/lib/i18n";
import { LEGAL_UPDATED } from "@/lib/legal";

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="site">
      <SiteHeader signedIn={false} />
      <main className="legal wrap narrow">
        <p className="eyebrow">{t("Legal")}</p>
        <h1>{t(title)}</h1>
        <p className="legal-meta">
          {t("Last updated")}: {LEGAL_UPDATED}
        </p>
        <p className="legal-lang">
          {t("This text is in English, which is the binding version.")}
        </p>
        <article lang="en">{children}</article>
      </main>
      <SiteFooter />
    </div>
  );
}
