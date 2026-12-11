"use client";
/** Catalog: materials with their price per m², and the labour prices new quotes start with. */
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Catalog, Material } from "@/lib/office";
import { FINISHES, FINISH_LABEL } from "@/lib/edges";
import { api } from "@/components/office/api";
import { msg, useT } from "@/lib/i18n";

export default function CatalogEditor({ catalog, onChange, notify }: { catalog: Catalog; onChange: (c: Catalog) => void; notify: (kind: "success" | "error", text: string) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<Catalog>(catalog);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(catalog);
  const setMat = (i: number, v: Partial<Material>) => setDraft((d) => ({ ...d, materials: d.materials.map((m, k) => (k === i ? { ...m, ...v } : m)) }));
  const setLab = (v: Partial<Catalog["labour"]>) => setDraft((d) => ({ ...d, labour: { ...d.labour, ...v } }));
  const n = (v: string) => Math.max(0, Number(v) || 0);

  async function save() {
    setBusy(true);
    try {
      const c = await api<Catalog>("/api/catalog", { json: draft });
      setDraft(c);
      onChange(c);
      notify("success", msg("Catalog saved"));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="office-catalog">
      <section>
        <div className="office-tools">
          <h3>{t("Materials")}</h3>
          <label className="inline">
            {t("Currency")} <input value={draft.currency} maxLength={8} onChange={(e) => setDraft({ ...draft, currency: e.target.value, labour: { ...draft.labour, currency: e.target.value } })} />
          </label>
          <button onClick={() => setDraft({ ...draft, materials: [...draft.materials, { id: crypto.randomUUID(), name: "", thickness: 20, pricePerM2: 0, supplier: "" }] })}>
            <Plus /> {t("Add material")}
          </button>
        </div>
        {draft.materials.length === 0 ? (
          <p className="hint">{t("Add the stones you sell with their price per m². In the quote, choosing a material fills in its price.")}</p>
        ) : (
          <table className="office-table">
            <thead>
              <tr>
                <th>{t("Material")}</th>
                <th>{t("Thickness (mm)")}</th>
                <th>{t("Price per m²")} ({draft.currency})</th>
                <th>{t("Supplier")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {draft.materials.map((m, i) => (
                <tr key={m.id}>
                  <td>
                    <input value={m.name} maxLength={120} placeholder="Calacatta Oro" onChange={(e) => setMat(i, { name: e.target.value })} aria-label={t("Material")} />
                  </td>
                  <td>
                    <input type="number" min={1} value={m.thickness} onChange={(e) => setMat(i, { thickness: n(e.target.value) })} aria-label={t("Thickness")} />
                  </td>
                  <td>
                    <input type="number" min={0} step="0.01" value={m.pricePerM2} onChange={(e) => setMat(i, { pricePerM2: n(e.target.value) })} aria-label={t("Price per m²")} />
                  </td>
                  <td>
                    <input value={m.supplier} maxLength={80} onChange={(e) => setMat(i, { supplier: e.target.value })} aria-label={t("Supplier")} />
                  </td>
                  <td>
                    <button className="office-icon" title={t("Remove")} onClick={() => setDraft({ ...draft, materials: draft.materials.filter((_, k) => k !== i) })}>
                      <Trash2 />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h3>{t("Labour prices for new quotes")} ({draft.currency})</h3>
        <div className="office-labour">
          <label className="field">
            <span>{t("Sawing per m")}</span>
            <input type="number" min={0} step="0.01" value={draft.labour.cutPerM} onChange={(e) => setLab({ cutPerM: n(e.target.value) })} />
          </label>
          <label className="field">
            <span>{t("45° mitre per m")}</span>
            <input type="number" min={0} step="0.01" value={draft.labour.mitrePerM} onChange={(e) => setLab({ mitrePerM: n(e.target.value) })} />
          </label>
          {FINISHES.filter((f) => f !== "raw").map((f) => (
            <label className="field" key={f}>
              <span>{t("{finish} per m", { finish: t(FINISH_LABEL[f]) })}</span>
              <input type="number" min={0} step="0.01" value={draft.labour.finishPerM[f] ?? 0} onChange={(e) => setLab({ finishPerM: { ...draft.labour.finishPerM, [f]: n(e.target.value) } })} />
            </label>
          ))}
          <label className="field">
            <span>{t("Cut-out (sink, hob), each")}</span>
            <input type="number" min={0} step="0.01" value={draft.labour.openingRect} onChange={(e) => setLab({ openingRect: n(e.target.value) })} />
          </label>
          <label className="field">
            <span>{t("Round hole, each")}</span>
            <input type="number" min={0} step="0.01" value={draft.labour.openingRound} onChange={(e) => setLab({ openingRound: n(e.target.value) })} />
          </label>
          <label className="field">
            <span>{t("Offcut allowance (%)")}</span>
            <input type="number" min={0} max={200} value={draft.labour.waste} onChange={(e) => setLab({ waste: Math.min(200, n(e.target.value)) })} />
          </label>
          <label className="field">
            <span>{t("VAT (%)")}</span>
            <input type="number" min={0} max={100} value={draft.labour.vat} onChange={(e) => setLab({ vat: Math.min(100, n(e.target.value)) })} />
          </label>
        </div>
      </section>
      <div className="office-form-actions">
        <span />
        <button disabled={!dirty || busy} onClick={() => setDraft(catalog)}>
          {t("Discard changes")}
        </button>
        <button className="primary" disabled={!dirty || busy} onClick={save}>
          {busy ? t("Saving…") : t("Save catalog")}
        </button>
      </div>
    </div>
  );
}
