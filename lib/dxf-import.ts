/**
 * DXF import: turns the closed outlines of a drawing (architect's plan,
 * digital template, or a DXF this studio exported) into pieces and openings.
 *
 * - Read from the ENTITIES section: LWPOLYLINE, POLYLINE/VERTEX (with arc
 *   bulges), LINE and ARC (chained end to end), CIRCLE and ELLIPSE.
 *   Blocks (INSERT) and splines are not read; explode them in CAD first.
 * - Units from $INSUNITS (inches, cm, m → mm), or chosen by the user.
 * - A closed outline not inside another one is a piece; an outline inside a
 *   piece is an opening of that piece (sink, hob, tap hole).
 * - DXF's Y axis points up; in the studio the top of a piece (back, wall
 *   side) is y = 0, so drawings are flipped.
 */
import { msg } from "@/lib/msg";
import type { Opening, Piece } from "@/lib/model";
import type { PieceShape } from "@/lib/shapes";

type Pt = { x: number; y: number };
export type DxfUnits = "mm" | "cm" | "m" | "in";
export const UNIT_MM: Record<DxfUnits, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };

/** One closed outline, in drawing units. */
type Loop = { pts: Pt[]; layer: string; round?: { cx: number; cy: number; rx: number; ry: number }; arcR?: number };

export type DxfImport = {
  units: DxfUnits | null;
  layers: string[];
  pieces: ImportedPiece[];
  /** Outlines that could not be closed (open lines), for a hint. */
  open: number;
};
export type ImportedPiece = Pick<Piece, "name" | "w" | "h"> & { shape?: PieceShape; openings: Opening[]; layer: string };

/** Layers that are not pieces in a DXF this studio exported (see projectDxf). */
export const SKIP_LAYERS = ["SLAB", "MARGIN", "TEXT", "MITRE_BELOW", "MITRE_ABOVE"];
const MAX_POINTS = 1500;
const ARC_STEP = Math.PI / 36;

// ------------------------------------------------------------------ reading
type Pair = [number, string];
function pairs(text: string): Pair[] {
  const lines = text.split(/\r?\n/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) {
      i--; // stray line: resynchronise
      continue;
    }
    out.push([code, lines[i + 1].replace(/\s+$/, "")]);
  }
  return out;
}

type Entity = { type: string; data: Pair[] };
function sections(p: Pair[]) {
  let units: number | null = null;
  const entities: Entity[] = [];
  let section = "";
  for (let i = 0; i < p.length; i++) {
    const [c, v] = p[i];
    if (c === 0 && v === "SECTION" && p[i + 1]?.[0] === 2) {
      section = p[i + 1][1].trim();
      i++;
      continue;
    }
    if (c === 0 && v === "ENDSEC") {
      section = "";
      continue;
    }
    if (section === "HEADER" && c === 9 && v.trim() === "$INSUNITS" && p[i + 1]?.[0] === 70) units = parseInt(p[i + 1][1], 10);
    if (section === "ENTITIES" && c === 0) {
      const e: Entity = { type: v.trim(), data: [] };
      for (let j = i + 1; j < p.length && p[j][0] !== 0; j++) e.data.push(p[j]);
      entities.push(e);
    }
  }
  return { units, entities };
}

const num = (e: Entity, code: number, d = 0) => {
  const f = e.data.find((x) => x[0] === code);
  const n = f ? parseFloat(f[1]) : d;
  return Number.isFinite(n) ? n : d;
};
const str = (e: Entity, code: number) => e.data.find((x) => x[0] === code)?.[1].trim() ?? "0";

/** Points along an arc from a to b with DXF bulge (tan of a quarter of the included angle). */
function bulgePoints(a: Pt, b: Pt, bulge: number): Pt[] {
  if (Math.abs(bulge) < 1e-9) return [];
  const theta = 4 * Math.atan(bulge);
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (chord < 1e-9) return [];
  const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const d = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
  const ux = (b.x - a.x) / chord, uy = (b.y - a.y) / chord;
  // Centre lies left of a→b for a positive (counter-clockwise) bulge with |θ| < π.
  const side = (bulge > 0 ? 1 : -1) * (Math.abs(theta) > Math.PI ? -1 : 1);
  const cx = mx - uy * d * side, cy = my + ux * d * side;
  const a0 = Math.atan2(a.y - cy, a.x - cx);
  const steps = Math.max(2, Math.ceil(Math.abs(theta) / ARC_STEP));
  const out: Pt[] = [];
  for (let k = 1; k < steps; k++) {
    const t = a0 + (theta * k) / steps;
    out.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
  }
  return out;
}
const bulgeRadius = (a: Pt, b: Pt, bulge: number) => {
  const theta = 4 * Math.atan(bulge);
  return Math.hypot(b.x - a.x, b.y - a.y) / (2 * Math.sin(Math.abs(theta) / 2));
};

