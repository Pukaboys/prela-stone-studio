/**
 * Perspective correction for slab photos taken at an angle.
 *
 * detectQuad   finds the slab's four corners in a photo (document-scanner
 *              style): edge gradients → Hough lines → the best quadrilateral
 *              of two roughly horizontal and two roughly vertical lines,
 *              scored by how much edge runs along its sides.
 * squareToQuad maps the unit square onto any quadrilateral (projective), so
 *              the corrected photo can be drawn point by point.
 */
import type { RawImage } from "@/lib/trace";

export type Pt = { x: number; y: number };
export type Quad = { tl: Pt; tr: Pt; br: Pt; bl: Pt };

/** Projective map of the unit square (u, v ∈ 0..1) onto the quad (Heckbert). */
export function squareToQuad(q: Quad): (u: number, v: number) => Pt {
  const { tl: p0, tr: p1, br: p2, bl: p3 } = q;
  const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  let a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
    a = p1.x - p0.x; b = p2.x - p1.x; c = p0.x;
    d = p1.y - p0.y; e = p2.y - p1.y; f = p0.y;
    g = 0; h = 0;
  } else {
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
    const den = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
    a = p1.x - p0.x + g * p1.x; b = p3.x - p0.x + h * p3.x; c = p0.x;
    d = p1.y - p0.y + g * p1.y; e = p3.y - p0.y + h * p3.y; f = p0.y;
  }
  return (u, v) => {
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w };
  };
}

/** The other way round: a point in the quad → unit square. */
export function quadToSquare(q: Quad): (p: Pt) => Pt {
  const f = squareToQuad(q);
  // Recover the 3 × 3 matrix from four known pairs through its closed form.
  const o = f(0, 0), x = f(1, 0), y = f(0, 1), z = f(1, 1);
  const sx = x.x - z.x, sy = x.y - z.y, tx = y.x - z.x, ty = y.y - z.y, ux = o.x - x.x + z.x - y.x, uy = o.y - x.y + z.y - y.y;
  const den = sx * ty - tx * sy || 1e-12;
  const g = (ux * ty - tx * uy) / den, h = (sx * uy - ux * sy) / den;
  const a = x.x - o.x + g * x.x, b = y.x - o.x + h * y.x, d = x.y - o.y + g * x.y, e = y.y - o.y + h * y.y;
  const m = [a, b, o.x, d, e, o.y, g, h, 1];
  const A = m[4] * m[8] - m[5] * m[7], B = m[2] * m[7] - m[1] * m[8], C = m[1] * m[5] - m[2] * m[4];
  const D = m[5] * m[6] - m[3] * m[8], E = m[0] * m[8] - m[2] * m[6], F = m[2] * m[3] - m[0] * m[5];
  const G = m[3] * m[7] - m[4] * m[6], H = m[1] * m[6] - m[0] * m[7], I = m[0] * m[4] - m[1] * m[3];
  return (p) => {
    const w = G * p.x + H * p.y + I || 1e-12;
    return { x: (A * p.x + B * p.y + C) / w, y: (D * p.x + E * p.y + F) / w };
  };
}

/**
 * True width ÷ height of the rectangle photographed as `q` (pixels), so a
 * straightened slab keeps its real proportions. The camera's focal length
 * follows from the perspective itself (Zhang & He, whiteboard scanning);
 * a nearly straight-on photo has too little perspective for that, and there
 * the mean side lengths are exact enough.
 */
export function quadAspect(q: Quad, width: number, height: number): number {
  const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
  const flat = (len(q.tl, q.tr) + len(q.bl, q.br)) / Math.max(1e-6, len(q.tl, q.bl) + len(q.tr, q.br));
  const c = { x: width / 2, y: height / 2 };
  const v = (p: Pt) => [p.x - c.x, p.y - c.y, 1];
  const m1 = v(q.tl), m2 = v(q.tr), m3 = v(q.bl), m4 = v(q.br);
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3), k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  if (!Number.isFinite(k2) || !Number.isFinite(k3)) return flat;
  const n2 = m2.map((x, i) => k2 * x - m1[i]), n3 = m3.map((x, i) => k3 * x - m1[i]);
  // Both directions need real perspective to reveal the focal length.
  if (Math.abs(n2[2]) < 0.02 || Math.abs(n3[2]) < 0.02) return flat;
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  const longest = Math.max(width, height);
  if (!(f2 > (0.4 * longest) ** 2 && f2 < (6 * longest) ** 2)) return flat;
  const size = (n: number[]) => (n[0] ** 2 + n[1] ** 2) / f2 + n[2] ** 2;
  const r = Math.sqrt(size(n2) / size(n3));
  return Number.isFinite(r) && r > flat / 2 && r < flat * 2 ? r : flat;
}

