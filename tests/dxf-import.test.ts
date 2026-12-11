import { describe, expect, it } from "vitest";
import { importDxf, readDxf } from "@/lib/dxf-import";
import { projectDxf } from "@/lib/production";
import { defaultProject } from "@/lib/model";

const dxf = (entities: string[], units?: number) =>
  [
    ...(units ? ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", String(units), "0", "ENDSEC"] : []),
    "0", "SECTION", "2", "ENTITIES", ...entities, "0", "ENDSEC", "0", "EOF",
  ].join("\n");
const lw = (layer: string, pts: number[][], closed = true, bulges: Record<number, number> = {}) => [
  "0", "LWPOLYLINE", "8", layer, "90", String(pts.length), "70", closed ? "1" : "0",
  ...pts.flatMap(([x, y], i) => ["10", String(x), "20", String(y), ...(bulges[i] ? ["42", String(bulges[i])] : [])]),
];
const line = (a: number[], b: number[]) => ["0", "LINE", "8", "0", "10", String(a[0]), "20", String(a[1]), "11", String(b[0]), "21", String(b[1])];
const circle = (x: number, y: number, r: number) => ["0", "CIRCLE", "8", "0", "10", String(x), "20", String(y), "40", String(r)];

describe("DXF import", () => {
  it("reads a rectangle with a sink cut-out and a tap hole", () => {
    const text = dxf([
      ...lw("0", [[0, 0], [2400, 0], [2400, 600], [0, 600]]),
      ...lw("0", [[1000, 100], [1500, 100], [1500, 500], [1000, 500]]),
      ...circle(1250, 550, 17.5),
    ], 4);
    const r = importDxf(text);
    expect(r.units).toBe("mm");
    expect(r.pieces).toHaveLength(1);
    const p = r.pieces[0];
    expect(p).toMatchObject({ w: 2400, h: 600 });
    expect(p.shape).toBeUndefined();
    const sink = p.openings.find((o) => o.kind === "rect")!;
    // Back edge is the top of the drawing (DXF y = 600).
    expect(sink).toMatchObject({ w: 500, h: 400, dx: 1000, dy: 100, edgeX: "left", edgeY: "back" });
    const tap = p.openings.find((o) => o.kind === "ellipse")!;
    expect(tap).toMatchObject({ w: 35, h: 35, dx: 1232.5, dy: 32.5 });
  });

  it("chains loose lines into an L-shaped piece and converts units", () => {
    const pts = [[0, 0], [300, 0], [300, 60], [60, 60], [60, 200], [0, 200]];
    const text = dxf(pts.flatMap((p, i) => line(p, pts[(i + 1) % pts.length])), 5); // cm
    const r = importDxf(text);
    expect(r.pieces).toHaveLength(1);
    expect(r.pieces[0]).toMatchObject({ w: 3000, h: 2000 });
    expect(r.pieces[0].shape?.kind).toBe("polygon");
    expect(r.open).toBe(0);
  });

  it("expands bulge arcs and lets the user override units", () => {
    // Rectangle with a half-circle end (bulge 1 = 180°).
    const text = dxf(lw("0", [[0, 0], [10, 0], [10, 4], [0, 4]], true, { 1: 1 }));
    const r = importDxf(text, { units: "in" });
    expect(r.pieces[0].w).toBeCloseTo(12 * 25.4, 0);
    expect(r.pieces[0].h).toBeCloseTo(4 * 25.4, 0);
    expect(r.pieces[0].shape?.kind).toBe("polygon");
  });

  it("reads back the studio's own DXF export, without slab or margin outlines", () => {
    const p = defaultProject();
    const r = importDxf(projectDxf(p));
    expect(readDxf(projectDxf(p)).layers).toContain("SLAB");
    expect(r.pieces).toHaveLength(p.pieces.length);
    const sizes = (xs: { w: number; h: number }[]) => xs.map((x) => [Math.round(x.w), Math.round(x.h)].sort((a, b) => a - b).join("x")).sort();
    // Pieces turned on the slab keep their size (up to rounding of turned boxes).
    const plain = p.pieces.filter((q) => !q.slabAngle && !q.rot && !q.shape);
    for (const s of sizes(plain)) expect(sizes(r.pieces)).toContain(s);
  });

  it("ignores open lines and specks", () => {
    const text = dxf([...line([0, 0], [100, 0]), ...lw("0", [[0, 0], [2, 0], [2, 2], [0, 2]])]);
    const r = importDxf(text);
    expect(r.pieces).toHaveLength(0);
    expect(r.open).toBe(1);
  });
});
