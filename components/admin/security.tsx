"use client";
/** Admin security: two-step login, password, signed-in browsers, admin log. */
import { useState } from "react";
import { fmtTime, isWarning, messageOf, postJson, type AdminInfo, type AdminLog } from "@/components/admin/api";
import { TwoStepSetup } from "@/components/admin/two-step-setup";

export default function AdminSecurity({ info, log, onChanged }: { info: AdminInfo; log: AdminLog[]; onChanged: () => void }) {
  const [replacing, setReplacing] = useState(false);
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const left = info.recoveryLeft ?? 0;

  async function act(data: object, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      await postJson("session", data);
      setMessage({ kind: "ok", text: done });
      onChanged();
      return true;
    } catch (e) {
      setMessage({ kind: "error", text: messageOf(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  const set = (k: keyof typeof pw) => (e: React.ChangeEvent<HTMLInputElement>) => setPw({ ...pw, [k]: e.target.value });

  return (
    <>
      <h1>Security</h1>
      <p className="muted adm-lead">
        {info.email} signs in here only, not on the customer site. You are signed out after {info.idleMinutes} minutes without use, and after {info.sessionHours} hours
        in any case.
      </p>
      {message && (
        <p className={"account-message " + message.kind} role={message.kind === "error" ? "alert" : "status"}>
          {message.text}
        </p>
      )}

      {replacing ? (
        <TwoStepSetup
          replacing
          onDone={() => {
            setReplacing(false);
            onChanged();
          }}
        />
      ) : (
        <section className="account-card">
          <h2>Two-step login</h2>
          <p className={left <= 3 ? "status-bad" : "muted"}>
            On, with {left} recovery code{left === 1 ? "" : "s"} left.{left <= 3 && " Set it up again to get new ones."}
          </p>
          <div>
            <button className="btn btn-ghost btn-sm" onClick={() => setReplacing(true)}>
              New phone or new recovery codes
            </button>
          </div>
        </section>
      )}

      <section className="account-card">
        <h2>Password</h2>
        <form
          className="adm-password"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pw.next !== pw.again) return setMessage({ kind: "error", text: "The two new passwords are not the same." });
            if (await act({ action: "password", current: pw.current, next: pw.next }, "Password changed. Every other browser was signed out.")) setPw({ current: "", next: "", again: "" });
          }}
        >
          <label className="auth-field">
            <span>Current password</span>
            <input type="password" autoComplete="current-password" value={pw.current} onChange={set("current")} required />
          </label>
          <label className="auth-field">
            <span>New password</span>
            <input type="password" autoComplete="new-password" minLength={10} value={pw.next} onChange={set("next")} required />
          </label>
          <label className="auth-field">
            <span>New password again</span>
            <input type="password" autoComplete="new-password" minLength={10} value={pw.again} onChange={set("again")} required />
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>
            Change password
          </button>
        </form>
        <p className="muted">At least 10 characters, with letters and a number.</p>
      </section>

      <section className="account-card">
        <h2>Signed-in browsers</h2>
        <ul className="adm-lines">
          {(info.sessions ?? []).map((s) => (
            <li key={s.id}>
              <b>{s.name}</b>
              <span className="muted">
                signed in {fmtTime(s.createdAt)} · last used {fmtTime(s.lastSeen)}
              </span>
              {s.current ? (
                <span className="status-ok">This browser</span>
              ) : (
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ action: "end", sessionId: s.id }, `${s.name} was signed out.`)}>
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="account-card">
        <h2>Admin log</h2>
        <p className="muted">Every sign-in and change made here, this month and last month.</p>
        {log.length === 0 ? (
          <p className="muted">Nothing yet.</p>
        ) : (
          <ul className="activity-list">
            {log.map((e, i) => (
              <li key={e.at + i} className={isWarning(e.action) ? "activity-warn" : undefined}>
                <time>{fmtTime(e.at)}</time>
                <span>
                  <b>{e.action}</b>
                  {e.target && <> · {e.target}</>}
                  {e.detail && <small>{e.detail}</small>}
                </span>
                <small className="activity-who">{e.ip}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
