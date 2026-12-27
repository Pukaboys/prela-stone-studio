"use client";
/**
 * Customer approval page (public, opened from the link the fabricator sends).
 * Shows the shared project in 3D on the real slab photos, the piece list and,
 * when shared with prices, the quote; the customer approves it or asks for
 * changes.
 */
import { useEffect, useMemo, useState } from "react";
import "../site.css";
import type { PublicShare } from "@/lib/shares";
import { cutList } from "@/lib/production";
import Assembly3D from "@/components/assembly-3d";
import { LANGS, isLang, locale, msg, translator, useLoadedLang, type Lang } from "@/lib/i18n";
import { quoteLineLabel } from "@/lib/quote-labels";

const noop = () => {};

async function call(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const json = (await r.json().catch(() => ({}))) as PublicShare & { error?: string };
  if (!r.ok) throw Object.assign(new Error(json.error ?? msg("Something went wrong. Please try again.")), { status: r.status });
  return json;
}


export default function SharePage() {
  const [token, setToken] = useState<string | null>(null);
  const [share, setShare] = useState<PublicShare | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [mode, setMode] = useState<"" | "approved" | "changes">("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  /** A newer version was shared while this page was open. */
  const [changed, setChanged] = useState(false);
  /** Chosen on this page; otherwise the language the fabricator picked. */
  const [picked, setPicked] = useState<Lang | null>(null);
  const lang: Lang = picked ?? share?.lang ?? "en";
  const t = translator(useLoadedLang(lang));
  const loc = locale(lang);
  const money = (n: number, currency: string) => `${currency} ${n.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const when = (iso: string) => new Date(iso).toLocaleString(loc, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const token = q.get("t") ?? "";
    const l = q.get("lang");
    Promise.resolve().then(() => {
      setToken(token);
      if (isLang(l)) setPicked(l);
    });
    call("/api/share/view?t=" + encodeURIComponent(token))
      .then(setShare)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const slabs = useMemo(() => (share ? cutList(share.project) : []), [share]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!mode) return;
    setBusy(true);
    setFormError("");
    try {
      const next = await call("/api/share/view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ t: token, seen: share?.updatedAt, status: mode, name, comment }),
      });
      setShare(next);
      setMode("");
      setComment("");
      setChanged(false);
    } catch (err) {
      if ((err as { status?: number }).status === 409) {
        try {
          // Show the new version; the typed name and note are kept.
          setShare(await call("/api/share/view?t=" + encodeURIComponent(token ?? "")));
          setMode("");
          setChanged(true);
          return;
        } catch {
          // Could not reload: show the server's message below.
        }
      }
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (error)
    return (
      <div className="site share-page">
        <main className="share-empty">
          <h1>{t("Link not available")}</h1>
          <p>{t(error)}</p>
        </main>
      </div>
    );
  if (!share)
    return (
      <div className="site share-page">
        <main className="share-empty">
          <p>{t("Loading your project…")}</p>
        </main>
      </div>
    );

  const { project, quote, currency, waste, answer, status, showPieces } = share;
  const contact = [share.contact.phone, share.contact.email].filter(Boolean);
  return (
    <div className="site share-page">
      <header className="share-head">
        {share.logo && <img className="share-logo" src={share.logo} alt="" />}
        <div className="share-title">
          <p className="share-firm">{share.firm || t("Your stone fabricator")}</p>
          <h1>{project.name}</h1>
          <p className="share-updated">{t("Shared {date}", { date: when(share.updatedAt) })}</p>
        </div>
        <div className="share-head-side">
          <select className="share-lang" value={lang} aria-label={t("Language")} onChange={(e) => isLang(e.target.value) && setPicked(e.target.value)}>
            {Object.entries(LANGS).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          <span className={"share-status " + status}>
            {status === "approved" ? t("Approved") : status === "changes" ? t("Changes requested") : t("Waiting for your approval")}
          </span>
        </div>
      </header>

      <main className="share-main">
        {share.message && <p className="share-message">{share.message}</p>}

        <section className="share-view" aria-label={t("3D view of your stone")}>
          <Assembly3D project={project} selected={selected} onSelect={setSelected} onMoveStart={noop} onMove={noop} onTransform={noop} readOnly t={t} />
        </section>

        <div className="share-columns">
          <section className="share-card">
            {showPieces && (
              <>
                <h2>{t("Pieces")}</h2>
                <table className="share-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{t("Piece")}</th>
                      <th>{t("Size (mm)")}</th>
                      <th>{t("Area")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slabs.flatMap((s) =>
                      s.pieces.map((c) => (
                        <tr key={c.piece.id} className={c.piece.id === selected ? "on" : ""} onClick={() => setSelected(c.piece.id)}>
                          <td>{c.number}</td>
                          <td>
                            {c.piece.name}
                            {c.openings.length > 0 && <small>{t("Openings: {n}", { n: c.openings.length })}</small>}
                          </td>
                          <td>{c.size}</td>
                          <td>{c.areaM2.toFixed(2)} m²</td>
                        </tr>
                      )),
                )}
              </tbody>
            </table>
            </>
            )}
            <p className="share-note">
              {t("Stone: {slabs}.", { slabs: project.slabs.map((s) => `${s.name} (${s.thickness} mm)`).join(", ") })}{" "}
              {t("The 3D view uses photos of the actual slabs; colours on screen may differ slightly from the stone.")}
            </p>
          </section>

          <div className="share-side">
            {quote && (
              <section className="share-card">
                <h2>{t("Price")}</h2>
                <table className="share-table">
                  <tbody>
                    {quote.lines.map((l) => (
                      <tr key={l.label}>
                        <td>{quoteLineLabel(t, l, waste)}</td>
                        <td className="num">{money(l.total, currency)}</td>
                      </tr>
                    ))}
                    <tr className="sub">
                      <td>{t("Subtotal")}</td>
                      <td className="num">{money(quote.subtotal, currency)}</td>
                    </tr>
                    {quote.vat > 0 && (
                      <tr>
                        <td>{t("VAT")}</td>
                        <td className="num">{money(quote.vat, currency)}</td>
                      </tr>
                    )}
                    <tr className="total">
                      <td>{t("Total")}</td>
                      <td className="num">{money(quote.total, currency)}</td>
                    </tr>
                  </tbody>
                </table>
              </section>
            )}

            <section className="share-card share-answer">
              {answer && (
                <div className={"share-last " + answer.status}>
                  <b>{answer.status === "approved" ? t("Approved") : t("Changes requested")}</b> · {answer.name} · {when(answer.at)}
                  {answer.comment && <p>“{answer.comment}”</p>}
                </div>
              )}
              {status === "approved" ? (
                <p>{t("Thank you. Your fabricator has been told and will contact you about the next steps.")}</p>
              ) : (
                <form onSubmit={send}>
                  <h2>{t("Your answer")}</h2>
                  {changed && (
                    <p className="share-error" role="alert">
                      {t("Your fabricator has just updated this project. Please check the new version and answer again.")}
                    </p>
                  )}
                  {status === "changes" && (
                    <p className="share-note">{t("Your fabricator has your request and will send an updated version. You can still approve this version, or add another note.")}</p>
                  )}
                  <div className="share-choice">
                    <button type="button" className={mode === "approved" ? "on approve" : "approve"} onClick={() => setMode("approved")}>
                      {t("Approve")}
                    </button>
                    <button type="button" className={mode === "changes" ? "on" : ""} onClick={() => setMode("changes")}>
                      {t("Request changes")}
                    </button>
                  </div>
                  {mode && (
                    <>
                      <label>
                        <span>{t("Your name")}</span>
                        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="name" />
                      </label>
                      <label>
                        <span>{mode === "changes" ? t("What would you like to change?") : t("Note (optional)")}</span>
                        <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={4} required={mode === "changes"} />
                      </label>
                      {mode === "approved" && (
                        <p className="share-note">{t("By approving, you confirm the pieces, sizes and slab shown here. Your fabricator will contact you before cutting.")}</p>
                      )}
                      {formError && <p className="share-error" role="alert">{t(formError)}</p>}
                      <button className="share-send" disabled={busy}>
                        {busy ? t("Sending…") : mode === "approved" ? t("Approve project") : t("Send request")}
                      </button>
                    </>
                  )}
                </form>
              )}
            </section>
          </div>
        </div>
      </main>
      <footer className="share-foot">
        {(contact.length > 0 || share.contact.address) && (
          <p className="share-contact">
            <b>{share.firm || t("Your stone fabricator")}</b>
            {share.contact.address && <span>{share.contact.address}</span>}
            {share.contact.phone && <a href={"tel:" + share.contact.phone.replace(/[^+\d]/g, "")}>{share.contact.phone}</a>}
            {share.contact.email && <a href={"mailto:" + share.contact.email}>{share.contact.email}</a>}
          </p>
        )}
        <span>
          {t("Made with")} <a href="/">Jeo Stone Studio</a>
        </span>
      </footer>
    </div>
  );
}
