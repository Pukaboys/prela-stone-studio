/**
 * Assembly placement: pieces snap to each other like magnets and never sit
 * inside one another.
 *
 * Space: x to the right, z towards the viewer (the assembly's "Y"), y up
 * (the assembly's "Z"). A piece's pose is the one lib/piece-mesh draws.
 * Flat pieces are compared by their real outlines (a piece may lie in
 * another one's notch or cut-out); tilted pieces as solids with their mitred
 * edges, so a 45° joint closes exactly.
 */
import { edgeCutsOf, mitredFaces, segmentSides } from "@/lib/edges";
import { pieceHoles, type Piece, type Project } from "@/lib/model";
import { contacts, corner, edgesOf, magnet, type Guide, type Neighbour } from "@/lib/snap";
import { edgeDistance, pieceOutline, pointInPolygon, type Pt } from "@/lib/shapes";

type V3 = [number, number, number];
type Box = { min: V3; max: V3 };
type Part = { verts: V3[]; axes: V3[]; edges: V3[] };
type Body = { box: Box; /** Seen from above. */ floor: Pt[]; flat: { poly: Pt[]; holes: Pt[][] } | null; parts: () => Part[] };

/** Where the assembly may go (mm); also checked when a project is saved. */
export const ASSEMBLY_MIN = -20000,
  ASSEMBLY_MAX = 50000;
/** Touching is fine: only deeper than this (mm) counts as overlap. */
const TOUCH = 0.5;
/** Pieces further apart than this (mm) do not attract each other. */
const REACH = 300;
/** Curves are simplified to this (mm) for the solid comparison. */
const COARSE = 1;

const rad = (a: number) => (a * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const tidy = (v: number) => Math.round(v * 100) / 100;

// ------------------------------------------------------------------ flat pieces
function segDist(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len, 0, 1) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
const edgeDist = (p: Pt, poly: Pt[]) => poly.reduce((d, a, i) => Math.min(d, segDist(p, a, poly[(i + 1) % poly.length])), Infinity);
/** Inside, and more than `TOUCH` away from the outline. */
const deepInside = (p: Pt, poly: Pt[]) => pointInPolygon(p, poly) && edgeDist(p, poly) > TOUCH;

/** Does any stretch of A's outline run through the inside of B? */
function runsThrough(A: Pt[], B: Pt[]) {
  for (let i = 0; i < A.length; i++) {
    const p = A[i], q = A[(i + 1) % A.length], dx = q.x - p.x, dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    // Split the edge where it meets B's edges and test the middle of every part.
    const cuts = [0, 1];
    for (let j = 0; j < B.length; j++) {
      const r = B[j], s = B[(j + 1) % B.length], ex = s.x - r.x, ey = s.y - r.y;
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = ((r.x - p.x) * ey - (r.y - p.y) * ex) / det, u = ((r.x - p.x) * dy - (r.y - p.y) * dx) / det;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
    cuts.sort((a, b) => a - b);
    for (let k = 1; k < cuts.length; k++) {
      const m = (cuts[k] + cuts[k - 1]) / 2;
      if (deepInside({ x: p.x + dx * m, y: p.y + dy * m }, B)) return true;
    }
    // Just inside A, next to this edge: catches equal outlines lying on each other.
    for (const side of [1, -1]) {
      const n = { x: p.x + dx / 2 - (dy / len) * side * 2, y: p.y + dy / 2 + (dx / len) * side * 2 };
      if (pointInPolygon(n, A) && deepInside(n, B)) return true;
    }
  }
  return false;
}
export const outlinesOverlap = (A: Pt[], B: Pt[]) => runsThrough(A, B) || runsThrough(B, A);

/** Does this outline fit here, with `gap` mm to all the others? */
export function hasRoom(outline: Pt[], others: Pt[][], gap: number) {
  const box = (pts: Pt[]) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) });
  const a = box(outline), space = gap - TOUCH;
  return others.every((o) => {
    const b = box(o);
    if (Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1) >= space) return true;
    return !outlinesOverlap(outline, o) && (space <= 0 || edgeDistance(outline, o) >= space);
  });
}