/** Vertices with bulges → polyline points (arcs expanded). */
function expand(v: { p: Pt; bulge: number }[], closed: boolean): { pts: Pt[]; arcR?: number } {
  const pts: Pt[] = [];
  let arcR: number | undefined;
  const n = v.length;
  for (let i = 0; i < n; i++) {
    pts.push(v[i].p);
    const next = i + 1 < n ? v[i + 1] : closed ? v[0] : null;
    if (next && v[i].bulge) {
      pts.push(...bulgePoints(v[i].p, next.p, v[i].bulge));
      const r = bulgeRadius(v[i].p, next.p, v[i].bulge);
      arcR = arcR === undefined ? r : Math.min(arcR, r);
    }
  }
  return { pts, arcR };
}

function arcPts(cx: number, cy: number, r: number, a0: number, a1: number): Pt[] {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += Math.PI * 2;
  const steps = Math.max(2, Math.ceil(sweep / ARC_STEP));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const t = a0 + (sweep * k) / steps;
    return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
  });
}

/** Closed outlines and open strokes (to be chained) of the drawing. */
function shapesOf(entities: Entity[]) {
  const loops: Loop[] = [];
  const strokes: { pts: Pt[]; layer: string; arcR?: number }[] = [];
  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    const layer = str(e, 8);
    if (e.type === "LWPOLYLINE") {
      const v: { p: Pt; bulge: number }[] = [];
      for (const [c, val] of e.data) {
        if (c === 10) v.push({ p: { x: parseFloat(val), y: 0 }, bulge: 0 });
        else if (c === 20 && v.length) v[v.length - 1].p.y = parseFloat(val);
        else if (c === 42 && v.length) v[v.length - 1].bulge = parseFloat(val) || 0;
      }
      const closed = (num(e, 70) & 1) === 1;
      const { pts, arcR } = expand(v, closed);
      (closed ? loops : strokes).push({ pts, layer, arcR });
    } else if (e.type === "POLYLINE") {
      const closed = (num(e, 70) & 1) === 1;
      const v: { p: Pt; bulge: number }[] = [];
      let j = i + 1;
      for (; j < entities.length && entities[j].type === "VERTEX"; j++)
        v.push({ p: { x: num(entities[j], 10), y: num(entities[j], 20) }, bulge: num(entities[j], 42) });
      i = j; // SEQEND
      const { pts, arcR } = expand(v, closed);
      (closed ? loops : strokes).push({ pts, layer, arcR });
    } else if (e.type === "LINE") {
      strokes.push({ pts: [{ x: num(e, 10), y: num(e, 20) }, { x: num(e, 11), y: num(e, 21) }], layer });
    } else if (e.type === "ARC") {
      const r = num(e, 40);
      strokes.push({ pts: arcPts(num(e, 10), num(e, 20), r, (num(e, 50) * Math.PI) / 180, (num(e, 51) * Math.PI) / 180), layer, arcR: r });
    } else if (e.type === "CIRCLE") {
      const cx = num(e, 10), cy = num(e, 20), r = num(e, 40);
      if (r > 0) loops.push({ pts: arcPts(cx, cy, r, 0, Math.PI * 2).slice(0, -1), layer, round: { cx, cy, rx: r, ry: r } });
    } else if (e.type === "ELLIPSE") {
      const cx = num(e, 10), cy = num(e, 20), mx = num(e, 11), my = num(e, 21), ratio = num(e, 40, 1);
      const s = num(e, 41, 0), t = num(e, 42, Math.PI * 2);
      const major = Math.hypot(mx, my), rot = Math.atan2(my, mx);
      const full = Math.abs(t - s - Math.PI * 2) < 1e-6 || Math.abs(t - s) < 1e-9;
      const pts: Pt[] = [];
      const sweep = full ? Math.PI * 2 : (t - s + Math.PI * 2) % (Math.PI * 2);
      const steps = Math.max(8, Math.ceil(sweep / ARC_STEP));
      for (let k = 0; k <= steps; k++) {
        const a = s + (sweep * k) / steps;
        const x = major * Math.cos(a), y = major * ratio * Math.sin(a);
        pts.push({ x: cx + x * Math.cos(rot) - y * Math.sin(rot), y: cy + x * Math.sin(rot) + y * Math.cos(rot) });
      }
      if (full) {
        const axisAligned = Math.abs(Math.sin(rot * 2)) < 1e-6;
        loops.push({
          pts: pts.slice(0, -1),
          layer,
          round: axisAligned
            ? { cx, cy, rx: Math.abs(Math.cos(rot)) > 0.5 ? major : major * ratio, ry: Math.abs(Math.cos(rot)) > 0.5 ? major * ratio : major }
            : undefined,
        });
      } else strokes.push({ pts, layer });
    }
  }
  return { loops, strokes };
}

