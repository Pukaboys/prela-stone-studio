"use client";
/** Sign in, or create an account (starts the free trial). */
import { useEffect, useState } from "react";
import "../site.css";
import { SiteFooter, SiteHeader } from "@/components/site/chrome";
import { TRIAL_DAYS } from "@/lib/plans";
import { msg, useT } from "@/lib/i18n";
import { trackNextPage } from "@/lib/meta-pixel";

/**
 * Only same-site paths are allowed as a return address. Checked by resolving
 * it like the browser will: "/\evil.com" or "/%09/evil.com" would otherwise
 * pass a simple "starts with one slash" test and leave the site.
 */
function safeNext(raw: string | null) {
  if (!raw || !raw.startsWith("/") || /[\\\s]/.test(raw)) return "/account";
  try {
    const u = new URL(raw, window.location.origin);
    if (u.origin === window.location.origin)
      return u.pathname + u.search + u.hash;
  } catch {
    // not a valid address
  }
  return "/account";
}

export default function Login() {
  const t = useT();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [next, setNext] = useState("/account");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [accept, setAccept] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    // Apply the link's options after the first render (keeps server and client markup equal).
    Promise.resolve().then(() => {
      if (q.get("mode") === "signup") setMode("signup");
      setNext(safeNext(q.get("next")));
      if (q.get("signedout"))
        setError(
          msg(
            "This browser was signed out from another browser or by a password change. Sign in again.",
          ),
        );
    });
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ account: unknown }>)
      .then((me) => {
        if (me.account) window.location.replace(safeNext(q.get("next")));
      })
      .catch(() => undefined);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch(
        mode === "signup" ? "/api/auth/signup" : "/api/auth/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            mode === "signup" ? { ...form, acceptTerms: accept } : form,
          ),
        },
      );
      const data = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok)
        setError(data.error ?? msg("Something went wrong. Please try again."));
      else {
        if (mode === "signup") trackNextPage("CompleteRegistration");
        window.location.href = next;
      }
    } catch {
      setError(msg("Could not reach the server. Check your connection."));
    } finally {
      setBusy(false);
    }
  }

  const set =
    (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm({ ...form, [k]: e.target.value });

  return (
    <div className="site">
      <SiteHeader signedIn={false} />
      <main className="auth-page">
        <form className="auth-card" onSubmit={submit}>
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signin"}
              onClick={() => setMode("signin")}
            >
              {t("Sign in")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              onClick={() => setMode("signup")}
            >
              {t("Create account")}
            </button>
          </div>
          <h1>
            {mode === "signup"
              ? t("Start your {days}-day free trial", { days: TRIAL_DAYS })
              : t("Welcome back")}
          </h1>
          <p className="muted">
            {mode === "signup"
              ? t(
                  "Every feature, in the browser and on one computer. No card needed.",
                )
              : t(
                  "Sign in to open the studio, manage your licence and download the app.",
                )}
          </p>
          {mode === "signup" && (
            <label className="auth-field">
              <span>{t("Name or company (optional)")}</span>
              <input
                value={form.name}
                onChange={set("name")}
                autoComplete="organization"
                maxLength={80}
              />
            </label>
          )}
          <label className="auth-field">
            <span>{t("Email")}</span>
            <input
              type="email"
              value={form.email}
              onChange={set("email")}
              autoComplete="username"
              required
              autoFocus
            />
          </label>
          <label className="auth-field">
            <span>{t("Password")}</span>
            <input
              type="password"
              value={form.password}
              onChange={set("password")}
              autoComplete={
                mode === "signup" ? "new-password" : "current-password"
              }
              minLength={mode === "signup" ? 10 : undefined}
              required
            />
            {mode === "signup" && (
              <small>
                {t("At least 10 characters, with letters and a number.")}
              </small>
            )}
            {mode === "signin" && (
              <a className="auth-forgot" href="/reset">
                {t("Forgot password?")}
              </a>
            )}
          </label>
          {mode === "signup" && (
            <div className="auth-terms">
              <label className="auth-check">
                <input
                  type="checkbox"
                  checked={accept}
                  onChange={(e) => setAccept(e.target.checked)}
                  required
                />
                <span>
                  {t(
                    "I accept the Terms of Service, I have read the Privacy Policy, and I use Jeo Stone Studio for my business.",
                  )}
                </span>
              </label>
              <p className="auth-terms-links">
                <a href="/terms" target="_blank">
                  {t("Terms of Service")}
                </a>
                <a href="/privacy" target="_blank">
                  {t("Privacy Policy")}
                </a>
              </p>
            </div>
          )}
          {error && (
            <p className="auth-error" role="alert">
              {t(error)}
            </p>
          )}
          <button className="btn btn-primary auth-submit" disabled={busy}>
            {busy
              ? t("Please wait…")
              : mode === "signup"
                ? t("Create account and start trial")
                : t("Sign in")}
          </button>
          <p className="auth-foot muted">
            {mode === "signup" ? t("Already have an account?") : t("New here?")}{" "}
            <button
              type="button"
              className="link"
              onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
            >
              {mode === "signup"
                ? t("Sign in")
                : t("Start your {days}-day free trial", { days: TRIAL_DAYS })}
            </button>
          </p>
        </form>
      </main>
      <SiteFooter />
    </div>
  );
}
