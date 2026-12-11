"use client";
/**
 * Forgotten password.
 * Without ?token: ask for the email and send a reset link (or, while email is
 * not set up, pass the request on to the admin page).
 * With ?token (from the link): choose a new password.
 */
import { useEffect, useState } from "react";
import "../site.css";
import { SiteFooter, SiteHeader } from "@/components/site/chrome";
import { msg, useT } from "@/lib/i18n";

async function post(url: string, data: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const json = (await r.json().catch(() => ({}))) as { error?: string; sent?: boolean };
  if (!r.ok) throw new Error(json.error ?? msg("Something went wrong. Please try again."));
  return json;
}

export default function Reset() {
  const t = useT();
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [sent, setSent] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    // After the first render (keeps server and client markup equal).
    Promise.resolve().then(() => setToken(token));
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="site">
      <SiteHeader signedIn={false} />
      <main className="auth-page">
        {token ? (
          <form
            className="auth-card"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await post("/api/auth/reset", { token, password });
                window.location.href = "/account";
              });
            }}
          >
            <h1>{t("Choose a new password")}</h1>
            <p className="muted">{t("Setting a new password signs out every browser that uses this account.")}</p>
            <label className="auth-field">
              <span>{t("New password")}</span>
              <input type="password" autoComplete="new-password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
              <small>{t("At least 10 characters, with letters and a number.")}</small>
            </label>
            {error && (
              <p className="auth-error" role="alert">
                {t(error)}
              </p>
            )}
            <button className="btn btn-primary auth-submit" disabled={busy}>
              {busy ? t("Please wait…") : t("Save new password")}
            </button>
            {error && (
              <p className="auth-foot muted">
                <a href="/reset">
                  {t("Ask for a new link")}
                </a>
              </p>
            )}
          </form>
        ) : (
          <form
            className="auth-card"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                setSent((await post("/api/auth/forgot", { email })).sent !== false);
                setDone(email);
              });
            }}
          >
            <h1>{t("Forgot your password?")}</h1>
            {done ? (
              <p className="auth-ok" role="status">
                {sent
                  ? t("If an account exists for {email}, we have sent it a link to choose a new password. It works for 1 hour. Check your spam folder if it does not arrive.", { email: done })
                  : t("We have received your request. If an account exists for {email}, we will contact you with a link to choose a new password.", { email: done })}
              </p>
            ) : (
              <>
                <p className="muted">{t("Enter your account email and we will send you a link to choose a new password.")}</p>
                <label className="auth-field">
                  <span>{t("Email")}</span>
                  <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
                </label>
                {error && (
                  <p className="auth-error" role="alert">
                    {t(error)}
                  </p>
                )}
                <button className="btn btn-primary auth-submit" disabled={busy}>
                  {busy ? t("Please wait…") : t("Ask for a reset link")}
                </button>
              </>
            )}
            <p className="auth-foot muted">
              <a href="/login">
                {t("Back to sign in")}
              </a>
            </p>
          </form>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