/** A sensible starting frame when nothing is detected. */
export const DEFAULT_QUAD: Quad = { tl: { x: 0.08, y: 0.1 }, tr: { x: 0.92, y: 0.1 }, br: { x: 0.92, y: 0.9 }, bl: { x: 0.08, y: 0.9 } };

const area = (q: Pt[]) => {
  let s = 0;
  for (let i = 0; i < q.length; i++) {
    const p = q[i], r = q[(i + 1) % q.length];
    s += p.x * r.y - r.x * p.y;
  }
  return Math.abs(s) / 2;
};
const convex = (q: Pt[]) => {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) return false;
    if (!sign) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
};

type Line = { theta: number; rho: number; votes: number };
const intersect = (a: Line, b: Line): Pt | null => {
  const ca = Math.cos(a.theta), sa = Math.sin(a.theta), cb = Math.cos(b.theta), sb = Math.sin(b.theta);
  const det = ca * sb - sa * cb;
  if (Math.abs(det) < 1e-6) return null;
  return { x: (a.rho * sb - b.rho * sa) / det, y: (ca * b.rho - cb * a.rho) / det };
};

/** Edges of a photo on a small copy, and how much edge runs along a line. */
function edgeMap(img: RawImage) {
  // 1. Work on a small copy.
  const scale = Math.min(1, 420 / Math.max(img.width, img.height));
  const W = Math.max(8, Math.round(img.width * scale)), H = Math.max(8, Math.round(img.height * scale));
  const gray = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale)), sy = Math.min(img.height - 1, Math.floor(y / scale));
      const i = (sy * img.width + sx) * 4;
      gray[y * W + x] = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    }
  // 2. Blur (two box passes) to suppress fine veining.
  const blur = (src: Float32Array) => {
    const tmp = new Float32Array(W * H), out = new Float32Array(W * H), r = 2;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let s = 0, n = 0;
        for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < W) { s += src[y * W + xx]; n++; } }
        tmp[y * W + x] = s / n;
      }
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let s = 0, n = 0;
        for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < H) { s += tmp[yy * W + x]; n++; } }
        out[y * W + x] = s / n;
      }
    return out;
  };
  const g = blur(blur(gray));
  // 3. Sobel gradients.
  const mag = new Float32Array(W * H), dir = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = (xx: number, yy: number) => g[yy * W + xx];
      const gx = p(x + 1, y - 1) + 2 * p(x + 1, y) + p(x + 1, y + 1) - p(x - 1, y - 1) - 2 * p(x - 1, y) - p(x - 1, y + 1);
      const gy = p(x - 1, y + 1) + 2 * p(x, y + 1) + p(x + 1, y + 1) - p(x - 1, y - 1) - 2 * p(x, y - 1) - p(x + 1, y - 1);
      mag[y * W + x] = Math.hypot(gx, gy);
      dir[y * W + x] = Math.atan2(gy, gx);
    }
  const sorted = Float32Array.from(mag).sort();
  const thresh = Math.max(8, sorted[Math.floor(sorted.length * 0.88)]);
  const support = (a: Pt, b: Pt) => {
    const n = 60, len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    let hit = 0, seen = 0;
    for (let i = 0; i <= n; i++) {
      const px = a.x + ((b.x - a.x) * i) / n, py = a.y + ((b.y - a.y) * i) / n;
      seen++;
      if (px < 1 || py < 1 || px >= W - 1 || py >= H - 1) continue; // off-frame: no edge
      let best = 0;
      for (let k = -2; k <= 2; k++) {
        const x = Math.round(px + nx * k), y = Math.round(py + ny * k);
        if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
        const m = mag[y * W + x];
        const align = Math.abs(Math.cos(dir[y * W + x]) * nx + Math.sin(dir[y * W + x]) * ny);
        if (align > 0.85 && m > best) best = m;
      }
      if (best >= thresh) hit++;
    }
    return hit / seen;
  };
  return { W, H, mag, dir, thresh, support };
}

