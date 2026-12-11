"use client";
/**
 * Pieces page: define every piece of the job (size, slab, orientation, edge
 * cut and opening) as one card each before planning cuts on the slab layout.
 */
import {
  ArrowRight,
  Check,
  Copy,
  Crosshair,
  Plus,
  ScanLine,
  Trash2,
  TriangleAlert, FileUp } from "lucide-react";
import Num from "@/components/num-field";
import { hasIssue, openingsOf, pieceArea, pieceGap, rotateOnSlab, slabAngleOf, type Issue, type Piece, type Project } from "@/lib/model";
import { SHAPE_LABEL } from "@/lib/shapes";
import ShapeThumb from "@/components/shape-thumb";
import { EdgeCutsBadge } from "@/components/edge-cuts";
import { edgeSummary } from "@/lib/edges";
import { openingSummary } from "@/components/openings-editor";

import { useT } from "@/lib/i18n";
type Props = {
  project: Project;
  selected: string;
  warnings: Issue[];
  onSelect: (piece: Piece) => void;
  onPatch: (piece: Piece, values: Partial<Piece>) => void;
  onMoveToSlab: (piece: Piece, slabId: string) => void;
  onAdd: () => void;
  onDuplicate: (piece: Piece) => void;
  onDelete: (piece: Piece) => void;
  onPlace: (piece: Piece) => void;
  onEditShape: (piece: Piece) => void;
  onScan: () => void;
  onImportDxf: () => void;
  onEditEdges: (piece: Piece) => void;
  onEditOpenings: (piece: Piece) => void;
  onContinue: () => void;
};

const m2 = (mm2: number) => (mm2 / 1e6).toFixed(2);