/** Join open strokes whose ends meet into closed outlines. */
function chain(strokes: { pts: Pt[]; layer: string; arcR?: number }[], tol: number) {
  const loops: Loop[] = [];
  const left = strokes.filter((s) => s.pts.length >= 2).map((s) => ({ ...s, pts: [...s.pts] }));
  let open = 0;
  const near = (a: Pt, b: Pt) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
  while (left.length) {
    const cur = left.shift()!;
    let grew = true;
    while (grew && !near(cur.pts[0], cur.pts[cur.pts.length - 1])) {
      grew = false;
      const end = cur.pts[cur.pts.length - 1];
      for (let k = 0; k < left.length; k++) {
        const s = left[k];
        if (s.layer !== cur.layer) continue;
        let add: Pt[] | null = null;
        if (near(s.pts[0], end)) add = s.pts.slice(1);
        else if (near(s.pts[s.pts.length - 1], end)) add = s.pts.slice(0, -1).reverse();
        if (!add) continue;
        cur.pts.push(...add);
        if (s.arcR !== undefined) cur.arcR = cur.arcR === undefined ? s.arcR : Math.min(cur.arcR, s.arcR);
        left.splice(k, 1);
        grew = true;
        break;
      }
    }
    if (cur.pts.length > 3 && near(cur.pts[0], cur.pts[cur.pts.length - 1])) loops.push({ pts: cur.pts.slice(0, -1), layer: cur.layer, arcR: cur.arcR });
    else open++;
  }
  return { loops, open };
}

// ------------------------------------------------------------------ geometry
const area = (pts: Pt[]) => {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  return Math.abs(a / 2);
};
const box = (pts: Pt[]) => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
};
function inside(p: Pt, poly: Pt[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if (poly[i].y > p.y !== poly[j].y > p.y && p.x < ((poly[j].x - poly[i].x) * (p.y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) c = !c;
  return c;
}
const contains = (outer: Loop, inner: Loop) => {
  const b = box(inner.pts);
  return inside({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, outer.pts) && inner.pts.every((p, i) => i % 7 || inside(p, outer.pts));
};

/** Remove repeated and straight-through points. */
function clean(pts: Pt[], tol: number): Pt[] {
  let out = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length];
    return Math.hypot(p.x - q.x, p.y - q.y) > tol;
  });
  out = out.filter((p, i) => {
    const a = out[(i + out.length - 1) % out.length], b = out[(i + 1) % out.length];
    const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x);
    return Math.abs(cross) / Math.max(1e-9, Math.hypot(b.x - a.x, b.y - a.y)) > tol / 4;
  });
  // Too many points: keep every n-th.
  if (out.length > MAX_POINTS) {
    const n = Math.ceil(out.length / MAX_POINTS);
    out = out.filter((_, i) => i % n === 0);
  }
  return out;
}
const isAxisRect = (pts: Pt[], tol: number) => {
  if (pts.length !== 4) return false;
  const b = box(pts);
  return pts.every((p) => (Math.abs(p.x - b.minX) <= tol || Math.abs(p.x - b.maxX) <= tol) && (Math.abs(p.y - b.minY) <= tol || Math.abs(p.y - b.maxY) <= tol));
};

const r1 = (n: number) => Math.round(n * 10) / 10;

