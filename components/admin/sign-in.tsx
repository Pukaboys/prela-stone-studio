"use client";
/** Admin sign-in: email and password, then the authenticator code. */
import { useState } from "react";

export default function AdminSignIn({ notice, onDone }: { notice?: string; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"password" | "code">("password");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", email, password, ...(step === "code" ? { code } : {}) }),
      });
      const data = (await r.json().catch(() => ({}))) as { need?: string; error?: string };
      if (r.ok) return onDone();
      if (r.status === 428 && data.need === "code") return setStep("code");
      setCode("");
      if (r.status === 401) setStep("password");
      setError(data.error ?? "Something went wrong. Please try again.");
    } catch {
      setError("Could not reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="adm-gate">
      <form className="adm-gate-card" onSubmit={submit}>
        <div className="adm-brand">
          <img src="/favicon.svg" alt="" width={34} height={34} />
          <span>Jeo Stone Studio</span>
        </div>
        <h1>{step === "code" ? "Enter your code" : "Admin sign-in"}</h1>
        {notice && !error && step === "password" && (
          <p className="muted" role="status">
            {notice}
          </p>
        )}
        {step === "password" ? (
          <>
            <label className="auth-field" key="email">
              <span>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
            </label>
            <label className="auth-field" key="password">
              <span>Password</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </label>
          </>
        ) : (
          <label className="auth-field" key="code">
            <span>6-digit code from your authenticator app</span>
            <input className="code-input" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" maxLength={12} required autoFocus />
            <small>No phone? Use one of your recovery codes.</small>
          </label>
        )}
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary auth-submit" disabled={busy}>
          {busy ? "Checking…" : step === "code" ? "Sign in" : "Continue"}
        </button>
        {step === "code" && (
          <button
            type="button"
            className="adm-link"
            onClick={() => {
              setStep("password");
              setCode("");
              setError("");
            }}
          >
            Back
          </button>
        )}
      </form>
    </main>
  );
}
