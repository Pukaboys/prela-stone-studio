"use client";
/**
 * Desktop app: licence notice under the header.
 * - Limited mode (licence ended, or no check-in for 24 hours): what is
 *   switched off, with "Check again", "Renew" and "Sign in again".
 * - No internet connection: a warning whenever the licence check cannot reach
 *   the website, with the hours of full use left.
 */
import { useState } from "react";
import { AlertTriangle, LockKeyhole, RefreshCw } from "lucide-react";
import type { StudioUser } from "@/components/studio/gate";

import { locale, msg, useLang, useT, type Lang } from "@/lib/i18n";
type DesktopUser = Extract<StudioUser, { mode: "desktop" }>;

const fmtIn = (lang: Lang) => (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale(lang), { day: "numeric", month: "long", year: "numeric" }) : "");

export default function LicenceBanner({ user }: { user: DesktopUser }) {
  const t = useT();
  const fmt = fmtIn(useLang());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const check = async () => {
    setBusy(true);
    setNote("");
    try {
      await user.recheck();
      setNote(msg("Checked."));
    } catch {
      setNote(msg("Could not reach the website. Check the internet connection."));
    } finally {
      setBusy(false);
    }
  };

  if (user.limited) {
    const offline = user.reason === "offline-too-long";
    return (
      <div className="licence-banner limited" role="alert">
        <LockKeyhole size={18} />
        <div>
          <b>{t("Limited mode")}</b>
          <span>
            {offline
              ? t("The app could not check your licence since {date}. Connect to the internet and press Check again.", { date: fmt(user.lastCheck) })
              : t("Your licence ended on {date}. Renew it on your account, then press Check again.", { date: fmt(user.expiresAt) })}{" "}
            {t("Until then you can open and look at projects; adding pieces, saving, photos, exports and downloads are switched off.")}
          </span>
        </div>
        <div className="licence-actions">
          <button onClick={check} disabled={busy}>
            <RefreshCw size={15} /> {busy ? t("Checking…") : t("Check again")}
          </button>
          {user.server && !offline && (
            <a className="button-link primary" href={`${user.server}/account`} target="_blank" rel="noreferrer">
              {t("Renew")}
            </a>
          )}
          <button
            className="quiet"
            onClick={async () => {
              await fetch("/api/desktop/licence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "signout" }) });
              window.location.reload();
            }}
          >
            {t("Sign in with another account")}
          </button>
          {note && <small>{t(note)}</small>}
        </div>
      </div>
    );
  }

  if (user.online === false)
    return (
      <div className="licence-banner offline" role="status">
        <AlertTriangle size={18} />
        <div>
          <b>{t("No internet connection")}</b>
          <span>
            {t("Connect to the internet within {n} hours so the app can check your licence. Otherwise it switches to limited mode (view only) until it can.", { n: user.offlineHoursLeft })}
          </span>
        </div>
        <div className="licence-actions">
          <button onClick={check} disabled={busy}>
            <RefreshCw size={15} /> {busy ? t("Checking…") : t("Check again")}
          </button>
          {note && <small>{t(note)}</small>}
        </div>
      </div>
    );

  return null;
}
