import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyPiecePose, buildPieceGeometry } from "@/lib/piece-mesh";
import { assemblyGaps, assemblyOverlaps, placeInAssembly } from "@/lib/assembly";
import type { Guide } from "@/lib/snap";
import { defaultProject, demo, type Piece, type Project } from "@/lib/model";

const base = demo().pieces[0];
const piece = (id: string, v: Partial<Piece>): Piece => ({ ...base, id, name: id, holeW: 0, holeH: 0, w: 1000, h: 600, ax: 0, ay: 0, ...v });
const project = (...pieces: Piece[]): Project => ({ ...demo(), pieces });
const L = { kind: "polygon" as const, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.5, y: 1 }, { x: 0, y: 1 }] };

describe("assembly overlap", () => {
  it("touching is fine, sitting inside each other is not", () => {
    expect(assemblyOverlaps(project(piece("a", {}), piece("b", { ax: 1000 })))).toHaveLength(0);
    expect(assemblyOverlaps(project(piece("a", {}), piece("b", { ax: 990 })))).toHaveLength(1);
    expect(assemblyOverlaps(project(piece("a", {}), piece("b", {})))).toHaveLength(1); // exactly on top of each other
    expect(assemblyOverlaps(project(piece("a", {}), piece("b", { w: 200, h: 100, ax: 300, ay: 200 })))).toHaveLength(1); // fully inside
    expect(assemblyOverlaps(project(piece("a", { w: 2000, h: 40, ay: 300 }), piece("b", { w: 40, h: 800, ax: 900 })))).toHaveLength(1); // a cross
  });
  it("a piece on top of another one does not overlap", () => {
    expect(assemblyOverlaps(project(piece("a", {}), piece("b", { az: 20 })))).toHaveLength(0);
    expect(assemblyOverlaps(project(piece("a", {}), piece("b", { az: 10 })))).toHaveLength(1);
  });
  it("uses the real shape: a piece fits in a notch and in a cut-out", () => {
    expect(assemblyOverlaps(project(piece("a", { shape: L }), piece("b", { w: 500, h: 300, ax: 500, ay: 300 })))).toHaveLength(0);
    expect(assemblyOverlaps(project(piece("a", { shape: L }), piece("b", { w: 500, h: 300, ax: 480, ay: 300 })))).toHaveLength(1);
    const sink = piece("a", { holeW: 400, holeH: 300 }); // centred: 300..700 × 150..450
    expect(assemblyOverlaps(project(sink, piece("b", { w: 380, h: 280, ax: 310, ay: 160 })))).toHaveLength(0);
    expect(assemblyOverlaps(project(sink, piece("b", { w: 480, h: 280, ax: 310, ay: 160 })))).toHaveLength(1);
  });
  it("compares tilted pieces as solids", () => {
    // A 300 mm splashback standing on a 20 mm worktop (tilted −90° it stands up from its origin).
    const up = (az: number) => project(piece("a", {}), piece("b", { h: 300, rx: -90, ay: 100, az }));
    expect(assemblyOverlaps(up(20))).toHaveLength(0);
    expect(assemblyOverlaps(up(10))).toHaveLength(1);
    expect(placeInAssembly(up(60), "b", { az: 8 })).toEqual({ az: 20 });
  });
  it("uses the same pose as the 3D view", () => {
    const p = piece("a", { rx: 35, ry: -20, rz: 110, ax: 500, ay: 700, az: 900 });
    const pr = project(p);
    const mesh = new THREE.Mesh(buildPieceGeometry(THREE, p, pr.slabs[0]));
    applyPiecePose(THREE, mesh, p);
    const seen = new THREE.Box3().setFromObject(mesh, true);
    // A thin probe just outside / inside each face of the box the 3D view shows.
    const probe = (x: number, z: number, az: number) => assemblyOverlaps(project(p, piece("b", { w: 4000, h: 4000, ax: x, ay: z, az }))).length;
    expect(probe(seen.min.x - 4001, -1500, 900)).toBe(0);
    expect(probe(-1500, -1500, seen.max.y + 1)).toBe(0);
    expect(probe(-1500, -1500, seen.max.y - 2)).toBe(1);
    expect(probe(-1500, -1500, seen.min.y - 21)).toBe(0);
    expect(probe(-1500, -1500, seen.min.y - 18)).toBe(1);
  });
  it("turned pieces are compared as turned", () => {
    // 45°: the bounding boxes overlap, the stones do not.
    expect(assemblyOverlaps(project(piece("a", { w: 500, h: 500, rz: 45, ax: 400 }), piece("b", { w: 100, h: 100 })))).toHaveLength(0);
    expect(assemblyOverlaps(project(piece("a", { w: 500, h: 500, rz: 45, ax: 400 }), piece("b", { w: 300, h: 300, ay: 200 })))).toHaveLength(1);
  });
});

