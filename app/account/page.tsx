"use client";
/** Account: licence status, buying a plan, computers, downloads, password. */
import { useCallback, useEffect, useState } from "react";
import "../site.css";
import { SiteFooter, SiteHeader } from "@/components/site/chrome";
import type { PublicAccount } from "@/lib/accounts";
import { PLANS } from "@/lib/plans";
import { CONTACT } from "@/lib/site-config";
import TeamCard from "@/components/site/team-card";
import Rich from "@/components/site/rich";
import { locale, msg, useLang, useT, type T } from "@/lib/i18n";

const PLAN_LABEL: Record<string, string> = { trial: msg("Free trial"), monthly: msg("Monthly plan"), yearly: msg("Yearly plan") };

async function post<T>(url: string, data: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const json = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(json.error ?? msg("Something went wrong. Please try again."));
  return json;
}

/** Ways to reach the owner to buy a plan (from lib/site-config). */
const contactLinks = (t: T, subject: string) =>
  [
    CONTACT.email && { href: `mailto:${CONTACT.email}?subject=${encodeURIComponent(subject)}`, label: t("Email {value}", { value: CONTACT.email }) },
    CONTACT.whatsapp && { href: `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(subject)}`, label: "WhatsApp" },
    CONTACT.phone && { href: `tel:${CONTACT.phone.replace(/\s+/g, "")}`, label: t("Call {value}", { value: CONTACT.phone }) },
  ].filter((x): x is { href: string; label: string } => !!x);

