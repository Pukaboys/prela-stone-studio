"use client";
/** Admin: find a customer, add a plan after they pay, help with a forgotten password, end a licence, sign them out. */
import { useMemo, useState } from "react";
import { PLAN_LABEL, fmtDate, fmtTime, isWarning, messageOf, postJson, type Customer } from "@/components/admin/api";
import { PLANS } from "@/lib/plans";

const FILTERS: { id: string; label: string; test: (c: Customer) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "paying", label: "Paying", test: (c) => c.licence.active && c.licence.plan !== "trial" },
  { id: "trial", label: "On trial", test: (c) => c.licence.active && c.licence.plan === "trial" },
  { id: "ended", label: "Ended", test: (c) => !c.licence.active },
];

type Props = { customers: Customer[]; open: string; onOpen: (id: string) => void; onChanged: (c: Customer) => void; onActivity: (id: string) => void };

export default function AdminCustomers({ customers, open, onOpen, onChanged, onActivity }: Props) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const f = FILTERS.find((x) => x.id === filter) ?? FILTERS[0];
    return customers.filter((c) => f.test(c) && (!s || c.email.includes(s) || (c.name ?? "").toLowerCase().includes(s)));
  }, [customers, q, filter]);

  return (
    <>
      <h1>Customers</h1>
      <div className="adm-tools">
        <input type="search" aria-label="Search by name or email" placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="adm-filter" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label} <small>{customers.filter(f.test).length}</small>
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="muted">{customers.length ? "No customer matches." : "No customers yet. They appear here when they create an account."}</p>
      ) : (
        <ul className="adm-customers">
          {shown.map((c) => {
            const l = c.licence;
            const isOpen = c.id === open;
            return (
              <li key={c.id} className={isOpen ? "open" : undefined}>
                <button type="button" className="adm-customer" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? "" : c.id)}>
                  <span>
                    <b>{c.name || c.email}</b>
                    {c.name && <small>{c.email}</small>}
                  </span>
                  <span>{PLAN_LABEL[l.plan] ?? l.plan}</span>
                  <span className={l.active ? "status-ok" : "status-bad"}>{l.active ? `until ${fmtDate(l.expiresAt)}` : `ended ${fmtDate(l.expiresAt)}`}</span>
                </button>
                {isOpen && <Detail customer={c} onChanged={onChanged} onActivity={() => onActivity(c.id)} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function Detail({ customer: c, onChanged, onActivity }: { customer: Customer; onChanged: (c: Customer) => void; onActivity: () => void }) {
  const last = PLANS[PLANS.length - 1];
  const [plan, setPlan] = useState<string>(last.id);
  const [amount, setAmount] = useState(String(last.price));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [link, setLink] = useState<{ url: string; hours: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const l = c.licence;

  const makeLink = async () => {
    if (!confirm(`Create a password reset link for ${c.email}? Whoever has the link can open this account, so send it only to the customer.`)) return;
    setBusy(true);
    setMessage(null);
    setCopied(false);
    try {
      setLink(await postJson<{ url: string; hours: number }>("accounts", { accountId: c.id, action: "reset" }));
    } catch (e) {
      setMessage({ kind: "error", text: messageOf(e) });
    } finally {
      setBusy(false);
    }
  };

  const run = async (data: object, question: string, done: string) => {
    if (!confirm(question)) return;
    setBusy(true);
    setMessage(null);
    try {
      onChanged((await postJson<{ account: Customer }>("accounts", { accountId: c.id, ...data })).account);
      setNote("");
      setMessage({ kind: "ok", text: done });
    } catch (e) {
      setMessage({ kind: "error", text: messageOf(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-detail">
      <form
        className="adm-grant"
        onSubmit={(e) => {
          e.preventDefault();
          const p = PLANS.find((x) => x.id === plan)!;
          run({ action: "grant", plan, amount, note }, `Add ${p.name} (${p.days} days) for ${c.email}, paid €${amount}?`, `${p.name} plan added.`);
        }}
      >
        <label>
          <span>Plan</span>
          <select
            value={plan}
            onChange={(e) => {
              setPlan(e.target.value);
              setAmount(String(PLANS.find((p) => p.id === e.target.value)?.price ?? ""));
            }}
          >
            {PLANS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · €{p.price}
              </option>
            ))}
          </select>
        </label>
        <label className="adm-amount">
          <span>Paid (€)</span>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="adm-note">
          <span>Note</span>
          <input placeholder="Bank transfer reference" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </label>
        <button className="btn btn-primary btn-sm" disabled={busy}>
          Add plan
        </button>
      </form>
      <p className="muted">{l.active && l.plan !== "trial" ? "A new plan extends from the current end date." : "The new plan starts today."}</p>
      {message && (
        <p className={"account-message " + message.kind} role={message.kind === "error" ? "alert" : "status"}>
          {message.text}
        </p>
      )}
      <dl className="adm-facts">
        <dt>Joined</dt>
        <dd>{fmtDate(c.createdAt)}</dd>
        <dt>Email</dt>
        <dd>{c.emailVerified ? c.email : `${c.email} (not confirmed)`}</dd>
        <dt>Computers</dt>
        <dd>
          {c.devices.length} of {l.maxDevices}
          {c.devices.map((d) => (
            <span key={d.id} className="adm-block">
              {d.name} · last used {fmtDate(d.lastSeen)}
            </span>
          ))}
        </dd>
        <dt>Browsers</dt>
        <dd>
          {c.browsers.length} of {c.maxBrowsers}
          {c.browsers.map((b) => (
            <span key={b.id} className="adm-block">
              {b.name} · last used {fmtDate(b.lastSeen)}
            </span>
          ))}
        </dd>
        <dt>Payments</dt>
        <dd>
          {c.payments.length === 0
            ? "None yet"
            : [...c.payments].reverse().map((p) => (
                <span key={p.orderId} className="adm-block">
                  {fmtDate(p.at)} · {PLAN_LABEL[p.plan] ?? p.plan} · €{p.amount}
                  {p.note && ` · ${p.note}`}
                  {p.orderId.startsWith("POK-") &&
                    (p.invoice?.id ? (
                      <>
                        {` · Invoice ${p.invoice.number ?? p.invoice.internalId}`}
                        {p.invoice.env === "sandbox" && " (demo)"}
                        {!p.invoice.fic && " · waiting for NIVF"}
                        {p.invoice.verifyUrl && (
                          <>
                            {" · "}
                            <a href={p.invoice.verifyUrl} target="_blank" rel="noreferrer">
                              check at tatime
                            </a>
                          </>
                        )}
                      </>
                    ) : (
                      <span className="status-bad"> · no fiscal invoice yet</span>
                    ))}
                </span>
              ))}
        </dd>
        {c.recent && c.recent.length > 0 && (
          <>
            <dt>Last activity</dt>
            <dd>
              {c.recent.map((e, i) => (
                <span key={e.at + i} className={"adm-block" + (isWarning(e.action) ? " status-bad" : "")}>
                  {[fmtTime(e.at), e.action, e.device, e.ip].filter(Boolean).join(" · ")}
                </span>
              ))}
            </dd>
          </>
        )}
      </dl>
      {link && (
        <div className="adm-reset" role="status">
          <label htmlFor="reset-link">Password reset link for {c.email}</label>
          <div>
            <input id="reset-link" readOnly value={link.url} onFocus={(e) => e.target.select()} />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() =>
                navigator.clipboard.writeText(link.url).then(
                  () => setCopied(true),
                  () => setMessage({ kind: "error", text: "Could not copy. Select the link and copy it yourself." }),
                )
              }
            >
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
          <p className="muted">Send it to the customer. It works once, for {link.hours} hours. Until they use it, the old password stays valid.</p>
        </div>
      )}
      <div className="adm-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onActivity}>
          All activity
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={makeLink}>
          Forgot password
        </button>
        {!c.emailVerified && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() =>
              run(
                { action: "confirm" },
                `Confirm ${c.email} by hand? Do this only when you know the address is theirs (e.g. they wrote to you from it) and the confirmation email did not arrive.`,
                "Email address confirmed. The studio is open for them.",
              )
            }
          >
            Confirm email
          </button>
        )}
        {c.browsers.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => run({ action: "signout" }, `Sign ${c.email} out of every browser? They can then sign in again.`, "Signed out of every browser.")}
          >
            Sign out browsers
          </button>
        )}
        {l.active && (
          <button
            type="button"
            className="btn btn-ghost btn-sm adm-danger"
            disabled={busy}
            onClick={() => run({ action: "end" }, `End the licence of ${c.email} now? The studio locks for them.`, "Licence ended.")}
          >
            End licence now
          </button>
        )}
      </div>
    </div>
  );
}