// ------------------------------------------------------------------ solids
/** Indices of the points that matter (Ramer–Douglas–Peucker on a closed outline). */
function keep(pts: Pt[]): number[] {
  const n = pts.length;
  if (n <= 4) return pts.map((_, i) => i);
  const on = new Set<number>([0]);
  const walk = (a: number, b: number) => {
    let far = -1, max = COARSE;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i], pts[a], pts[b % n]);
      if (d > max) { max = d; far = i; }
    }
    if (far < 0) return;
    on.add(far);
    walk(a, far);
    walk(far, b);
  };
  let mid = 0;
  pts.forEach((p, i) => { if (Math.hypot(p.x - pts[0].x, p.y - pts[0].y) > Math.hypot(pts[mid].x - pts[0].x, pts[mid].y - pts[0].y)) mid = i; });
  on.add(mid);
  walk(0, mid);
  walk(mid, n);
  return [...on].sort((a, b) => a - b);
}
const turnAt = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);

/** Split an outline into convex parts: itself, or triangles (ear clipping). */
function convexParts(pts: Pt[]): number[][] {
  const all = pts.map((_, i) => i);
  let signed = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; signed += p.x * q.y - q.x * p.y; });
  const dir = Math.sign(signed) || 1;
  if (all.every((i) => dir * turnAt(pts[i], pts[(i + 1) % pts.length], pts[(i + 2) % pts.length]) >= -1e-6)) return [all];
  const left = [...all], out: number[][] = [];
  while (left.length > 3) {
    const n = left.length;
    const ear = left.findIndex((_, k) => {
      const [a, b, c] = [left[(k + n - 1) % n], left[k], left[(k + 1) % n]];
      if (dir * turnAt(pts[a], pts[b], pts[c]) <= 0) return false;
      return !left.some((i) => i !== a && i !== b && i !== c && pointInPolygon(pts[i], [pts[a], pts[b], pts[c]]));
    });
    if (ear < 0) break; // self-crossing outline: what is left is taken as one part
    out.push([left[(ear + n - 1) % n], left[ear], left[(ear + 1) % n]]);
    left.splice(ear, 1);
  }
  out.push(left);
  return out;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 | null => {
  const l = Math.hypot(...a);
  return l < 1e-6 ? null : [a[0] / l, a[1] / l, a[2] / l];
};

/** Rotation of a piece about its origin: turn, then tilt X, then tilt Y. */
function rotation(p: Piece) {
  const a = rad(p.rz ?? 0), b = rad(p.rx ?? 0), c = rad(p.ry ?? 0);
  return ([x, y, z]: V3): V3 => {
    const x1 = x * Math.cos(c) - y * Math.sin(c), y1 = x * Math.sin(c) + y * Math.cos(c);
    const y2 = y1 * Math.cos(b) - z * Math.sin(b), z2 = y1 * Math.sin(b) + z * Math.cos(b);
    return [x1 * Math.cos(a) - z2 * Math.sin(a), y2, x1 * Math.sin(a) + z2 * Math.cos(a)];
  };
}

/** Smallest convex outline around some points. */
function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const q of list) {
      while (out.length > 1 && turnAt(out[out.length - 2], out[out.length - 1], q) <= 1e-6) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}

/** The piece as a solid, turned but with its origin at 0, 0, 0. */
function bodyAtOrigin(p: Piece, thickness: number): Body {
  const turn = rotation(p);
  const outline = pieceOutline(p);
  const { top, bottom } = mitredFaces(outline, edgeCutsOf(p), thickness);
  const at = (q: Pt, y: number) => turn([q.x, y, q.y]);
  const verts = [...top.map((q) => at(q, thickness)), ...bottom.map((q) => at(q, 0))];
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const v of verts)
    for (let k = 0; k < 3; k++) {
      box.min[k] = Math.min(box.min[k], v[k]);
      box.max[k] = Math.max(box.max[k], v[k]);
    }
  const level = !((p.rx ?? 0) % 360) && !((p.ry ?? 0) % 360);
  const floor = (q: Pt): Pt => { const v = at(q, 0); return { x: v[0], y: v[2] }; };
  let parts: Part[] | null = null;
  return {
    box,
    floor: level ? outline.map(floor) : hull(verts.map((v) => ({ x: v[0], y: v[2] }))),
    flat: level ? { poly: outline.map(floor), holes: pieceHoles(p).map((h) => h.map(floor)) } : null,
    parts: () =>
      (parts ??= (() => {
        const idx = keep(outline);
        return convexParts(idx.map((i) => outline[i])).map((part) => {
          const t = part.map((k) => at(top[idx[k]], thickness)), b = part.map((k) => at(bottom[idx[k]], 0));
          const n = part.length, edges: V3[] = [], axes: V3[] = [];
          const add = (list: V3[], v: V3) => { const u = unit(v); if (u) list.push(u); };
          add(axes, turn([0, 1, 0]));
          for (let i = 0; i < n; i++) {
            const along = sub(b[(i + 1) % n], b[i]), up = sub(t[i], b[i]);
            add(edges, along);
            add(edges, up);
            add(axes, cross(along, up));
          }
          return { verts: [...t, ...b], axes, edges };
        });
      })()),
  };
}

