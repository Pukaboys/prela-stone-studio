"use client";
/** Admin overview: numbers, live website visitors, forgotten passwords, licences about to end, latest payments. */
import { useState } from "react";
import { PLAN_LABEL, fmtDate, fmtTime, type Customer } from "@/components/admin/api";
import AdminRealtime from "@/components/admin/realtime";

const DAY = 864e5;
const euro = (n: number) => `€${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export default function AdminOverview({ customers, onOpen }: { customers: Customer[]; onOpen: (id: string) => void }) {
  const [now] = useState(() => Date.now());
  const today = new Date(now);
  const paying = customers.filter((c) => c.licence.active && c.licence.plan !== "trial");
  const trials = customers.filter((c) => c.licence.active && c.licence.plan === "trial");
  const payments = customers.flatMap((c) => c.payments.map((p) => ({ ...p, customer: c }))).sort((a, b) => b.at.localeCompare(a.at));
  const sum = (since: Date) => payments.filter((p) => new Date(p.at) >= since).reduce((n, p) => n + (Number(p.amount) || 0), 0);
  const soon = customers
    .map((c) => ({ c, left: (new Date(c.licence.expiresAt).getTime() - now) / DAY }))
    .filter(({ left }) => left > -14 && left <= 14)
    .sort((a, b) => a.left - b.left);
  const forgot = customers.filter((c) => c.resetAsked && now - new Date(c.resetAsked).getTime() < 14 * DAY).sort((a, b) => b.resetAsked!.localeCompare(a.resetAsked!));
  const stats: [string, string | number][] = [
    ["Customers", customers.length],
    ["Paying", paying.length],
    ["On trial", trials.length],
    ["Received this month", euro(sum(new Date(today.getFullYear(), today.getMonth(), 1)))],
    ["Received this year", euro(sum(new Date(today.getFullYear(), 0, 1)))],
  ];

  return (
    <>
      <h1>Overview</h1>
      <dl className="adm-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <AdminRealtime />

      {forgot.length > 0 && (
        <section className="account-card">
          <h2>Forgot their password</h2>
          <p className="muted">Open the customer, press Forgot password and send them the link. Check first that the request is really theirs.</p>
          <ul className="adm-lines">
            {forgot.map((c) => (
              <li key={c.id}>
                <button className="adm-link" onClick={() => onOpen(c.id)}>
                  {c.name || c.email}
                </button>
                <span className="muted">{c.name && c.email}</span>
                <span>{fmtTime(c.resetAsked!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="account-card">
        <h2>Ending soon or just ended</h2>
        {soon.length === 0 ? (
          <p className="muted">No licence or trial ends within two weeks.</p>
        ) : (
          <ul className="adm-lines">
            {soon.map(({ c, left }) => (
              <li key={c.id}>
                <button className="adm-link" onClick={() => onOpen(c.id)}>
                  {c.name || c.email}
                </button>
                <span className="muted">{PLAN_LABEL[c.licence.plan] ?? c.licence.plan}</span>
                <span className={left > 0 ? "status-ok" : "status-bad"}>
                  {left > 0 ? "ends" : "ended"} {fmtDate(c.licence.expiresAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="account-card">
        <h2>Latest payments</h2>
        {payments.length === 0 ? (
          <p className="muted">No payments yet. They appear here when you add a plan to a customer.</p>
        ) : (
          <ul className="adm-lines">
            {payments.slice(0, 8).map((p) => (
              <li key={p.orderId + p.customer.id}>
                <button className="adm-link" onClick={() => onOpen(p.customer.id)}>
                  {p.customer.name || p.customer.email}
                </button>
                <span className="muted">
                  {PLAN_LABEL[p.plan] ?? p.plan} · {fmtDate(p.at)}
                  {p.note && ` · ${p.note}`}
                </span>
                <b>€{p.amount}</b>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