export default function AccountPage() {
  const t = useT();
  const lang = useLang();
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(locale(lang), { day: "numeric", month: "long", year: "numeric" });
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [ownerPending, setOwnerPending] = useState(false);
  const [mail, setMail] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<Record<string, number | null>>({});
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pw, setPw] = useState({ current: "", next: "" });
  const [cardPay, setCardPay] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ account: PublicAccount | null; desktop: boolean; ownerPending?: boolean; mail?: boolean }>)
      .then((me) => {
        if (me.desktop) window.location.replace("/studio");
        else if (!me.account) window.location.replace("/login?next=/account");
        else {
          setAccount(me.account);
          setOwnerPending(!!me.ownerPending);
          setMail(!!me.mail);
        }
      });
    fetch("/api/app-version")
      .then((r) => r.json() as Promise<{ version: string | null; downloads?: Record<string, number | null> }>)
      .then((v) => {
        setVersion(v.version);
        setDownloads(v.downloads ?? {});
      })
      .catch(() => undefined);
    fetch("/api/pay/pok", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ enabled?: boolean }>)
      .then((v) => setCardPay(!!v.enabled))
      .catch(() => undefined);
  }, []);

  // Back from POK's payment page: /account?payment=<ref> (or =failed).
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("payment");
    if (!ref) return;
    window.history.replaceState(null, "", "/account");
    let stop = false;
    (async () => {
      await Promise.resolve();
      if (ref === "failed") {
        setMessage({ kind: "error", text: msg("The card payment was not completed. No money was taken.") });
        return;
      }
      for (let i = 0; i < 12 && !stop; i++) {
        try {
          const r = await post<{ state: string; account?: PublicAccount }>("/api/pay/pok", { action: "check", ref });
          if (r.state === "paid") {
            if (r.account) setAccount(r.account);
            setMessage({ kind: "ok", text: msg("Payment received. Thank you! Your licence is extended.") });
            return;
          }
          if (r.state === "unknown") return;
        } catch {
          /* try again */
        }
        setMessage({ kind: "ok", text: msg("Waiting for POK to confirm the payment…") });
        await new Promise((res) => setTimeout(res, 5000));
      }
      if (!stop) setMessage({ kind: "ok", text: msg("POK has not confirmed the payment yet. Your licence is extended as soon as it does; you can close this page.") });
    })();
    return () => {
      stop = true;
    };
  }, []);

  const payByCard = async (plan: string) => {
    setPaying(plan);
    setMessage(null);
    try {
      const { url } = await post<{ url: string }>("/api/pay/pok", { plan });
      window.location.assign(url);
    } catch (e) {
      setPaying(null);
      setMessage({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const onError = useCallback((text: string) => setMessage({ kind: "error", text }), []);

  if (!account) return <div className="site"><SiteHeader signedIn /><main className="account-page wrap" aria-busy="true" /></div>;
  const l = account.licence;

  return (
    <div className="site">
      <SiteHeader signedIn />
      <main className="account-page wrap">
        <div className="account-head">
          <div>
            <p className="eyebrow">{t("My account")}</p>
            <h1>{account.name || account.email}</h1>
            {account.name && <p className="muted">{account.email}</p>}
          </div>
          <div className="account-actions">
            <a className="btn btn-primary" href="/studio">{t("Open the studio")}</a>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                await fetch("/api/auth/logout", { method: "POST" });
                window.location.href = "/";
              }}
            >
              {t("Sign out")}
            </button>
          </div>
        </div>

        {message && (
          <p className={"account-message " + message.kind} role={message.kind === "error" ? "alert" : "status"}>
            {t(message.text)}
          </p>
        )}

        {ownerPending && (
          <div className="verify-banner" role="status">
            <p>
              <b>Owner account.</b>{" "}
              {mail
                ? "Prove this is your mailbox with the confirmation link we send to it. This account then works on the admin page only."
                : `Email is not set up yet. To open the admin page, set ADMIN_ACCOUNT_ID = ${account.id} in the website settings (Hostinger → Environment variables).`}
            </p>
            {mail && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={async () => {
                  try {
                    await post("/api/auth/verify", { action: "resend" });
                    setMessage({ kind: "ok", text: `We sent a confirmation link to ${account.email}.` });
                  } catch (e) {
                    onError(e instanceof Error ? e.message : String(e));
                  }
                }}
              >
                Send the link
              </button>
            )}
          </div>
        )}

        {!account.emailVerified && (
          <div className="verify-banner" role="status">
            <p>
              <Rich text={t("<b>Confirm your email.</b> We sent a link to {email}. Open it to use the studio and the desktop app.", { email: account.email })} />
            </p>
            <button
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                try {
                  await post("/api/auth/verify", { action: "resend" });
                  setMessage({ kind: "ok", text: t("We sent a new link to {email}. Check your spam folder too.", { email: account.email }) });
                } catch (e) {
                  onError(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              {t("Send the link again")}
            </button>
          </div>
        )}

        <section className="account-card licence-card">
          <div>
            <h2>{t(PLAN_LABEL[l.plan] ?? l.plan)}</h2>
            <p className={l.active ? "status-ok" : "status-bad"}>
              {l.active
                ? t("Active until {date} · days left: {n}", { date: fmtDate(l.expiresAt), n: l.daysLeft })
                : t("Ended on {date}", { date: fmtDate(l.expiresAt) })}
            </p>
          </div>
          <p className="muted">
            {l.plan === "trial"
              ? t("Choose a plan below to keep using the studio after the trial. Your projects are kept.")
              : t("Buying again extends your licence from its current end date.")}
          </p>
        </section>

        <section className="account-card" id="plans">
          <h2>{l.plan === "trial" ? t("Choose a plan") : t("Renew or extend")}</h2>
          <div className="plan-grid">
            {PLANS.map((p) => (
              <div key={p.id} className="plan-option">
                <div className="plan-head">
                  <b>{t(p.name)}</b>
                  {p.note && <span className="badge">{t(p.note)}</span>}
                </div>
                <p className="price">
                  €{p.price} <small>{t(p.per)}</small>
                </p>
                <p className="muted">{t("Every feature · online studio + {n} computers", { n: p.devices })}</p>
                {cardPay && (
                  <button className="btn btn-primary" disabled={paying !== null} onClick={() => payByCard(p.id)}>
                    {paying === p.id ? t("Opening POK…") : t("Pay €{price} by card", { price: p.price })}
                  </button>
                )}
              </div>
            ))}
          </div>
          {cardPay && <p className="muted pay-note">{t("Card payments are handled securely by POK. Your licence is extended as soon as the payment is confirmed.")}</p>}
          <h3>{cardPay ? t("Or pay by bank transfer") : t("How to buy")}</h3>
          <ol className="buy-steps">
            <li>{t("Contact us with the plan you want and your account email ({email}).", { email: account.email })}</li>
            <li>{t("We send you the bank details; pay by bank transfer.")}</li>
            <li>{t("As soon as the payment arrives your licence is extended. You see it here, and the desktop app updates by itself.")}</li>
          </ol>
          <div className="buy-contact">
            {contactLinks(t, `Jeo Stone Studio licence for ${account.email}`).map((c) => (
              <a key={c.href} className="btn btn-ghost" href={c.href}>
                {c.label}
              </a>
            ))}
            {contactLinks(t, "").length === 0 && (
              <a className="btn btn-ghost" href="/#contact">
                {t("Contact us")}
              </a>
            )}
          </div>
        </section>

        <section className="account-card">
          <h2>{t("Desktop app")}</h2>
          {l.plan === "trial" ? (
            <p className="muted">
              {t("The desktop app comes with a paid plan. Choose a plan above; the download appears here once your licence is active.")}
            </p>
          ) : (
          <>
          <p className="muted">
            {t("Download, install and sign in with this account. Computers your licence works on: {n}.", { n: l.maxDevices })}
            {version ? " " + t("Latest version: {version}.", { version }) : ""}
          </p>
          <div className="download-row">
            {(
              [
                ["windows", "Windows"],
                ["mac-arm", "Mac (Apple Silicon)"],
                ["mac-intel", "Mac (Intel)"],
                ["mac-legacy", "Mac (macOS 11)"],
              ] as const
            ).map(([id, label]) =>
              downloads[id] != null ? (
                <a key={id} className="btn btn-ghost" href={`/api/download?platform=${id}`}>
                  {label}
                  {downloads[id] ? <small className="dl-size">{(downloads[id]! / 1048576).toFixed(0)} MB</small> : null}
                </a>
              ) : (
                <span key={id} className="btn btn-ghost is-disabled" aria-disabled="true" title={t("Coming soon")}>
                  {label} <small className="dl-size">{t("soon")}</small>
                </span>
              ),
            )}
          </div>
          </>
          )}
          <h3>{t("Computers using your licence ({n} of {max})", { n: account.devices.length, max: l.maxDevices })}</h3>
          {account.devices.length === 0 ? (
            <p className="muted">{t("None yet. Sign in to the desktop app to activate a computer.")}</p>
          ) : (
            <ul className="device-list">
              {account.devices.map((d) => (
                <li key={d.id}>
                  <span>
                    <b>{d.name}</b>
                    <small>{t("Activated {date} · last seen {seen}", { date: fmtDate(d.activatedAt), seen: fmtDate(d.lastSeen) })}</small>
                  </span>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      if (!confirm(t("Remove “{name}”? It will ask to sign in again.", { name: d.name }))) return;
                      try {
                        setAccount((await post<{ account: PublicAccount }>("/api/account/devices", { deviceId: d.id })).account);
                      } catch (e) {
                        onError(e instanceof Error ? e.message : String(e));
                      }
                    }}
                  >
                    {t("Remove")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <TeamCard onError={onError} onDone={(text) => setMessage({ kind: "ok", text })} />

        <section className="account-card" id="browsers">
          <h2>
            {t("Browsers ({n} of {max})", { n: account.browsers.length, max: account.maxBrowsers })}
          </h2>
          <p className="muted">
            {t("The online studio can be open in {n} browsers at a time. To use another browser, sign out in one of these first.", { n: account.maxBrowsers })}
          </p>
          <ul className="device-list">
            {account.browsers.map((b) => (
              <li key={b.id}>
                <span>
                  <b>
                    {b.name}
                    {b.current ? " · " + t("this browser") : ""}
                  </b>
                  <small>
                    {t("Signed in {date} · last used {seen}", { date: fmtDate(b.createdAt), seen: fmtDate(b.lastSeen) })}
                  </small>
                </span>
                {!b.current && (
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      if (!confirm(t("Sign out “{name}”?", { name: b.name }))) return;
                      try {
                        setAccount((await post<{ account: PublicAccount }>("/api/account/browsers", { sessionId: b.id })).account);
                      } catch (e) {
                        onError(e instanceof Error ? e.message : String(e));
                      }
                    }}
                  >
                    {t("Sign out")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="account-card">
          <h2>{t("Password")}</h2>
          <form
            className="password-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await post("/api/auth/password", pw);
                setPw({ current: "", next: "" });
                setMessage({ kind: "ok", text: t("Password changed. Other devices and browsers were signed out.") });
              } catch (err) {
                onError(err instanceof Error ? err.message : String(err));
              }
            }}
          >
            <label className="auth-field">
              <span>{t("Current password")}</span>
              <input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />
            </label>
            <label className="auth-field">
              <span>{t("New password")}</span>
              <input type="password" autoComplete="new-password" minLength={10} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required />
            </label>
            <button className="btn btn-ghost">{t("Change password")}</button>
          </form>
        </section>

        {account.payments.length > 0 && (
          <section className="account-card">
            <h2>{t("Payments")}</h2>
            <ul className="device-list">
              {account.payments
                .slice()
                .reverse()
                .map((p) => (
                  <li key={p.orderId}>
                    <span>
                      <b>{t(PLAN_LABEL[p.plan])} · €{p.amount}</b>
                      <small>
                        {fmtDate(p.at)}
                        {p.note ? ` · ${p.note}` : ""}
                        {p.invoice?.number ? ` · ${t("Invoice {number}", { number: p.invoice.number })}` : ""}
                      </small>
                    </span>
                    {p.invoice?.id && (
                      <a className="btn btn-ghost" href={"/api/account/invoice?order=" + encodeURIComponent(p.orderId)} target="_blank" rel="noreferrer">
                        {t("Invoice (PDF)")}
                      </a>
                    )}
                  </li>
                ))}
            </ul>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