const apart = (a: Part, b: Part, at: V3, axis: V3) => {
  // `at` is where part a sits relative to part b.
  const shift = at[0] * axis[0] + at[1] * axis[1] + at[2] * axis[2];
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const v of a.verts) { const d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2] + shift; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
  for (const v of b.verts) { const d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
  return Math.min(a1 - b0, b1 - a0) <= TOUCH;
};
/** Separating-axis test for two convex parts. */
function partsOverlap(a: Part, b: Part, at: V3) {
  for (const x of a.axes) if (apart(a, b, at, x)) return false;
  for (const x of b.axes) if (apart(a, b, at, x)) return false;
  for (const e of a.edges)
    for (const f of b.edges) {
      const x = unit(cross(e, f));
      if (x && apart(a, b, at, x)) return false;
    }
  return true;
}

type Placed = { body: Body; at: V3 };
const boxOf = ({ body, at }: Placed): Box => ({
  min: [body.box.min[0] + at[0], body.box.min[1] + at[1], body.box.min[2] + at[2]],
  max: [body.box.max[0] + at[0], body.box.max[1] + at[1], body.box.max[2] + at[2]],
});
function bodiesOverlap(a: Placed, b: Placed) {
  const A = boxOf(a), B = boxOf(b);
  for (let k = 0; k < 3; k++) if (Math.min(A.max[k] - B.min[k], B.max[k] - A.min[k]) <= TOUCH) return false;
  if (a.body.flat && b.body.flat) {
    const move = (pts: Pt[], at: V3) => pts.map((q) => ({ x: q.x + at[0], y: q.y + at[2] }));
    const pa = move(a.body.flat.poly, a.at), pb = move(b.body.flat.poly, b.at);
    if (!outlinesOverlap(pa, pb)) return false;
    // Lying inside the other one's cut-out is not an overlap.
    const within = (inner: Pt[], holes: Pt[][], at: V3) =>
      holes.some((h) => { const H = move(h, at); return inner.every((q) => pointInPolygon(q, H) || edgeDist(q, H) <= TOUCH) && !runsThrough(H, inner); });
    return !within(pa, b.body.flat.holes, b.at) && !within(pb, a.body.flat.holes, a.at);
  }
  const at = sub(a.at, b.at);
  return a.body.parts().some((p) => b.body.parts().some((q) => partsOverlap(p, q, at)));
}

// ------------------------------------------------------------------ placing
const thicknessOf = (pr: Project, p: Piece) => pr.slabs.find((s) => s.id === p.slab)?.thickness ?? 20;
const place = (pr: Project, p: Piece): Placed => ({ body: bodyAtOrigin(p, thicknessOf(pr, p)), at: [p.ax, p.az ?? 0, p.ay] });

/** A tilted piece as it stands on the floor, seen from above; null when it lies flat. */
export function tiltedFloor(pr: Project, p: Piece): Pt[] | null {
  if (!((p.rx ?? 0) % 360) && !((p.ry ?? 0) % 360)) return null;
  return bodyAtOrigin(p, thicknessOf(pr, p)).floor.map((q) => ({ x: q.x + p.ax, y: q.y + p.ay }));
}

/** Pairs of pieces that sit inside one another in the assembly. */
export function assemblyOverlaps(pr: Project): [Piece, Piece][] {
  const all = pr.pieces.map((p) => ({ p, b: place(pr, p) }));
  return all.flatMap((a, i) => all.slice(i + 1).filter((c) => bodiesOverlap(a.b, c.b)).map((c): [Piece, Piece] => [a.p, c.p]));
}

