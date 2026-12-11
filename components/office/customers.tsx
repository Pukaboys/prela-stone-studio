"use client";
import { useMemo, useState } from "react";
import { Mail, Phone, Plus, Trash2 } from "lucide-react";
import type { Customer } from "@/lib/office";
import { api, type ProjectRow, STATUS_LABEL, openInStudio } from "@/components/office/api";
import { msg, useT } from "@/lib/i18n";

const EMPTY = { name: "", company: "", phone: "", email: "", address: "", notes: "" };

export default function Customers({
  customers,
  projects,
  onChange,
  notify,
}: {
  customers: Customer[];
  projects: ProjectRow[];
  onChange: (list: Customer[]) => void;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [edit, setEdit] = useState<(typeof EMPTY & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? customers.filter((c) => [c.name, c.company, c.phone, c.email, c.address].some((v) => v.toLowerCase().includes(q))) : customers;
  }, [customers, query]);

  async function save() {
    if (!edit) return;
    setBusy(true);
    try {
      const c = await api<Customer>("/api/customers", { json: edit });
      onChange([c, ...customers.filter((x) => x.id !== c.id)]);
      setEdit(null);
      notify("success", msg("Customer saved"));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove(c: Customer) {
    const jobs = projects.filter((p) => p.customerId === c.id).length;
    if (!confirm(t("Delete {name}?", { name: c.name || c.company }) + (jobs ? "\n\n" + t("Jobs that keep their drawings but lose the customer: {n}.", { n: jobs }) : ""))) return;
    try {
      await api("/api/customers?id=" + c.id, { method: "DELETE" });
      onChange(customers.filter((x) => x.id !== c.id));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="office-split">
      <div className="office-list">
        <div className="office-tools">
          <input placeholder={t("Search customers")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("Search customers")} />
          <button className="primary" onClick={() => setEdit({ ...EMPTY })}>
            <Plus /> {t("New customer")}
          </button>
        </div>
        {shown.length === 0 ? (
          <p className="hint">{customers.length ? t("No customer matches.") : t("No customers yet. Add your first one.")}</p>
        ) : (
          <ul className="office-cards">
            {shown.map((c) => {
              const jobs = projects.filter((p) => p.customerId === c.id);
              return (
                <li key={c.id} className={edit?.id === c.id ? "on" : ""}>
                  <button className="office-card-main" onClick={() => setEdit({ ...EMPTY, ...c })}>
                    <b>{c.name || c.company}</b>
                    <small>{[c.company && c.name ? c.company : "", c.phone, c.email].filter(Boolean).join(" · ") || t("No contact details")}</small>
                    {jobs.length > 0 && (
                      <small className="office-jobs">
                        {jobs.map((j) => `${j.name} (${t(STATUS_LABEL[j.status] ?? j.status)})`).join(" · ")}
                      </small>
                    )}
                  </button>
                  <span className="office-card-actions">
                    {c.phone && (
                      <a className="office-icon" href={`tel:${c.phone.replace(/\s+/g, "")}`} title={t("Call {value}", { value: c.phone })}>
                        <Phone />
                      </a>
                    )}
                    {c.email && (
                      <a className="office-icon" href={`mailto:${c.email}`} title={t("Email {value}", { value: c.email })}>
                        <Mail />
                      </a>
                    )}
                    <button className="office-icon" title={t("Delete")} onClick={() => remove(c)}>
                      <Trash2 />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {edit && (
        <form
          className="office-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h3>{edit.id ? t("Edit customer") : t("New customer")}</h3>
          <div className="twocol">
            <label className="field">
              <span>{t("Name")}</span>
              <input value={edit.name} maxLength={120} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
            </label>
            <label className="field">
              <span>{t("Company")}</span>
              <input value={edit.company} maxLength={120} onChange={(e) => setEdit({ ...edit, company: e.target.value })} />
            </label>
            <label className="field">
              <span>{t("Phone")}</span>
              <input value={edit.phone} maxLength={40} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
            </label>
            <label className="field">
              <span>{t("Email")}</span>
              <input type="email" value={edit.email} maxLength={120} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
            </label>
          </div>
          <label className="field">
            <span>{t("Address (site)")}</span>
            <input value={edit.address} maxLength={300} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("Notes")}</span>
            <textarea value={edit.notes} maxLength={2000} rows={3} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
          </label>
          {edit.id && (
            <div className="office-jobs-list">
              {projects
                .filter((p) => p.customerId === edit.id)
                .map((p) => (
                  <button type="button" key={p.id} onClick={() => openInStudio(p.id)}>
                    {p.name} · {t(STATUS_LABEL[p.status] ?? p.status)}
                  </button>
                ))}
            </div>
          )}
          <div className="office-form-actions">
            <button type="button" onClick={() => setEdit(null)}>
              {t("Cancel")}
            </button>
            <button className="primary" disabled={busy}>
              {busy ? t("Saving…") : t("Save customer")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
