import { describe, expect, it } from "vitest";
import { hasRoom, placeInAssembly } from "@/lib/assembly";
import { demo, type Piece, type Project } from "@/lib/model";
import { magnet, magnetReach } from "@/lib/snap";

type Pt = { x: number; y: number };
const box = (x: number, y: number, w: number, h: number): Pt[] => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const turn = (pts: Pt[], deg: number) => {
  const a = (deg * Math.PI) / 180;
  return pts.map((p) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) }));
};
const at = (pts: Pt[], dx: number, dy: number) => pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
const both = (poly: Pt[]) => ({ poly, touch: true, align: true });

describe("magnet", () => {
  it("closes the joint, keeps the saw gap and lines up the edges", () => {
    expect(magnet({ piece: box(1030, 12, 500, 400), others: [both(box(0, 0, 1000, 600))], reach: 50 })).toMatchObject({ dx: -30, dy: -12 });
    expect(magnet({ piece: box(1030, 12, 500, 400), others: [both(box(0, 0, 1000, 600))], gap: 4, reach: 50 })).toMatchObject({ dx: -26, dy: -12 });
  });
  it("shows the lines it holds on to", () => {
    const { guides } = magnet({ piece: box(1030, 12, 500, 400), others: [both(box(0, 0, 1000, 600))], reach: 50 });
    expect(guides).toHaveLength(2);
    expect(guides[0].a.y).toBeCloseTo(0); // level with the back edge, over both pieces
    expect([guides[0].a.x, guides[0].b.x].sort((a, b) => a - b)).toEqual([0, 1500]);
    expect(guides[1].a.x).toBeCloseTo(1000);
  });
  it("works for turned pieces: flush against the slanted edge", () => {
    const a = turn(box(0, 0, 1000, 600), 30), b = turn(box(1025, 10, 500, 400), 30);
    const m = magnet({ piece: b, others: [both(a)], reach: 50 });
    turn(box(1000, 0, 500, 400), 30).forEach((p, i) => {
      expect(b[i].x + m.dx).toBeCloseTo(p.x, 6);
      expect(b[i].y + m.dy).toBeCloseTo(p.y, 6);
    });
  });
  it("pulls into a notch", () => {
    const L = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 300 }, { x: 500, y: 300 }, { x: 500, y: 600 }, { x: 0, y: 600 }];
    expect(magnet({ piece: box(520, 318, 400, 250), others: [both(L)], reach: 50 })).toMatchObject({ dx: -20, dy: -18 });
  });
  it("holds a piece on the trim of a slanted slab edge, not on the box around it", () => {
    const slab = [{ x: 200, y: 0 }, { x: 3000, y: 0 }, { x: 2800, y: 1400 }, { x: 0, y: 1400 }];
    const piece = box(230, 30, 800, 600);
    const m = magnet({ piece, others: [], inside: { poly: slab, margin: 20 }, reach: 60 });
    const p = { x: 230 + m.dx, y: 30 + m.dy };
    expect(p.y).toBeCloseTo(20);
    // Top-left corner is 20 mm from the line (200,0)–(0,1400).
    expect(((p.x - 200) * 1400 + p.y * 200) / Math.hypot(1400, 200)).toBeCloseTo(20);
  });
  it("never pulls a piece onto a neighbour, it takes the next free line", () => {
    // Lining up with the back of the 40 mm strip is closest, but would cover it.
    const strip = box(20, 1048, 1800, 40), piece = box(20, 1057, 1800, 850);
    const m = magnet({ piece, others: [both(strip)], gap: 4, reach: 60, free: (dx, dy) => hasRoom(at(piece, dx, dy), [strip], 4) });
    expect(m).toMatchObject({ dx: 0, dy: 35 });
    expect(hasRoom(box(0, 0, 10, 10), [box(12, 0, 10, 10)], 4)).toBe(false);
    expect(hasRoom(box(0, 0, 10, 10), [box(14, 0, 10, 10)], 4)).toBe(true);
    expect(hasRoom(box(0, 0, 100, 100), [box(20, 20, 10, 10)], 0)).toBe(false);
    expect(hasRoom(box(0, 0, 100, 100), [box(100, 0, 100, 100)], 0)).toBe(true);
  });
  it("lets go out of reach, and reaches equally far on screen at any zoom", () => {
    expect(magnet({ piece: box(1060, 900, 500, 400), others: [both(box(0, 0, 1000, 600))], reach: 50 }).held).toHaveLength(0);
    expect(magnetReach(30, 1)).toBe(30);
    expect(magnetReach(30, 5)).toBe(70);
    expect(magnetReach(30, 50)).toBe(120);
  });
});

describe("magnet in the assembly", () => {
  const base = demo().pieces[0];
  const piece = (id: string, v: Partial<Piece>): Piece => ({ ...base, id, name: id, holeW: 0, holeH: 0, w: 1000, h: 600, ax: 0, ay: 0, ...v });
  const project = (...pieces: Piece[]): Project => ({ ...demo(), pieces });
  it("joins two pieces turned by the same angle, also when dropped on each other", () => {
    const pr = project(piece("a", { rz: 30 }), piece("b", { rz: 30, ax: 5000 }));
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
    for (const along of [1040, 960]) {
      const r = placeInAssembly(pr, "b", { ax: along * c, ay: along * s }, { snap: 60, grid: 5 });
      expect(r.ax).toBeCloseTo(1000 * c, 1);
      expect(r.ay).toBeCloseTo(1000 * s, 1);
    }
  });
  it("puts a standing splashback against the back edge", () => {
    const pr = project(piece("a", {}), piece("b", { h: 300, rx: -90, ay: 5000 }));
    const r = placeInAssembly(pr, "b", { ax: 18, ay: -34 }, { snap: 60, grid: 5 });
    expect(r.ax).toBeCloseTo(0);
    expect(Math.abs(r.ay!)).toBeLessThanOrEqual(20);
  });
});
