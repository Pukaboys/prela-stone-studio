"use client";
/** Studio: take a slab or remnant from the stock (Office → Stock) into the project. */
import { useEffect, useState } from "react";
import { Camera } from "lucide-react";
import type { StockItem } from "@/lib/office";
import { useT } from "@/lib/i18n";

export default function StockPicker({ usedIds, onPick, onCancel }: { usedIds: string[]; onPick: (item: StockItem) => void; onCancel: () => void }) {
  const t = useT();
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetch("/api/stock", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error(await r.text());
        return (await r.json()) as StockItem[];
      })
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const q = query.trim().toLowerCase();
  const shown = (items ?? []).filter((s) => s.status !== "used" && (!q || [s.material, s.finish, s.location, s.ref].some((v) => v.toLowerCase().includes(q))));

  return (
    <div className="stock-picker">
      <input placeholder={t("Search material, place, number")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("Search stock")} />
      {error && <p className="error">{t(error)}</p>}
      {!items && !error && <p className="hint">{t("Loading…")}</p>}
      {items && shown.length === 0 && (
        <p className="hint">
          {items.length ? t("Nothing matches.") : t("No stock yet.")} {t("Add slabs and remnants under")} <a href="/office?tab=stock">{t("Office → Stock")}</a>.
        </p>
      )}
      <ul className="stock-picker-list">
        {shown.map((s) => {
          const inProject = usedIds.includes(s.id);
          return (
            <li key={s.id}>
              <button disabled={!s.image || inProject} onClick={() => onPick(s)} title={!s.image ? t("Add a photo in Office → Stock first") : inProject ? t("Already in this project") : undefined}>
                <span className="stock-picker-photo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.image ? <img src={s.image} alt="" loading="lazy" /> : <Camera />}
                </span>
                <span>
                  <b>
                    {s.kind === "remnant" ? t("Remnant") + " · " : ""}
                    {s.material}
                  </b>
                  <small>
                    {s.w} × {s.h} × {s.thickness} mm{s.location ? ` · ${s.location}` : ""}
                    {s.status === "reserved" ? " · " + t("reserved") : ""}
                    {inProject ? " · " + t("in this project") : !s.image ? " · " + t("no photo") : ""}
                  </small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="dxf-actions">
        <button onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </div>
  );
}