describe("assembly magnet", () => {
  const pr = project(piece("a", {}), piece("b", { w: 500, h: 400, ax: 3000 }));
  it("pulls a piece flush against its neighbour and lines up the edges", () => {
    expect(placeInAssembly(pr, "b", { ax: 1022, ay: 14 }, { snap: 30, grid: 5 })).toEqual({ ax: 1000, ay: 0 });
    expect(placeInAssembly(pr, "b", { ax: 1012, ay: 188 }, { snap: 30, grid: 5 })).toEqual({ ax: 1000, ay: 200 }); // front edges level
    expect(placeInAssembly(pr, "b", { ax: -512, ay: 3 }, { snap: 30, grid: 5 })).toEqual({ ax: -500, ay: 0 }); // left side, below zero
  });
  it("leaves it alone when nothing is near, or with the magnet off", () => {
    expect(placeInAssembly(pr, "b", { ax: 1503, ay: 1202 }, { snap: 30, grid: 5 })).toEqual({ ax: 1505, ay: 1200 });
    expect(placeInAssembly(pr, "b", { ax: 1012, ay: 188 })).toEqual({ ax: 1012, ay: 188 });
  });
  it("never leaves a piece inside another one: it goes to the nearest free side", () => {
    expect(placeInAssembly(pr, "b", { ax: 900, ay: 100 })).toEqual({ ax: 1000, ay: 100 });
    expect(placeInAssembly(pr, "b", { ax: 300, ay: 500 })).toEqual({ ax: 300, ay: 600 });
    // Between two pieces that leave no room: out of both.
    const tight = project(piece("a", {}), piece("c", { ax: 1300 }), piece("b", { w: 500, h: 400, ax: 5000 }));
    const r = placeInAssembly(tight, "b", { ax: 950, ay: 50 });
    expect(assemblyOverlaps({ ...tight, pieces: tight.pieces.map((p) => (p.id === "b" ? { ...p, ...r } : p)) })).toHaveLength(0);
  });
  it("snaps and stacks in height", () => {
    const over = project(piece("a", {}), piece("b", { w: 500, h: 400, ax: 100, ay: 100, az: 400 }));
    expect(placeInAssembly(over, "b", { az: 33 }, { snap: 30, grid: 5 })).toEqual({ az: 20 });
    expect(placeInAssembly(over, "b", { az: 5 })).toEqual({ az: 20 });
  });
  it("finds a free spot from any drop position (random)", () => {
    let seed = 3;
    const rnd = (n: number) => ((seed = (seed * 16807) % 2147483647) / 2147483647) * n;
    const many = project(...Array.from({ length: 25 }, (_, i) => piece("p" + i, { w: 200 + rnd(900), h: 100 + rnd(600), ax: (i % 5) * 1200, ay: Math.floor(i / 5) * 800, rx: i % 7 === 3 ? 90 : 0 })), piece("m", { w: 700, h: 300, ax: -3000, rz: 30 }));
    for (let i = 0; i < 60; i++) {
      const r = placeInAssembly(many, "m", { ax: rnd(6000), ay: rnd(4000) }, { snap: 30, grid: 5 });
      const after = { ...many, pieces: many.pieces.map((p) => (p.id === "m" ? { ...p, ...r } : p)) };
      expect(assemblyOverlaps(after).filter((x) => x.some((p) => p.id === "m"))).toEqual([]);
    }
  });
});

describe("the example kitchen", () => {
  it("has no overlapping pieces, mitred edge included", () => {
    expect(assemblyOverlaps(defaultProject()).map((x) => x.map((p) => p.name))).toEqual([]);
  });
});

describe("45° joints", () => {
  // A worktop mitred at the front, and a 320 mm front panel standing under it, mitred at the top.
  const top = piece("a", { edges: { front: "below" }, az: 310 });
  const panel = piece("b", { h: 320, rx: -90, edges: { front: "above" }, ay: 600, az: 0 });
  it("pull together and close, also in height", () => {
    const guides: Guide[] = [];
    const to = placeInAssembly(project(top, panel), "b", { ax: 5, ay: 590, az: 0 }, { snap: 60, guides });
    expect(placeInAssembly(project(top, panel), "b", { ax: 5, ay: 590 }, { snap: 60 }).az).toBeUndefined(); // 2D: height stays
    expect(to).toEqual({ ax: 0, ay: 600, az: 10 });
    expect(assemblyOverlaps(project(top, { ...panel, ...to }))).toHaveLength(0);
    expect(guides[0].y).toEqual([330, 330]); // the sharp corner line
  });
  it("only within reach of the magnet", () => {
    expect(placeInAssembly(project(top, panel), "b", { ax: 5, ay: 500 }, { snap: 60 }).az).toBeUndefined();
  });
});

describe("assembly gaps", () => {
  it("measures the space to the nearest piece and the floor", () => {
    const gaps = assemblyGaps(project(piece("a", { az: 100 }), piece("b", { ax: 1200, az: 100 }), piece("c", { ay: 800, az: 100 }), piece("d", { ax: 1500, ay: 0, az: 100 })), "a");
    expect(gaps.map((g) => g.mm).sort((x, y) => x - y)).toEqual([100, 200, 200]);
    expect(gaps.find((g) => g.mm === 100)?.b).toEqual([500, 0, 300]); // down to the floor
  });
});
