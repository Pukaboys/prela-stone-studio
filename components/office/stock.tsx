"use client";
/** Stock: slabs and remnants in the yard, with photo, size, place and status. */
import { useMemo, useRef, useState } from "react";
import { Camera, Plus, Scissors, Trash2 } from "lucide-react";
import type { StockItem } from "@/lib/office";
import { STOCK_STATUSES } from "@/lib/stock-statuses";
import { api, uploadPhoto, type ProjectRow } from "@/components/office/api";
import { msg, useT } from "@/lib/i18n";

type Draft = Partial<StockItem>;
const NEW_SLAB: Draft = { kind: "slab", material: "", finish: "Polished", thickness: 20, w: 3200, h: 1600, location: "", ref: "", status: "available", notes: "", cost: 0, image: "" };
const STATUS_LABEL = { available: msg("Available"), reserved: msg("Reserved"), used: msg("Used") };
const m2 = (s: { w?: number; h?: number }) => ((s.w ?? 0) * (s.h ?? 0)) / 1e6;

export default function Stock({
  items,
  projects,
  currency,
  onChange,
  notify,
}: {
  items: StockItem[];
  projects: ProjectRow[];
  currency: string;
  onChange: (list: StockItem[]) => void;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const t = useT();
  const [kind, setKind] = useState<"all" | "slab" | "remnant">("all");
  const [status, setStatus] = useState<"available" | "all" | "reserved" | "used">("available");
  const [query, setQuery] = useState("");
  const [edit, setEdit] = useState<Draft | null>(null);
  const [busy, setBusy] = useState("");
  const file = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((s) => (kind === "all" || s.kind === kind) && (status === "all" || s.status === status))
      .filter((s) => !q || [s.material, s.finish, s.location, s.ref, s.notes].some((v) => v.toLowerCase().includes(q)));
  }, [items, kind, status, query]);
  const available = items.filter((s) => s.status === "available");
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? "";

  async function save() {
    if (!edit) return;
    setBusy("save");
    try {
      const s = await api<StockItem>("/api/stock", { json: edit });
      onChange([s, ...items.filter((x) => x.id !== s.id)]);
      setEdit(null);
      notify("success", s.kind === "slab" ? msg("Slab saved") : msg("Remnant saved"));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }
  async function remove(s: StockItem) {
    if (!confirm(t("Delete “{name}” {size} mm from stock?", { name: s.material, size: `${s.w} × ${s.h}` }))) return;
    try {
      await api("/api/stock?id=" + s.id, { method: "DELETE" });
      onChange(items.filter((x) => x.id !== s.id));
      if (edit?.id === s.id) setEdit(null);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : String(e));
    }
  }
  async function photo(f: File | undefined) {
    if (!f || !edit) return;
    setBusy("photo");
    try {
      const url = await uploadPhoto(f);
      setEdit((d) => (d ? { ...d, image: url } : d));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }
  const num = (k: "thickness" | "w" | "h" | "cost") => ({
    type: "number",
    min: 0,
    value: edit?.[k] ?? 0,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setEdit((d) => (d ? { ...d, [k]: Number(e.target.value) } : d)),
  });
  const text = (k: "material" | "finish" | "location" | "ref" | "notes") => ({
    value: edit?.[k] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEdit((d) => (d ? { ...d, [k]: e.target.value } : d)),
  });

  return (
    <div className="office-split">
      <div className="office-list">
        <div className="office-summary">
          <span>
            <small>{t("Slabs available")}</small>
            <b>{available.filter((s) => s.kind === "slab").length}</b>
          </span>
          <span>
            <small>{t("Remnants available")}</small>
            <b>{available.filter((s) => s.kind === "remnant").length}</b>
          </span>
          <span>
            <small>{t("Area available")}</small>
            <b>{available.reduce((a, s) => a + m2(s), 0).toFixed(1)} m²</b>
          </span>
        </div>
        <div className="office-tools">
          <input placeholder={t("Search material, place, number")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("Search stock")} />
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label={t("Kind")}>
            <option value="all">{t("Slabs and remnants")}</option>
            <option value="slab">{t("Slabs")}</option>
            <option value="remnant">{t("Remnants")}</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label={t("Status")}>
            <option value="available">{t("Available")}</option>
            <option value="reserved">{t("Reserved")}</option>
            <option value="used">{t("Used")}</option>
            <option value="all">{t("Any status")}</option>
          </select>
          <button className="primary" onClick={() => setEdit({ ...NEW_SLAB })}>
            <Plus /> {t("Add slab")}
          </button>
          <button onClick={() => setEdit({ ...NEW_SLAB, kind: "remnant", w: 800, h: 600 })}>
            <Plus /> {t("Add remnant")}
          </button>
        </div>
        {shown.length === 0 ? (
          <p className="hint">{items.length ? t("Nothing matches.") : t("No stock yet. Add the slabs in your yard, and the remnants worth keeping.")}</p>
        ) : (
          <ul className="stock-grid">
            {shown.map((s) => (
              <li key={s.id} className={edit?.id === s.id ? "on" : ""}>
                <button className="stock-card" onClick={() => setEdit({ ...s })}>
                  <span className="stock-photo">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {s.image ? <img src={s.image} alt="" loading="lazy" /> : <Camera />}
                    <em className={"stock-badge " + s.status}>{s.kind === "remnant" ? t("Remnant") + " · " : ""}{t(STATUS_LABEL[s.status])}</em>
                  </span>
                  <b>{s.material}</b>
                  <small>
                    {s.w} × {s.h} × {s.thickness} mm · {m2(s).toFixed(2)} m²
                  </small>
                  <small>{[s.finish, s.location && s.location, s.ref && `#${s.ref}`].filter(Boolean).join(" · ")}</small>
                  {s.projectId && <small className="office-jobs">{t("Project")}: {projectName(s.projectId) || t("(deleted project)")}</small>}
                </button>
              </li>
            ))}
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
          <h3>{edit.id ? (edit.kind === "remnant" ? t("Edit remnant") : t("Edit slab")) : edit.kind === "remnant" ? t("New remnant") : t("New slab")}</h3>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => photo(e.target.files?.[0])} />
          <button type="button" className="stock-photo big" onClick={() => file.current?.click()} disabled={busy === "photo"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {edit.image ? <img src={edit.image} alt={t("Slab photo")} /> : <span><Camera /> {busy === "photo" ? t("Uploading…") : t("Add a photo")}</span>}
          </button>
          <div className="twocol">
            <label className="field">
              <span>{t("Material")}</span>
              <input {...text("material")} maxLength={120} placeholder="Calacatta Oro" autoFocus={!edit.id} />
            </label>
            <label className="field">
              <span>{t("Finish")}</span>
              <input {...text("finish")} maxLength={60} />
            </label>
            <label className="field">
              <span>{t("Length (mm)")}</span>
              <input {...num("w")} />
            </label>
            <label className="field">
              <span>{t("Width (mm)")}</span>
              <input {...num("h")} />
            </label>
            <label className="field">
              <span>{t("Thickness (mm)")}</span>
              <input {...num("thickness")} />
            </label>
            <label className="field">
              <span>{t("Status")}</span>
              <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as StockItem["status"] })}>
                {STOCK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(STATUS_LABEL[s])}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("Place in the yard")}</span>
              <input {...text("location")} maxLength={80} placeholder={t("Rack B3")} />
            </label>
            <label className="field">
              <span>{t("Slab / block number")}</span>
              <input {...text("ref")} maxLength={80} />
            </label>
            {edit.kind === "slab" && (
              <label className="field">
                <span>{t("Purchase price")} ({currency})</span>
                <input {...num("cost")} />
              </label>
            )}
            <label className="field">
              <span>{t("Project")}</span>
              <select value={edit.projectId ?? ""} onChange={(e) => setEdit({ ...edit, projectId: e.target.value })}>
                <option value="">—</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>{t("Notes")}</span>
            <textarea {...text("notes")} maxLength={2000} rows={2} />
          </label>
          <div className="office-form-actions">
            {edit.id && (
              <button type="button" className="office-danger" onClick={() => remove(edit as StockItem)}>
                <Trash2 /> {t("Delete")}
              </button>
            )}
            {edit.id && edit.kind === "slab" && (
              <button
                type="button"
                title={t("Record a usable offcut of this slab")}
                onClick={() =>
                  setEdit({ ...NEW_SLAB, kind: "remnant", material: edit.material, finish: edit.finish, thickness: edit.thickness, location: edit.location, fromId: edit.id, w: 800, h: 600 })
                }
              >
                <Scissors /> {t("Add remnant from it")}
              </button>
            )}
            <span />
            <button type="button" onClick={() => setEdit(null)}>
              {t("Cancel")}
            </button>
            <button className="primary" disabled={!!busy}>
              {busy === "save" ? t("Saving…") : t("Save")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