export default function PiecesPage({
  project,
  selected,
  warnings,
  onSelect,
  onPatch,
  onMoveToSlab,
  onAdd,
  onDuplicate,
  onDelete,
  onPlace,
  onEditShape,
  onScan,
  onImportDxf,
  onEditEdges,
  onEditOpenings,
  onContinue,
}: Props) {
  const t = useT();
  const pieces = project.pieces;
  const area = pieces.reduce((a, p) => a + pieceArea(p), 0);
  const flagged = pieces.filter((p) => hasIssue(warnings, p.id)).length;

  return (
    <section className="pieces-page" aria-labelledby="pieces-title">
      <header className="pieces-head">
        <div>
          <h2 id="pieces-title">
            <span className="sectionno">01</span> {t("Pieces")}
          </h2>
          <p>
            {t("Enter every piece of the job, then plan the cuts on the slab layout. Sizes are the finished dimensions in millimetres.")}
          </p>
        </div>
        <div className="pieces-head-actions">
          <button onClick={onAdd}>
            <Plus /> {t("Add piece")}
          </button>
          <button onClick={onScan}>
            <ScanLine /> {t("Scan shapes")}
          </button>
          <button onClick={onImportDxf}>
            <FileUp /> {t("Import DXF")}
          </button>
          <button className="primary" onClick={onContinue} disabled={!pieces.length}>
            {t("Plan cuts on slab")} <ArrowRight />
          </button>
        </div>
      </header>

      <div className="pieces-summary" role="list">
        <div role="listitem">
          <small>{t("Pieces")}</small>
          <b>{pieces.length}</b>
        </div>
        <div role="listitem">
          <small>{t("Finished area")}</small>
          <b>
            {m2(area)} <em>m²</em>
          </b>
        </div>
        <div role="listitem">
          <small>{t("Slabs used")}</small>
          <b>{new Set(pieces.map((p) => p.slab).filter(Boolean)).size}</b>
        </div>
        <div role="listitem" className={flagged ? "warn" : "ok"}>
          <small>{t("Placement")}</small>
          <b>
            {flagged ? <TriangleAlert size={16} /> : <Check size={16} />}{" "}
            {flagged ? t("Need attention: {n}", { n: flagged }) : t("All clear")}
          </b>
        </div>
      </div>

      {pieces.length === 0 ? (
        <div className="pieces-empty">
          <p>{t("No pieces yet. Add the countertops, backsplashes and panels for this job.")}</p>
          <button className="primary" onClick={onAdd}>
            <Plus /> {t("Add first piece")}
          </button>
        </div>
      ) : (
        <ul className="piece-cards" aria-label={t("Pieces")}>
          {pieces.map((p, i) => {
            const warn = warnings.filter((w) => w.id === p.id || w.related === p.id);
            const shape = t(SHAPE_LABEL[p.shape?.kind ?? "rect"]);
            const openings = openingsOf(p).length ? openingSummary(p, t) : t("None");
            return (
              <li
                key={p.id}
                className={"piece-card" + (selected === p.id ? " selected" : "") + (warn.length ? " flagged" : "")}
                onFocusCapture={() => selected !== p.id && onSelect(p)}
                onClick={() => selected !== p.id && onSelect(p)}
              >
                <div className="pc-top">
                  <span className="pc-index">
                    <i style={{ background: p.color }} />
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <input
                    className="pc-name"
                    aria-label={t("Piece {n}: name", { n: i + 1 })}
                    value={p.name}
                    maxLength={60}
                    onChange={(e) => onPatch(p, { name: e.target.value.slice(0, 60) })}
                  />
                  {warn.length > 0 && (
                    <span className="pc-warn" title={warn.map((w) => w.text).join("\n")}>
                      <TriangleAlert className="warningicon" size={16} aria-label={warn.map((w) => w.text).join("; ")} />
                    </span>
                  )}
                </div>
                <button
                  className="pc-shape"
                  title={t("Edit shape")}
                  aria-label={t("Shape of {name}: {shape}. Edit shape", { name: p.name, shape })}
                  onClick={() => onEditShape(p)}
                >
                  <ShapeThumb piece={p} />
                  <span>
                    <b>{shape}</b>
                    <small>{m2(pieceArea(p))} m²</small>
                  </span>
                </button>
                <div className="pc-fields">
                  {p.shape?.kind === "bend" ? (
                    <div className="pc-wide">
                      <small>{t("Width × height")}</small>
                      <span className="pc-fixed" title={t("Set by the curved band in the shape editor")}>
                        {p.w} × {p.h} mm
                      </span>
                    </div>
                  ) : (
                    <>
                      <Num label={t("Width")} value={p.w} min={10} onChange={(w) => onPatch(p, { w })} />
                      <Num label={t("Height")} value={p.h} min={10} onChange={(h) => onPatch(p, { h })} />
                    </>
                  )}
                  <div>
                    <small>{t("Slab")}</small>
                    <select
                      aria-label={t("Slab for {name}", { name: p.name })}
                      value={p.slab}
                      onChange={(e) => onMoveToSlab(p, e.target.value)}
                    >
                      {!p.slab && <option value="">{t("No slab yet")}</option>}
                      {project.slabs.map((s, n) => (
                        <option key={s.id} value={s.id}>
                          {String(n + 1).padStart(2, "0")} · {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Num
                    label={t("Angle on slab")}
                    unit="°"
                    min={-180}
                    max={180}
                    value={slabAngleOf(p)}
                    onChange={(angle) => onPatch(p, rotateOnSlab(p, angle))}
                  />
                  <div>
                    <small>{t("Edge cuts")}</small>
                    <button
                      className="pc-edges"
                      title={edgeSummary(p, t)}
                      aria-label={t("Edge cuts of {name}: {summary}. Edit edge cuts", { name: p.name, summary: edgeSummary(p, t) })}
                      onClick={() => onEditEdges(p)}
                    >
                      <EdgeCutsBadge piece={p} />
                    </button>
                  </div>
                  <div>
                    <small>{t("Openings")}</small>
                    <button
                      className="pc-openings"
                      title={openings}
                      aria-label={t("Openings of {name}: {summary}. Edit openings", { name: p.name, summary: openings })}
                      onClick={() => onEditOpenings(p)}
                    >
                      <span>{openings}</span>
                    </button>
                  </div>
                </div>
                <div className="pc-actions">
                  <button className="pc-place" aria-label={t("Show {name} on slab layout", { name: p.name })} onClick={() => onPlace(p)}>
                    <Crosshair size={15} /> <span>{t("Show on slab layout")}</span>
                  </button>
                  <button title={t("Duplicate")} aria-label={t("Duplicate {name}", { name: p.name })} onClick={() => onDuplicate(p)}>
                    <Copy size={15} />
                  </button>
                  <button
                    className="danger"
                    title={t("Delete")}
                    aria-label={t("Delete {name}", { name: p.name })}
                    onClick={() => onDelete(p)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </li>
            );
          })}
          <li className="piece-card-add">
            <button onClick={onAdd}>
              <Plus size={22} /> {t("Add another piece")}
            </button>
          </li>
        </ul>
      )}
      {pieces.length > 0 && (
        <p className="pieces-foot">
          {t("New pieces are placed in the first free spot on their slab, {gap} mm apart.", { gap: pieceGap(project) })}
        </p>
      )}
    </section>
  );
}
