"use client";
/**
 * Import pieces from a DXF drawing (architect's plan, digital template, or a
 * DXF exported from this studio). Choose units and layers, check the pieces
 * found, then add them to the project.
 */
import { useMemo, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import ShapeThumb from "@/components/shape-thumb";
import { importDxf, readDxf, SKIP_LAYERS, type DxfUnits, type ImportedPiece } from "@/lib/dxf-import";
import type { Piece } from "@/lib/model";

import { msg, useT } from "@/lib/i18n";
const MAX_BYTES = 20_000_000;
const UNITS: { id: DxfUnits; label: string }[] = [
  { id: "mm", label: msg("Millimetres") },
  { id: "cm", label: msg("Centimetres") },
  { id: "m", label: msg("Metres") },
  { id: "in", label: msg("Inches") },
];

export default function DxfImporter({ onUse, onCancel }: { onUse: (pieces: ImportedPiece[]) => void; onCancel: () => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const [units, setUnits] = useState<DxfUnits>("mm");
  const [layers, setLayers] = useState<string[]>([]);
  const [allLayers, setAllLayers] = useState<string[]>([]);
  const [fileUnits, setFileUnits] = useState<DxfUnits | null>(null);
  const [skip, setSkip] = useState<number[]>([]);

  async function open(f: File | undefined) {
    if (!f) return;
    setError("");
    if (f.size > MAX_BYTES) return setError(msg("This file is larger than 20 MB."));
    const text = await f.text();
    if (!/\bSECTION\b/.test(text) || !/\bENTITIES\b/.test(text)) {
      return setError(/^AC10/.test(text) ? msg("This is a DWG file. Save it as DXF in your CAD program first.") : msg("This is not a text DXF file. Save it as DXF (ASCII) in your CAD program."));
    }
    const r = readDxf(text);
    setFile({ name: f.name, text });
    setFileUnits(r.units);
    setUnits(r.units ?? "mm");
    setAllLayers(r.layers);
    setLayers(r.layers.filter((l) => !SKIP_LAYERS.includes(l.toUpperCase())));
    setSkip([]);
  }

  const result = useMemo(() => (file ? importDxf(file.text, { units, layers }) : null), [file, units, layers]);
  const chosen = result ? result.pieces.filter((_, i) => !skip.includes(i)) : [];
  const tooBig = result?.pieces.some((p) => p.w > 20000 || p.h > 20000);

  return (
    <div className="dxf-import">
      <input ref={input} type="file" accept=".dxf,application/dxf,image/vnd.dxf" hidden onChange={(e) => open(e.target.files?.[0])} />
      <button onClick={() => input.current?.click()}>
        <FileUp /> {file ? t("Choose another file ({name})", { name: file.name }) : t("Choose a DXF file")}
      </button>
      {error && <p className="error">{t(error)}</p>}
      {!file && (
        <p className="hint">
          {t("Each closed outline becomes a piece; outlines inside a piece become its openings (sink, hob, tap holes). Lines, arcs, polylines, circles and ellipses are read. Explode blocks and splines in your CAD program first. DWG files must be saved as DXF.")}
        </p>
      )}
      {result && (
        <>
          <div className="twocol">
            <label className="field">
              <span>{fileUnits ? t("Drawing units (from the file)") : t("Drawing units (not set in the file)")}</span>
              <select value={units} onChange={(e) => setUnits(e.target.value as DxfUnits)}>
                {UNITS.map((u) => (
                  <option key={u.id} value={u.id}>
                    {t(u.label)}
                  </option>
                ))}
              </select>
            </label>
            {allLayers.length > 1 && (
              <fieldset className="field dxf-layers">
                <span>{t("Layers to read")}</span>
                <div>
                  {allLayers.map((l) => (
                    <label key={l}>
                      <input
                        type="checkbox"
                        checked={layers.includes(l)}
                        onChange={(e) => {
                          setSkip([]);
                          setLayers((ls) => (e.target.checked ? [...ls, l] : ls.filter((x) => x !== l)));
                        }}
                      />
                      {l}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          {result.pieces.length === 0 ? (
            <p className="error">
              {t("No closed outlines found.")} {result.open ? t("Open lines that did not close: {n}.", { n: result.open }) + " " : ""}
              {t("Check the layers, or close the outlines in your CAD program.")}
            </p>
          ) : (
            <>
              {tooBig && <p className="error">{t("Some pieces are larger than 20 m: check the drawing units.")}</p>}
              <ul className="dxf-pieces">
                {result.pieces.map((p, i) => (
                  <li key={i}>
                    <label>
                      <input type="checkbox" checked={!skip.includes(i)} onChange={(e) => setSkip((s) => (e.target.checked ? s.filter((k) => k !== i) : [...s, i]))} />
                      <ShapeThumb piece={{ ...p, openings: p.openings } as unknown as Piece} size={44} color="#bde96e" />
                      <span>
                        <b>{p.name}</b>
                        <small>
                          {p.w} × {p.h} mm{p.openings.length ? " · " + t("Openings: {n}", { n: p.openings.length }) : ""} · {t("layer {layer}", { layer: p.layer })}
                        </small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {result.open > 0 && <p className="hint">{t("Open lines left out (not part of a closed outline): {n}.", { n: result.open })}</p>}
            </>
          )}
        </>
      )}
      <div className="dxf-actions">
        <button onClick={onCancel}>{t("Cancel")}</button>
        <button className="primary" disabled={!chosen.length || tooBig} onClick={() => onUse(chosen)}>
          {t("Add pieces: {n}", { n: chosen.length })}
        </button>
      </div>
    </div>
  );
}
