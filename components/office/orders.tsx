"use client";
/** Orders: every project as a job, with its customer, status and due date. */
import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { Customer } from "@/lib/office";
import { JOB_STATUSES } from "@/lib/model";
import { api, openInStudio, STATUS_LABEL, type ProjectRow } from "@/components/office/api";
import { locale, useLang, useT } from "@/lib/i18n";

const OPEN = new Set(["quote", "approved", "cutting", "finishing", "ready"]);

export default function Orders({
  projects,
  customers,
  onChange,
  notify,
}: {
  projects: ProjectRow[];
  customers: Customer[];
  onChange: (list: ProjectRow[]) => void;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  const [filter, setFilter] = useState<"open" | "all" | string>("open");
  const [query, setQuery] = useState("");
  const byId = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const today = new Date().toISOString().slice(0, 10);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects
      .filter((p) => (filter === "all" ? true : filter === "open" ? OPEN.has(p.status) : p.status === filter))
      .filter((p) => {
        if (!q) return true;
        const c = byId.get(p.customerId);
        return [p.name, c?.name ?? "", c?.company ?? ""].some((v) => v.toLowerCase().includes(q));
      })
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || b.updated.localeCompare(a.updated));
  }, [projects, filter, query, byId]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of projects) m[p.status] = (m[p.status] ?? 0) + 1;
    return m;
  }, [projects]);

  async function patch(p: ProjectRow, values: Partial<Pick<ProjectRow, "status" | "customerId" | "due">>) {
    const before = projects;
    onChange(projects.map((x) => (x.id === p.id ? { ...x, ...values } : x)));
    try {
      await api("/api/projects", { method: "PATCH", json: { id: p.id, ...values } });
    } catch (e) {
      onChange(before);
      notify("error", e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="office-orders">
      <div className="office-tools">
        <input placeholder={t("Search jobs or customers")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("Search jobs")} />
        <div className="office-filters" role="group" aria-label={t("Show")}>
          <button aria-pressed={filter === "open"} onClick={() => setFilter("open")}>
            {t("In progress")} ({projects.filter((p) => OPEN.has(p.status)).length})
          </button>
          {JOB_STATUSES.map((s) => (
            <button key={s} aria-pressed={filter === s} onClick={() => setFilter(s)} disabled={!counts[s]}>
              {t(STATUS_LABEL[s])} ({counts[s] ?? 0})
            </button>
          ))}
          <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
            {t("All")} ({projects.length})
          </button>
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="hint">{projects.length ? t("No job matches.") : t("No projects yet. Projects you save in the studio appear here as jobs.")}</p>
      ) : (
        <div className="office-table-wrap">
          <table className="office-table">
            <thead>
              <tr>
                <th>{t("Job")}</th>
                <th>{t("Customer")}</th>
                <th>{t("Status")}</th>
                <th>{t("Due")}</th>
                <th>{t("Changed")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const late = p.due && p.due < today && OPEN.has(p.status);
                return (
                  <tr key={p.id}>
                    <td>
                      <b>{p.name}</b>
                    </td>
                    <td>
                      <select value={p.customerId} onChange={(e) => patch(p, { customerId: e.target.value })} aria-label={t("Customer of {name}", { name: p.name })}>
                        <option value="">—</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name || c.company}
                          </option>
                        ))}
                        {p.customerId && !byId.has(p.customerId) && <option value={p.customerId}>{t("(deleted customer)")}</option>}
                      </select>
                    </td>
                    <td>
                      <select className={"status " + p.status} value={p.status} onChange={(e) => patch(p, { status: e.target.value })} aria-label={t("Status of {name}", { name: p.name })}>
                        {JOB_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {t(STATUS_LABEL[s])}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="date"
                        className={late ? "late" : ""}
                        value={p.due}
                        onChange={(e) => patch(p, { due: e.target.value })}
                        aria-label={t("Due date of {name}", { name: p.name })}
                        title={late ? t("Past the due date") : undefined}
                      />
                    </td>
                    <td className="muted">{new Date(p.updated).toLocaleDateString(locale(lang))}</td>
                    <td>
                      <button className="office-icon" title={t("Open in the studio")} onClick={() => openInStudio(p.id)}>
                        <ExternalLink />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
