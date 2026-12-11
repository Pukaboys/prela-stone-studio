"use client";
/**
 * Settings: the studio language, and the fabricator's own details printed on
 * customer quotes and shown on approval links. Kept on this computer / browser.
 */
import { useEffect, useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import Num from "@/components/num-field";
import { COMPANY_LIMITS, EMPTY_COMPANY, loadCompany, logoDataUrl, saveCompany, type Company } from "@/lib/company";
import { LANGS, isLang, setLang, useLang, useT } from "@/lib/i18n";

export function LanguageSelect({ className }: { className?: string }) {
  const lang = useLang();
  const t = useT();
  return (
    <label className={"field lang-select " + (className ?? "")}>
      <span>{t("Language")}</span>
      <select value={lang} onChange={(e) => isLang(e.target.value) && setLang(e.target.value)}>
        {Object.entries(LANGS).map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function CompanySettings({ notify }: { notify: (text: string) => void }) {
  const t = useT();
  const [c, setC] = useState<Company>(EMPTY_COMPANY);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    Promise.resolve().then(() => setC(loadCompany()));
  }, []);
  const set = (v: Partial<Company>) =>
    setC((old) => {
      const next = { ...old, ...v };
      saveCompany(next);
      return next;
    });
  const text = (k: "name" | "address" | "phone" | "email" | "taxId", label: string, type = "text") => (
    <label className="field">
      <span>{label}</span>
      <input type={type} value={c[k]} maxLength={COMPANY_LIMITS[k]} onChange={(e) => set({ [k]: e.target.value })} />
    </label>
  );

  return (
    <section>
      <h3>{t("Your company · on quotes and customer links")}</h3>
      <p className="hint">{t("Printed on customer quotes and shown to customers on approval links. Kept on this computer or browser.")}</p>
      <div className="company-logo">
        {c.logo ? <img src={c.logo} alt={t("Company logo")} /> : <span>{t("No logo")}</span>}
        <div>
          <button onClick={() => file.current?.click()}>
            <ImagePlus /> {c.logo ? t("Change logo") : t("Add logo")}
          </button>
          {c.logo && (
            <button className="quiet" onClick={() => set({ logo: "" })}>
              <Trash2 /> {t("Remove")}
            </button>
          )}
        </div>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              set({ logo: await logoDataUrl(f) });
            } catch {
              notify(t("This image could not be read."));
            }
          }}
        />
      </div>
      <div className="settings-grid">
        {text("name", t("Company name"))}
        {text("phone", t("Phone"), "tel")}
        {text("email", t("Email"), "email")}
        {text("taxId", t("Tax / VAT number"))}
      </div>
      {text("address", t("Address"))}
      <div className="settings-grid">
        <Num label={t("Quote valid for")} unit={t("days")} value={c.validDays} max={365} onChange={(validDays) => set({ validDays })} />
      </div>
      <label className="field">
        <span>{t("Note at the end of quotes (payment terms, lead time…)")}</span>
        <textarea rows={3} value={c.note} maxLength={COMPANY_LIMITS.note} onChange={(e) => set({ note: e.target.value })} />
      </label>
    </section>
  );
}
