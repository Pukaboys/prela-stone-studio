/**
 * The magnet: pulls a piece against the edges around it, seen from above.
 * Works on real edges at any angle, so turned pieces, notches and the slanted
 * edge of an irregular slab attract like straight ones.
 *
 * Every attraction is a line the piece should move to: `n · move = c`. The
 * closest one wins; a second one in another direction then fixes the corner.
 */
import type { Pt } from "@/lib/shapes";

/** A line shown while a piece is held by the magnet. */
export type Guide = { a: Pt; b: Pt; /** Heights of a and b in 3D (mm); else drawn on top of the piece. */ y?: [number, number] };
export type Neighbour = {
  poly: Pt[];
  /** Pulls the piece against its edges. */
  touch: boolean;
  /** Also lines up the edges (left with left, front with front…). */
  align: boolean;
};
export type SnapInput = {
  /** The piece where the user holds it. */
  piece: Pt[];
  others: Neighbour[];
  /** Space to keep to the neighbours (mm). */
  gap?: number;
  /** The slab the piece should stay on, and the trim along its edge. */
  inside?: { poly: Pt[]; margin: number };
  /** Reach of the magnet (mm). */
  reach: number;
  /** Is there room after this move? Spots without room are skipped. */
  free?: (dx: number, dy: number) => boolean;
};
export type SnapResult = {
  dx: number;
  dy: number;
  /** Directions that are held (0, 1 or 2 of them). */
  held: Pt[];
  guides: Guide[];
};

type Edge = { n: Pt; t: Pt; off: number; from: number; to: number; ends: Pt[] };
/** `at`: where the piece's own edge lies along `n` now; `ends`: the edge that attracts it. */
export type Pull = { n: Pt; c: number; weight: number; at: number; ends: Pt[] };

/** Lining up is weaker than touching, so flush joints win. */
const ALIGN = 1.6;
/** Edges line up with neighbours up to this far away (mm). */
const ALIGN_FAR = 400;
/** Shorter edges belong to a curve and do not attract on their own (mm). */
const MIN_EDGE = 25;

/**
 * Reach of the magnet in mm: the user's snap distance, but always enough to
 * feel it on screen (14 px), however far the view is zoomed out.
 */
export const magnetReach = (distance: number, mmPerPixel = 0) => Math.max(distance, Math.min(120, 14 * mmPerPixel));

const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
function span(pts: Pt[], d: Pt): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { const v = dot(p, d); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return [lo, hi];
}

/** Straight edges with their outward normal; curves also get their outermost lines. */
export function edgesOf(poly: Pt[]): Edge[] {
  let signed = 0;
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; signed += p.x * q.y - q.x * p.y; });
  const side = signed >= 0 ? 1 : -1, out: Edge[] = [];
  let curved = false;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l < 1e-6) return;
    if (l < MIN_EDGE && poly.length > 8) { curved = true; return; }
    const t = { x: (q.x - p.x) / l, y: (q.y - p.y) / l }, n = { x: side * t.y, y: -side * t.x };
    const a = dot(p, t), b = dot(q, t);
    out.push({ n, t, off: dot(p, n), from: Math.min(a, b), to: Math.max(a, b), ends: [p, q] });
  });
  if (curved)
    for (const n of [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]) {
      const t = { x: -n.y, y: n.x }, [from, to] = span(poly, t);
      const off = span(poly, n)[1], at = (v: number) => ({ x: n.x * off + t.x * v, y: n.y * off + t.y * v });
      out.push({ n, t, off, from, to, ends: [at(from), at(to)] });
    }
  return out;
}
const between = (a0: number, a1: number, b0: number, b1: number) => Math.max(a0 - b1, b0 - a1, 0);

/** Lines along which the piece touches a neighbour (with `gap` between them). */
export function contacts(piece: Pt[], edges: Edge[], other: Pt[], gap = 0, near = Infinity): Pull[] {
  const out: Pull[] = [];
  for (const f of edgesOf(other)) {
    const [from, to] = span(piece, f.t);
    if (between(from, to, f.from, f.to) <= near) {
      const at = span(piece, f.n)[0];
      out.push({ n: f.n, c: f.off + gap - at, weight: 1, at, ends: f.ends });
    }
  }
  for (const e of edges) {
    const [from, to] = span(other, e.t);
    if (between(from, to, e.from, e.to) <= near) {
      const near0 = span(other, e.n)[0];
      out.push({ n: e.n, c: near0 - gap - e.off, weight: 1, at: e.off, ends: other.filter((p) => dot(p, e.n) < near0 + 1) });
    }
  }
  return out;
}