// ------------------------------------------------------------------ 45° joints
/** A 45° cut face: its sharp outer line (a → b) and the way it faces. */
type Mitre = { a: V3; b: V3; n: V3 };
const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The 45° cut faces of a piece, turned, with its origin at 0, 0, 0. */
export function mitresOf(p: Piece, thickness: number): Mitre[] {
  const cuts = edgeCutsOf(p);
  if (Object.values(cuts).every((c) => c === "straight")) return [];
  const turn = rotation(p), outline = pieceOutline(p), seg = segmentSides(outline);
  const { top, bottom } = mitredFaces(outline, cuts, thickness);
  const out: Mitre[] = [];
  seg.forEach((s, i) => {
    const cut = cuts[s.side];
    if (cut === "straight") return;
    const j = (i + 1) % outline.length;
    // Curves are many short segments: only real edges make a joint.
    if (Math.hypot(outline[j].x - outline[i].x, outline[j].y - outline[i].y) < 25) return;
    // "below": the top face is full size, the cut faces out and down; "above": out and up.
    const [face, y, up] = cut === "below" ? [top, thickness, -1] : [bottom, 0, 1];
    const n = unit(turn([-s.inward.x, up, -s.inward.y]));
    if (n) out.push({ a: turn([face[i].x, y, face[i].y]), b: turn([face[j].x, y, face[j].y]), n });
  });
  return out;
}

/**
 * The move (within `reach` mm) that closes a 45° joint: a cut face of the
 * piece lies on a facing cut face of a neighbour, sharp lines together, and
 * their ends in line when they are close.
 */
export function closeMitre(mine: Mitre[], at: V3, theirs: { mitres: Mitre[]; at: V3 }[], reach: number) {
  let best: { move: V3; far: number; line: [V3, V3] } | null = null;
  for (const m of mine) {
    const a = add3(m.a, at), b = add3(m.b, at), len = Math.hypot(...sub(b, a));
    if (len < 1e-6) continue;
    const t = mul3(sub(b, a), 1 / len);
    for (const o of theirs)
      for (const f of o.mitres) {
        if (dot3(m.n, f.n) > -0.995) continue;
        const fa = add3(f.a, o.at), fb = add3(f.b, o.at);
        if (Math.abs(dot3(t, unit(sub(fb, fa)) ?? [0, 0, 0])) < 0.995) continue;
        const d = sub(fa, a), across = sub(d, mul3(t, dot3(d, t))), far = Math.hypot(...across);
        if (far > reach || (best && far >= best.far)) continue;
        // Along the line: the closest pair of ends, when close enough.
        const ends = [fa, fb].flatMap((e) => [a, b].map((s) => dot3(sub(e, s), t)));
        const slide = ends.reduce((x, y) => (Math.abs(y) < Math.abs(x) ? y : x));
        const along = Math.abs(slide) <= reach ? slide : 0;
        // The faces must meet somewhere along the line.
        const [f0, f1] = [dot3(sub(fa, a), t), dot3(sub(fb, a), t)].sort((x, y) => x - y);
        if (Math.min(len + along, f1) - Math.max(along, f0) < 1) continue;
        const move = add3(across, mul3(t, along));
        best = { move, far, line: [add3(a, move), add3(b, move)] };
      }
  }
  return best;
}

// ------------------------------------------------------------------ distances
/** Free space from a piece to the nearest piece (or the floor) in one direction. */
export type Gap = { a: V3; b: V3; mm: number };
/** Gaps further than this (mm) are not shown. */
const GAP_FAR = 5000;