/**
 * Find the slab outline in a photo. Returns corners normalised to 0..1 of
 * the image (they may lie slightly outside when the slab is cut off by the
 * frame), with a 0..1 confidence; null when no convincing outline is found.
 */
export function detectQuad(img: RawImage): { quad: Quad; confidence: number } | null {
  const { W, H, mag, dir, thresh, support } = edgeMap(img);
  // 4. Hough transform, voting only near each pixel's gradient direction.
  const T = 180, diag = Math.ceil(Math.hypot(W, H)), R = diag * 2 + 1;
  const acc = new Float32Array(T * R);
  const cos = new Float32Array(T), sin = new Float32Array(T);
  for (let t = 0; t < T; t++) { cos[t] = Math.cos((t * Math.PI) / T); sin[t] = Math.sin((t * Math.PI) / T); }
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const m = mag[y * W + x];
      if (m < thresh) continue;
      const t0 = Math.round(((dir[y * W + x] % Math.PI) + Math.PI) % Math.PI / Math.PI * T);
      for (let k = -6; k <= 6; k++) {
        const t = (((t0 + k) % T) + T) % T;
        const rho = Math.round(x * cos[t] + y * sin[t]) + diag;
        acc[t * R + rho] += m;
      }
    }
  // 5. Strongest separated lines.
  const lines: Line[] = [];
  const idx = Array.from(acc.keys()).filter((i) => acc[i] > 0).sort((a, b) => acc[b] - acc[a]);
  for (const i of idx) {
    if (lines.length >= 40) break;
    const t = Math.floor(i / R), rho = (i % R) - diag;
    const theta = (t * Math.PI) / T;
    if (lines.some((l) => {
      let dt = Math.abs(l.theta - theta);
      dt = Math.min(dt, Math.PI - dt);
      return dt < (8 * Math.PI) / 180 && Math.abs(Math.abs(l.rho) - Math.abs(rho)) < 12;
    })) continue;
    lines.push({ theta, rho, votes: acc[i] });
  }
  // Normal near 90° → horizontal-ish line; near 0°/180° → vertical-ish.
  const deg = (l: Line) => (l.theta * 180) / Math.PI;
  const horiz = lines.filter((l) => Math.abs(deg(l) - 90) < 35).slice(0, 12);
  const vert = lines.filter((l) => deg(l) < 40 || deg(l) > 140).slice(0, 12);
  if (horiz.length < 2 || vert.length < 2) return null;

  // 6. Score every quad: edge support along its sides × size.
  let bestQuad: Pt[] | null = null, bestScore = 0, bestSupport = 0;
  for (let i = 0; i < horiz.length; i++)
    for (let j = i + 1; j < horiz.length; j++)
      for (let k = 0; k < vert.length; k++)
        for (let m = k + 1; m < vert.length; m++) {
          const pts = [intersect(horiz[i], vert[k]), intersect(horiz[i], vert[m]), intersect(horiz[j], vert[m]), intersect(horiz[j], vert[k])];
          if (pts.some((p) => !p)) continue;
          const q = order(pts as Pt[]);
          if (!convex(q)) continue;
          if (q.some((p) => p.x < -0.03 * W || p.y < -0.03 * H || p.x > 1.03 * W || p.y > 1.03 * H)) continue;
          const a = area(q) / (W * H);
          if (a < 0.12) continue;
          const s = [0, 1, 2, 3].map((e) => support(q[e], q[(e + 1) % 4]));
          const sup = (s[0] + s[1] + s[2] + s[3]) / 4;
          if (Math.min(...s) < 0.12) continue; // every side needs some real edge
          const score = sup * Math.pow(a, 0.2);
          if (score > bestScore) { bestScore = score; bestQuad = q; bestSupport = sup; }
        }
  if (!bestQuad) return null;
  const n = (p: Pt) => ({ x: p.x / W, y: p.y / H });
  const [tl, tr, br, bl] = bestQuad.map(n);
  return { quad: { tl, tr, br, bl }, confidence: Math.min(1, bestSupport * 1.4) };
}

