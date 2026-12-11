"use client";
/**
 * Openings of a piece (sinks, tap holes, hobs…): any number, each with its
 * size, shape and distances from the piece edges to the opening's edges.
 */
import { Plus, Trash2 } from "lucide-react";
import Num from "@/components/num-field";
import { openingBox, openingsOf, setOpenings, type Opening, type Piece } from "@/lib/model";
import type { HoleKind } from "@/lib/shapes";

import { msg, useT, type T } from "@/lib/i18n";
const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));

/** Common openings, positioned sensibly on the piece. */
function preset(p: Piece, kind: "sink" | "tap" | "hob" | "custom", t: (s: string) => string): Opening {
  const centreX = (w: number) => ({ edgeX: "left" as const, dx: Math.max(0, Math.round((p.w - w) / 2)) });
  switch (kind) {
    case "sink":
      return { id: uid(), label: t("Sink"), w: 500, h: 400, kind: "rounded", r: 10, ...centreX(500), edgeY: "front", dy: 100 };
    case "tap":
      return { id: uid(), label: t("Tap hole"), w: 35, h: 35, kind: "ellipse", ...centreX(35), edgeY: "back", dy: 50 };
    case "hob":
      return { id: uid(), label: t("Hob"), w: 560, h: 490, kind: "rect", ...centreX(560), edgeY: "front", dy: 60 };
    default:
      return { id: uid(), w: 300, h: 200, kind: "rect", ...centreX(300), edgeY: "front", dy: 100 };
  }
}

function Seg<T extends string>({ value, options, label, onChange }: { value: T; options: [T, string][]; label: string; onChange: (v: T) => void }) {
  return (
    <div className="hole-edge" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => value !== v && onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function openingSummary(p: Piece, t: T) {
  const list = openingsOf(p);
  if (!list.length) return t("None");
  return list
    .map((o, i) => `${o.label || t("Opening {n}", { n: i + 1 })} ${o.kind === "ellipse" && o.w === o.h ? `Ø${o.w}` : `${o.w}×${o.h}`}`)
    .join(", ");
}

export default function OpeningsEditor({ piece, onPatch }: { piece: Piece; onPatch: (values: Partial<Piece>) => void }) {
  const t = useT();
  const list = openingsOf(piece);
  const save = (next: Opening[]) => onPatch(setOpenings(next));
  const update = (i: number, values: Partial<Opening>) => save(list.map((o, k) => (k === i ? { ...o, ...values } : o)));

  /** Switch the reference edge without moving the opening. */
  const switchEdge = (i: number, axis: "x" | "y", edge: string) => {
    const o = list[i], box = openingBox(piece, o);
    if (axis === "x") update(i, { edgeX: edge as Opening["edgeX"], dx: edge === "right" ? piece.w - box.x - o.w : box.x });
    else update(i, { edgeY: edge as Opening["edgeY"], dy: edge === "back" ? box.y : piece.h - box.y - o.h });
  };
  /** Move in piece coordinates (+x right, +y towards the front). */
  const nudge = (i: number, dx: number, dy: number) => {
    const o = list[i];
    update(i, {
      dx: Math.max(0, o.dx + (o.edgeX === "right" ? -dx : dx)),
      dy: Math.max(0, o.dy + (o.edgeY === "back" ? dy : -dy)),
    });
  };

  return (
    <div className="openings">
      {list.map((o, i) => (
        <div key={o.id} className="opening-card">
          <div className="opening-head">
            <input
              aria-label={t("Opening {n} name", { n: i + 1 })}
              placeholder={t("Opening {n}", { n: i + 1 })}
              value={o.label ?? ""}
              maxLength={40}
              onChange={(e) => update(i, { label: e.target.value || undefined })}
            />
            <button type="button" className="danger" aria-label={t("Remove {name}", { name: o.label || t("Opening {n}", { n: i + 1 }) })} title={t("Remove opening")} onClick={() => save(list.filter((_, k) => k !== i))}>
              <Trash2 size={15} />
            </button>
          </div>
          <div className="twocol">
            <Num label={t("Width")} value={o.w} min={1} onChange={(w) => update(i, o.kind === "ellipse" && o.w === o.h ? { w, h: w } : { w })} />
            <Num label={t("Height")} value={o.h} min={1} onChange={(h) => update(i, { h })} />
          </div>
          <Seg<HoleKind>
            label={t("Opening shape")}
            value={o.kind ?? "rect"}
            options={[["rect", "Square"], ["rounded", "Rounded"], ["ellipse", "Round"]]}
            onChange={(kind) => update(i, { kind, ...(kind === "rounded" && !o.r ? { r: 20 } : {}) })}
          />
          {o.kind === "rounded" && <Num label={t("Corner radius")} value={o.r ?? 0} max={5000} onChange={(r) => update(i, { r })} />}
          <div className="opening-dist">
            <span>{t("Distance from")}</span>
            <Seg value={o.edgeX} label={t("Horizontal reference edge")} options={[["left", t("Left")], ["right", t("Right")]]} onChange={(e) => switchEdge(i, "x", e)} />
            <Num compact label={t("Distance from the {edge} edge", { edge: t(o.edgeX === "left" ? "Left" : "Right").toLowerCase() })} value={o.dx} onChange={(dx) => update(i, { dx })} />
            <span>{t("Distance from")}</span>
            <Seg value={o.edgeY} label={t("Depth reference edge")} options={[["front", t("Front")], ["back", t("Back")]]} onChange={(e) => switchEdge(i, "y", e)} />
            <Num compact label={t("Distance from the {edge} edge", { edge: t(o.edgeY === "front" ? "Front" : "Back").toLowerCase() })} value={o.dy} onChange={(dy) => update(i, { dy })} />
          </div>
          <div className="opening-actions" role="group" aria-label={t("Nudge opening")}>
            {(
              [
                ["Left", -1, 0, "←"],
                ["Right", 1, 0, "→"],
                ["Back", 0, -1, "↑"],
                ["Front", 0, 1, "↓"],
              ] as const
            ).map(([name, dx, dy, arrow]) => (
              <button
                key={name}
                type="button"
                title={t("Move 5 mm towards the {side} (Shift: 50 mm)", { side: t(name).toLowerCase() })}
                onClick={(e) => nudge(i, dx * (e.shiftKey ? 50 : 5), dy * (e.shiftKey ? 50 : 5))}
              >
                {arrow} {t(name)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="opening-add">
        {(
          [
            ["sink", msg("Sink")],
            ["tap", msg("Tap hole")],
            ["hob", msg("Hob")],
            ["custom", msg("Other")],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" onClick={() => save([...list, preset(piece, k, t)])}>
            <Plus size={14} /> {t(label)}
          </button>
        ))}
      </div>
      <p className="hint">
        {t("Distances run from the chosen piece edge to the edge of the opening. Back is the wall side, front the bottom edge in the drawings.")}
      </p>
    </div>
  );
}