/** The move that satisfies two pulls at once, or null when they are parallel. */
export function corner(a: Pull, b: Pull): Pt | null {
  const det = a.n.x * b.n.y - a.n.y * b.n.x;
  if (Math.abs(det) < 0.05) return null;
  return { x: (a.c * b.n.y - b.c * a.n.y) / det, y: (b.c * a.n.x - a.c * b.n.x) / det };
}

/** Without pulls that lead to the same line as an earlier one. */
const distinct = (list: Pull[]) =>
  list.filter((p, i) => !list.slice(0, i).some((q) => Math.abs(p.n.x * p.c - q.n.x * q.c) + Math.abs(p.n.y * p.c - q.n.y * q.c) < 1e-3 && Math.abs(dot(p.n, q.n)) > 1 - 1e-6));

export function magnet({ piece, others, gap = 0, inside, reach, free = () => true }: SnapInput): SnapResult {
  const none: SnapResult = { dx: 0, dy: 0, held: [], guides: [] };
  if (!(reach > 0)) return none;
  const edges = edgesOf(piece), [x0, x1] = span(piece, { x: 1, y: 0 }), [y0, y1] = span(piece, { x: 0, y: 1 });
  const pulls: Pull[] = [];
  for (const o of others) {
    const [a0, a1] = span(o.poly, { x: 1, y: 0 }), [b0, b1] = span(o.poly, { x: 0, y: 1 });
    if (between(x0, x1, a0, a1) > ALIGN_FAR + reach || between(y0, y1, b0, b1) > ALIGN_FAR + reach) continue;
    if (o.touch) pulls.push(...contacts(piece, edges, o.poly, gap, reach));
    if (o.align)
      for (const f of edgesOf(o.poly))
        for (const e of edges)
          if (dot(e.n, f.n) > 1 - 1e-6) pulls.push({ n: f.n, c: f.off - e.off, weight: ALIGN, at: e.off, ends: f.ends });
  }
  if (inside)
    for (const f of edgesOf(inside.poly)) {
      const [from, to] = span(piece, f.t);
      if (between(from, to, f.from, f.to) <= reach) {
        const at = span(piece, f.n)[1];
        pulls.push({ n: f.n, c: f.off - inside.margin - at, weight: 1, at, ends: f.ends });
      }
    }

  // The strongest pull first, each time with the best second direction, then alone.
  const strength = (p: Pull) => Math.abs(p.c) * p.weight;
  const firsts = distinct(pulls.filter((p) => strength(p) <= reach).sort((a, b) => strength(a) - strength(b))).slice(0, 8);
  let found: { move: Pt; held: Pull[] } | null = null;
  for (const first of firsts) {
    const alone = { x: first.n.x * first.c, y: first.n.y * first.c };
    const seconds = pulls
      .flatMap((p) => {
        const to = corner(first, p);
        // How far the piece still slides along the first line.
        const slide = to ? Math.hypot(to.x - alone.x, to.y - alone.y) * p.weight : Infinity;
        return to && slide < reach ? [{ to, slide, p }] : [];
      })
      .sort((a, b) => a.slide - b.slide)
      .filter((v, i, list) => !i || v.slide - list[i - 1].slide > 1e-3)
      .slice(0, 6);
    const hit = seconds.find((v) => free(v.to.x, v.to.y));
    if (hit) found = { move: hit.to, held: [first, hit.p] };
    else if (free(alone.x, alone.y)) found = { move: alone, held: [first] };
    if (found) break;
  }
  if (!found) return none;
  const { move, held } = found;
  const moved = piece.map((p) => ({ x: p.x + move.x, y: p.y + move.y }));
  return {
    dx: move.x,
    dy: move.y,
    held: held.map((p) => p.n),
    guides: held.map((p) => {
      // The line the piece now lies on, as long as both edges together.
      const t = { x: -p.n.y, y: p.n.x }, off = p.at + dot(move, p.n);
      const [lo, hi] = span([...moved.filter((q) => Math.abs(dot(q, p.n) - off) < 1), ...p.ends], t);
      const at = (v: number) => ({ x: p.n.x * off + t.x * v, y: p.n.y * off + t.y * v });
      return { a: at(lo), b: at(hi) };
    }),
  };
}