/** Order four points as top-left, top-right, bottom-right, bottom-left. */
export function order(pts: Pt[]): Pt[] {
  const c = { x: pts.reduce((s, p) => s + p.x, 0) / 4, y: pts.reduce((s, p) => s + p.y, 0) / 4 };
  const byAngle = [...pts].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  // Start at the corner with the smallest x + y (top-left), clockwise on screen.
  const start = byAngle.reduce((best, p, i) => (p.x + p.y < byAngle[best].x + byAngle[best].y ? i : best), 0);
  return [0, 1, 2, 3].map((k) => byAngle[(start + k) % 4]);
}

/**
 * The slab's real edge inside its four-corner frame: the frame with its cut
 * or broken corners taken off, where the photo shows an edge running across
 * the corner. Points are 0..1 of the photo, clockwise from the top left.
 */
export function detectOutline(img: RawImage, quad: Quad): Pt[] {
  const { W, H, support } = edgeMap(img);
  const px = [quad.tl, quad.tr, quad.br, quad.bl].map((p) => ({ x: p.x * W, y: p.y * H }));
  const mix = (a: Pt, b: Pt, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
  const short = Math.min(...px.map((p, i) => len(p, px[(i + 1) % 4])));
  const out: Pt[] = [];
  px.forEach((corner, i) => {
    const before = px[(i + 3) % 4], after = px[(i + 1) % 4];
    let best: Pt[] | null = null, bestScore = 0.22; // a cut must clearly beat the plain corner
    for (let s = 0.04; s <= 0.45; s += 0.02)
      for (let t = 0.04; t <= 0.45; t += 0.02) {
        const a = mix(corner, before, s), b = mix(corner, after, t);
        const l = len(a, b);
        if (l < short * 0.08) continue;
        // Edge along the cut, and none along the corner it would remove.
        const score = support(a, b) - (support(a, corner) * len(a, corner) + support(corner, b) * len(corner, b)) / (len(a, corner) + len(corner, b));
        if (support(a, b) > 0.55 && score * Math.sqrt(l / short) > bestScore) {
          bestScore = score * Math.sqrt(l / short);
          best = [a, b];
        }
      }
    if (!best) {
      out.push(corner);
      return;
    }
    // Rounded break: let the middle of the cut move out to the visible edge.
    const [a, b] = best, l = len(a, b), m = mix(a, b, 0.5), n = { x: (corner.x - m.x) / (len(corner, m) || 1), y: (corner.y - m.y) / (len(corner, m) || 1) };
    let bend: Pt | null = null, bendScore = support(a, b) + 0.12;
    for (let d = 0.04; d <= 0.3; d += 0.02) {
      const c = { x: m.x + n.x * l * d, y: m.y + n.y * l * d };
      const v = (support(a, c) + support(c, b)) / 2;
      if (v > bendScore) { bendScore = v; bend = c; }
    }
    out.push(a, ...(bend ? [bend] : []), b);
  });
  return out.map((p) => ({ x: p.x / W, y: p.y / H }));
}

/** Upright rectangle around some points of the photo. */
export const boxQuad = (pts: Pt[]): Quad => {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  return { tl: { x: l, y: t }, tr: { x: r, y: t }, br: { x: r, y: b }, bl: { x: l, y: b } };
};
export const isUpright = (q: Quad) =>
  [q.tl.x - q.bl.x, q.tr.x - q.br.x, q.tl.y - q.tr.y, q.bl.y - q.br.y].every((d) => Math.abs(d) < 1e-6);

/** The four points as corners, when they are in the order tl, tr, br, bl. */
export function markedCorners(pts: Pt[]): Quad | null {
  if (pts.length !== 4) return null;
  const [tl, tr, br, bl] = pts;
  return tl.x < tr.x && bl.x < br.x && tl.y < bl.y && tr.y < br.y ? { tl, tr, br, bl } : null;
}

/**
 * How the marked slab is taken out of the photo. Normally the photo is only
 * cropped to the box around the marks and `edge` keeps the marked shape, so a
 * slab without 90° corners stays that way. `square`: the photo was taken at an
 * angle, the four corners are pulled into a rectangle.
 */
export function frameSlab(quad: Quad, outline: Pt[] | null, square: boolean): { frame: Quad; edge: Pt[] | null } {
  if (square) return { frame: quad, edge: outline };
  const edge = outline ?? [quad.tl, quad.tr, quad.br, quad.bl];
  return { frame: boxQuad(edge), edge: !outline && isUpright(quad) ? null : edge };
}