/** Space left, right, in front, behind and below a piece, to its nearest neighbours. */
export function assemblyGaps(pr: Project, id: string): Gap[] {
  const piece = pr.pieces.find((p) => p.id === id);
  if (!piece) return [];
  const M = boxOf(place(pr, piece));
  const boxes = pr.pieces.filter((p) => p.id !== id).map((p) => boxOf(place(pr, p)));
  const overlap = (B: Box, k: number) => Math.min(M.max[k], B.max[k]) - Math.max(M.min[k], B.min[k]);
  const out: Gap[] = [];
  for (const k of [0, 2, 1] as const) {
    const others = ([0, 1, 2] as const).filter((x) => x !== k);
    for (const dir of k === 1 ? [-1] : [1, -1]) {
      let near: { mm: number; B: Box } | null = null;
      for (const B of boxes) {
        if (others.some((x) => overlap(B, x) <= TOUCH)) continue;
        const mm = dir > 0 ? B.min[k] - M.max[k] : M.min[k] - B.max[k];
        if (mm > TOUCH && mm <= GAP_FAR && (!near || mm < near.mm)) near = { mm, B };
      }
      const mid = (x: number) => (near ? (Math.max(M.min[x], near.B.min[x]) + Math.min(M.max[x], near.B.max[x])) / 2 : (M.min[x] + M.max[x]) / 2);
      const a: V3 = [mid(0), mid(1), mid(2)], b: V3 = [...a];
      a[k] = dir > 0 ? M.max[k] : M.min[k];
      if (near) b[k] = dir > 0 ? near.B.min[k] : near.B.max[k];
      else if (k === 1 && M.min[1] > TOUCH) b[1] = 0; // height above the floor
      else continue;
      out.push({ a, b, mm: tidy(Math.abs(a[k] - b[k])) });
    }
  }
  return out;
}

export type MoveOptions = {
  /** Magnet strength (mm); 0 = no snapping, only no overlap. */
  snap?: number;
  /** Free movement rounds to this grid (mm). */
  grid?: number;
  /** Filled with the lines the piece snapped to. */
  guides?: Guide[];
};

/**
 * Best place for a piece that should go to `to`: snapped to its neighbours'
 * edges when close, and moved to the nearest free spot when it would sit
 * inside another piece. Works on the floor, or on the height when `to` has
 * `az`. Returns only the values that were asked for.
 */
