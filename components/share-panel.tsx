"use client";
/**
 * Customer approval link, in the studio: share the saved project with a
 * customer, who sees it in 3D and approves it or asks for changes (public
 * page /share). Shows the link and the customer's answers. The company
 * name, contact and logo come from Settings → Your company.
 */
import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Link2, Mail, MessageCircle, RefreshCw, Trash2 } from "lucide-react";
import { COMPANY_LIMITS, EMPTY_COMPANY, loadCompany, saveCompany, type Company } from "@/lib/company";
import { LANGS, isLang, locale, msg, translator, useLang, useLoadedLang, useT, type Lang } from "@/lib/i18n";
import type { ShareSummary } from "@/lib/shares";

async function call(url: string, init?: RequestInit) {
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers as object) } });
  const text = await r.text();
  let data: { share?: ShareSummary | null; error?: string } = {};
  try {
    data = JSON.parse(text);
  } catch {
    if (!r.ok) throw Error(text || msg("Something went wrong. Please try again."));
  }
  if (!r.ok || data.error) throw Error(data.error ?? msg("Something went wrong. Please try again."));
  return data.share ?? null;
}

export default function SharePanel({
  projectId,
  projectName,
  hasPieces,
  dirty,
  saveCurrent,
  notify,
}: {
  projectId: string;
  projectName: string;
  hasPieces: boolean;
  /** Unsaved changes: sharing saves first. */
  dirty: boolean;
  saveCurrent: () => Promise<string | null>;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const t = useT();
  const studioLang = useLang();
  const [share, setShare] = useState<ShareSummary | null>(null);
  const [loading, setLoading] = useState(!!projectId);
  const [busy, setBusy] = useState("");
  const [company, setCompany] = useState<Company>(EMPTY_COMPANY);
  const [message, setMessage] = useState("");
  const [showPrice, setShowPrice] = useState(true);
  const [showPieces, setShowPieces] = useState(true);
  const [lang, setCustomerLang] = useState<Lang | null>(null);
  const [copied, setCopied] = useState(false);
  const [loadError, setLoadError] = useState("");
  /** Bumped by create/stop, so a slower load (e.g. after saving gave the project its id) cannot overwrite the result. */
  const version = useRef(0);
  const customerLang = lang ?? studioLang;
  const customerT = translator(useLoadedLang(customerLang));

  useEffect(() => {
    Promise.resolve().then(() => setCompany(loadCompany()));
    if (!projectId) return;
    let stop = false;
    const v = version.current;
    call("/api/share?projectId=" + encodeURIComponent(projectId))
      .then((s) => {
        if (stop || v !== version.current) return;
        setShare(s);
        if (s) {
          setMessage(s.message);
          setShowPrice(s.showPrice);
          setShowPieces(s.showPieces);
          if (isLang(s.lang)) setCustomerLang(s.lang);
        }
      })
      .catch((e) => !stop && v === version.current && setLoadError(e instanceof Error ? e.message : String(e)))
      .finally(() => !stop && setLoading(false));
    return () => {
      stop = true;
    };
  }, [projectId]);

  const when = (iso: string) => new Date(iso).toLocaleString(locale(studioLang), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const status = { pending: t("Waiting for the customer"), approved: t("Approved by the customer"), changes: t("Customer asked for changes") };

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const publish = () =>
    run("share", async () => {
      const id = await saveCurrent();
      if (!id) return;
      saveCompany(company);
      version.current++;
      const s = await call("/api/share", {
        method: "POST",
        body: JSON.stringify({
          projectId: id,
          firm: company.name,
          phone: company.phone,
          email: company.email,
          address: company.address,
          logo: company.logo,
          message,
          showPrice,
          showPieces,
          lang: customerLang,
        }),
      });
      setShare(s);
      setLoadError("");
      notify("success", share ? t("Link updated: the customer now sees the latest version.") : t("Customer link created."));
    });

  const stop = () =>
    run("stop", async () => {
      if (!confirm(t("Stop sharing? The link will no longer open for your customer."))) return;
      version.current++;
      await call("/api/share?projectId=" + encodeURIComponent(projectId), { method: "DELETE" });
      setShare(null);
      notify("success", t("The customer link no longer works."));
    });

  const copy = async () => {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify("error", t("Could not copy. Select the link and copy it."));
    }
  };

  // The invitation is written in the customer's language.
  const invite = share ? customerT(msg("{project}: please review your stone project and approve it here: {url}"), { project: projectName, url: share.url }) : "";
  const answers = share ? [...share.answers].reverse() : [];

  return (
    <div className="share-panel">
      {loading ? (
        <p className="hint">{t("Loading…")}</p>
      ) : (
        <>
          {loadError && <p className="error">{t(loadError)}</p>}
          {share && (
            <div className="share-link">
              <p className={"share-state " + share.status}>
                {share.status === "approved" ? <Check /> : <Link2 />} {status[share.status]}
                <small>{t("Shared {date}", { date: when(share.updatedAt) })}</small>
              </p>
              <div className="share-url">
                <input readOnly value={share.url} onFocus={(e) => e.target.select()} aria-label={t("Customer link")} />
                <button onClick={copy} title={t("Copy link")}>
                  {copied ? <Check /> : <Copy />} {copied ? t("Copied") : t("Copy")}
                </button>
              </div>
              <div className="share-actions">
                <a className="share-btn" href={share.url} target="_blank" rel="noreferrer">
                  <ExternalLink /> {t("Open")}
                </a>
                <a className="share-btn" href={"https://wa.me/?text=" + encodeURIComponent(invite)} target="_blank" rel="noreferrer">
                  <MessageCircle /> WhatsApp
                </a>
                <a className="share-btn" href={`mailto:?subject=${encodeURIComponent(projectName)}&body=${encodeURIComponent(invite)}`}>
                  <Mail /> {t("Email")}
                </a>
              </div>
              {answers.length > 0 && (
                <ul className="share-answers">
                  {answers.map((a) => (
                    <li key={a.at} className={a.status}>
                      <b>{a.status === "approved" ? t("Approved") : t("Changes requested")}</b> · {a.name} · {when(a.at)}
                      {a.comment && <p>“{a.comment}”</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <label className="field">
            <span>{t("Your company name (shown to the customer)")}</span>
            <input
              value={company.name}
              maxLength={COMPANY_LIMITS.name}
              onChange={(e) => setCompany({ ...company, name: e.target.value })}
              placeholder={t("e.g. Prela Marble")}
            />
          </label>
          <p className="hint share-company">
            {company.logo && <img src={company.logo} alt="" />}
            {[company.phone, company.email].filter(Boolean).join(" · ") || t("Add your phone, email and logo in Settings → Your company.")}
          </p>
          <label className="field">
            <span>{t("Message to the customer (optional)")}</span>
            <textarea value={message} maxLength={600} rows={3} onChange={(e) => setMessage(e.target.value)} placeholder={t("Here is the layout of your kitchen worktop…")} />
          </label>
          <div className="share-options">
            <label className="field">
              <span>{t("Customer's language")}</span>
              <select value={customerLang} onChange={(e) => isLang(e.target.value) && setCustomerLang(e.target.value)}>
                {Object.entries(LANGS).map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <div className="share-checks">
              <label className="share-check">
                <input type="checkbox" checked={showPieces} onChange={(e) => setShowPieces(e.target.checked)} />
                {t("Show the pieces")}
              </label>
              <label className="share-check">
                <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
                {t("Show the price from the quote")}
              </label>
            </div>
          </div>

          <div className="share-actions">
            <button className="primary" disabled={!!busy || !hasPieces} onClick={publish}>
              {share ? <RefreshCw /> : <Link2 />}
              {busy === "share" ? t("Saving…") : share ? t("Update link with the latest version") : t("Create customer link")}
            </button>
            {share && (
              <button disabled={!!busy} onClick={stop}>
                <Trash2 /> {t("Stop sharing")}
              </button>
            )}
          </div>
          <p className="hint">
            {!hasPieces
              ? t("Add pieces before sharing the project.")
              : share
                ? t("The customer sees the project as it was when you last shared it. After changes, update the link; they are asked to approve again.")
                : t("The customer opens the link on any phone or computer, without an account, and sees the pieces in 3D on your slab photos.") +
                  (dirty ? " " + t("The project is saved first.") : "")}
          </p>
        </>
      )}
    </div>
  );
}