// ------------------------------------------------------------------ main
export function readDxf(text: string): { units: DxfUnits | null; layers: string[]; loops: Loop[]; open: number } {
  const { units: code, entities } = sections(pairs(text));
  const units: DxfUnits | null = code === 1 ? "in" : code === 4 ? "mm" : code === 5 ? "cm" : code === 6 ? "m" : null;
  const { loops, strokes } = shapesOf(entities);
  const all = [...loops];
  // Ends closer than 0.5 mm (in drawing units) are the same point.
  const tol = 0.5 / UNIT_MM[units ?? "mm"];
  const chained = chain(strokes, tol);
  all.push(...chained.loops);
  const layers = [...new Set(all.map((l) => l.layer))].sort();
  return { units, layers, loops: all.filter((l) => l.pts.length >= 3), open: chained.open };
}

/**
 * Pieces from a DXF text. `units` overrides the file's units; `layers`
 * limits the outlines read (default: all except SKIP_LAYERS).
 */
export function importDxf(text: string, o: { units?: DxfUnits; layers?: string[] } = {}): DxfImport {
  const read = readDxf(text);
  const units = o.units ?? read.units ?? "mm";
  const k = UNIT_MM[units];
  const use = new Set(o.layers ?? read.layers.filter((l) => !SKIP_LAYERS.includes(l.toUpperCase())));
  // To mm, Y flipped to screen (down).
  const loops: Loop[] = read.loops
    .filter((l) => use.has(l.layer))
    .map((l) => ({
      ...l,
      pts: clean(l.pts.map((p) => ({ x: p.x * k, y: -p.y * k })), 0.05),
      round: l.round && { cx: l.round.cx * k, cy: -l.round.cy * k, rx: l.round.rx * k, ry: l.round.ry * k },
      arcR: l.arcR !== undefined ? l.arcR * k : undefined,
    }))
    .filter((l) => l.pts.length >= 3 && area(l.pts) >= 25) // drop specks under 5 × 5 mm
    .sort((a, b) => area(b.pts) - area(a.pts));
  // Same outline drawn twice (e.g. two layers): keep one.
  const unique = loops.filter((l, i) => {
    const b = box(l.pts);
    return !loops.slice(0, i).some((m) => {
      const c = box(m.pts);
      return Math.abs(b.minX - c.minX) < 0.5 && Math.abs(b.minY - c.minY) < 0.5 && Math.abs(b.w - c.w) < 0.5 && Math.abs(b.h - c.h) < 0.5;
    });
  });

  const parent = unique.map((l, i) => {
    // Smallest larger outline that contains this one.
    for (let j = i - 1; j >= 0; j--) if (contains(unique[j], l)) return j;
    return -1;
  });
  const depth = (i: number): number => (parent[i] < 0 ? 0 : 1 + depth(parent[i]));

  const pieces: ImportedPiece[] = [];
  unique.forEach((l, i) => {
    if (depth(i) % 2 !== 0) return; // openings are handled with their piece
    const b = box(l.pts);
    if (b.w < 10 || b.h < 10) return;
    const piece: ImportedPiece = { name: `DXF ${pieces.length + 1}`, w: r1(b.w), h: r1(b.h), openings: [], layer: l.layer };
    if (l.round) piece.shape = { kind: "ellipse" };
    else if (!isAxisRect(l.pts, 0.5))
      piece.shape = { kind: "polygon", points: l.pts.map((p) => ({ x: (p.x - b.minX) / b.w, y: (p.y - b.minY) / b.h })) };
    unique.forEach((h, j) => {
      if (parent[j] !== i) return;
      const hb = box(h.pts);
      const kind = h.round ? "ellipse" : isAxisRect(h.pts, 0.5) ? "rect" : h.arcR !== undefined ? "rounded" : "rect";
      piece.openings.push({
        id: crypto.randomUUID(),
        label: kind === "ellipse" && hb.w < 80 ? msg("Tap hole") : msg("Cut-out"),
        w: r1(hb.w),
        h: r1(hb.h),
        kind,
        ...(kind === "rounded" ? { r: r1(Math.min(h.arcR!, hb.w / 2, hb.h / 2)) } : {}),
        edgeX: "left",
        dx: r1(hb.minX - b.minX),
        edgeY: "back",
        dy: r1(hb.minY - b.minY),
      });
    });
    pieces.push(piece);
  });
  return { units: read.units, layers: read.layers, pieces, open: read.open };
}