export function placeInAssembly(pr: Project, id: string, to: Partial<Piece>, o: MoveOptions = {}): Partial<Piece> {
  const before = pr.pieces.find((p) => p.id === id);
  if (!before) return to;
  const piece: Piece = { ...before, ...to };
  const body = bodyAtOrigin(piece, thicknessOf(pr, piece));
  const others = pr.pieces.filter((p) => p.id !== id).map((p) => place(pr, p));
  const boxes = others.map(boxOf);
  const snap = o.snap ?? 0, grid = o.grid ?? 0;
  const free = (at: V3) => !others.some((b) => bodiesOverlap({ body, at }, b));
  const round = (v: number) => (grid ? Math.round(v / grid) * grid : tidy(v));
  const { min, max } = body.box;
  /** Values of one axis where the piece touches or lines up with a neighbour. */
  const marks = (k: 0 | 1 | 2, b: Box, linedUp: boolean) => {
    const touch = [b.max[k] - min[k], b.min[k] - max[k]];
    return linedUp ? [...touch, b.min[k] - min[k], b.max[k] - max[k]] : touch;
  };
  const gapTo = (k: 0 | 1 | 2, at: number, b: Box) => Math.max(b.min[k] - (at + max[k]), at + min[k] - b.max[k], 0);
  const pull = (value: number, candidates: number[]) => {
    let best = round(value), dist = snap;
    for (const c of candidates) if (Math.abs(c - value) <= dist) { best = c; dist = Math.abs(c - value); }
    return best;
  };

  // A 45° cut face near a facing one: close the joint, also in height.
  const mitres = snap ? mitresOf(piece, thicknessOf(pr, piece)) : [];
  if (mitres.length) {
    const theirs = pr.pieces.filter((p) => p.id !== id).map((p) => ({ mitres: mitresOf(p, thicknessOf(pr, p)), at: [p.ax, p.az ?? 0, p.ay] as V3 }));
    const at: V3 = [piece.ax, Math.max(0, piece.az ?? 0), piece.ay];
    const joint = closeMitre(mitres, at, theirs, snap);
    const to3 = joint && add3(at, joint.move);
    // Callers that do not ask for the height (2D view) only get joints at the same height.
    if (joint && to3 && to3[1] >= 0 && ("az" in to || Math.abs(joint.move[1]) < 0.5) && free(to3)) {
      o.guides?.push({ a: { x: joint.line[0][0], y: joint.line[0][2] }, b: { x: joint.line[1][0], y: joint.line[1][2] }, y: [joint.line[0][1], joint.line[1][1]] });
      return { ...to, ax: tidy(to3[0]), ay: tidy(to3[2]), az: tidy(to3[1]) };
    }
  }

  // Only the height is moving.
  if ("az" in to && !("ax" in to) && !("ay" in to)) {
    const x = piece.ax, z = piece.ay, want = Math.max(0, piece.az ?? 0);
    const near = boxes.filter((b) => gapTo(0, x, b) <= REACH && gapTo(2, z, b) <= REACH);
    const y = clamp(snap ? pull(want, [0, ...near.flatMap((b) => marks(1, b, true))]) : round(want), 0, ASSEMBLY_MAX);
    if (free([x, y, z])) return { ...to, az: tidy(y) };
    const spots = [0, ...boxes.flatMap((b) => marks(1, b, false))].filter((v) => v >= 0 && v <= ASSEMBLY_MAX).sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
    const found = spots.find((v) => free([x, v, z]));
    return { ...to, az: tidy(found ?? before.az ?? 0) };
  }

  const y = Math.max(0, piece.az ?? 0);
  const lo = ASSEMBLY_MIN, hi = ASSEMBLY_MAX;
  const x = clamp(piece.ax, lo, hi), z = clamp(piece.ay, lo, hi);
  const outline = (ax: number, az: number) => body.floor.map((q) => ({ x: q.x + ax, y: q.y + az }));
  const floors = others.map((b) => b.body.floor.map((q) => ({ x: q.x + b.at[0], y: q.y + b.at[2] })));
  // Pieces at another height only line up; they cannot touch.
  const level = boxes.map((b) => gapTo(1, y, b) <= 1);
  const around: Neighbour[] = floors.map((poly, i) => ({ poly, touch: level[i], align: true }));
  const result = (ax: number, az: number, guides: Guide[]): Partial<Piece> => {
    o.guides?.push(...guides);
    return "az" in to ? { ...to, ax: tidy(ax), ay: tidy(az), az: tidy(y) } : { ...to, ax: tidy(ax), ay: tidy(az) };
  };
  /** Magnet at this spot; directions it does not hold follow the grid. */
  const attract = (ax: number, az: number) => {
    const m = magnet({ piece: outline(ax, az), others: around, reach: snap, free: (dx, dy) => free([ax + dx, y, az + dy]) });
    const along = m.held.length === 1 ? m.held[0] : null;
    let nx = ax + m.dx, nz = az + m.dy;
    if (!m.held.length || (along && Math.abs(along.x) < 1e-9)) nx = round(nx);
    if (!m.held.length || (along && Math.abs(along.y) < 1e-9)) nz = round(nz);
    return { x: nx, z: nz, guides: m.guides };
  };
  const inRange = (v: number) => v >= lo && v <= hi;
  const m = attract(x, z);
  if (inRange(m.x) && inRange(m.z) && free([m.x, y, m.z])) return result(m.x, m.z, m.guides);

  // Inside another piece: the nearest free spot against an edge, then in a corner.
  type Spot = { x: number; z: number; far: number };
  const here = outline(x, z), edges = edgesOf(here);
  const spot = (d: Pt): Spot => ({ x: x + d.x, z: z + d.y, far: Math.hypot(d.x, d.y) });
  const usable = (list: Spot[]) => list.filter((c) => inRange(c.x) && inRange(c.z)).sort((a, b) => a.far - b.far);
  const sides = floors.flatMap((poly, i) => (level[i] ? contacts(here, edges, poly) : []));
  const first = usable(sides.map((p) => spot({ x: p.n.x * p.c, y: p.n.y * p.c }))).find((c) => free([c.x, y, c.z]));
  const near = [...sides].sort((a, b) => Math.abs(a.c) - Math.abs(b.c)).slice(0, 60);
  const corners = near.flatMap((a, i) => near.slice(i + 1).map((b) => corner(a, b)).filter((d) => !!d).map(spot)).filter((c) => !first || c.far < first.far);
  const best = usable(corners).find((c) => free([c.x, y, c.z])) ?? first;
  if (!best) return "az" in to ? { ...to, ax: before.ax, ay: before.ay, az: before.az ?? 0 } : { ...to, ax: before.ax, ay: before.ay };
  // Slide along the edge to line up there too, when the magnet reaches.
  const s = snap ? attract(best.x, best.z) : null;
  if (s && Math.hypot(s.x - best.x, s.z - best.z) <= snap && inRange(s.x) && inRange(s.z) && free([s.x, y, s.z])) return result(s.x, s.z, s.guides);
  return result(best.x, best.z, []);
}
