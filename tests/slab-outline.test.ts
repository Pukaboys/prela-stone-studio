import { describe, expect, it } from "vitest";
import { demo, findFreeSpot, issues, placeLoosePieces, removeSlab, slabArea, slabOutline, validProject, type Project } from "@/lib/model";
import { autoArrange } from "@/lib/nesting";
import { cutList, projectDxf } from "@/lib/production";
import { reportHtml } from "@/lib/print-report";
import { detectOutline, detectQuad, frameSlab, isUpright, markedCorners, quadAspect, quadToSquare, squareToQuad, type Quad } from "@/lib/perspective";

// 3200 × 2000 with the top-left corner cut off (800 × 600).
const cut = [{ x: 0.25, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 0, y: 0.3 }];
const withCut = (): Project => {
  const pr = demo();
  return { ...pr, slabs: [{ ...pr.slabs[0], outline: cut }], pieces: [{ ...pr.pieces[0], x: 20, y: 20, w: 600, h: 400 }] };
};

describe("slabs that are not a full rectangle", () => {
  it("is saved, and its real area counts", () => {
    const pr = withCut();
    expect(validProject(pr)).toBe(true);
    expect(validProject({ ...pr, slabs: [{ ...pr.slabs[0], outline: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }] }] })).toBe(false);
    expect(slabArea(pr.slabs[0])).toBeCloseTo(3200 * 2000 - (800 * 600) / 2, 3);
    expect(slabArea(demo().slabs[0])).toBe(3200 * 2000);
    expect(slabOutline({ ...pr.slabs[0], mirror: true })![0].x).toBeCloseTo(2400);
  });
  it("flags a piece in the missing corner, also with the mirrored photo", () => {
    const pr = withCut();
    expect(issues(pr).map((i) => i.text)).toEqual(["Island top: outside usable slab edge"]);
    expect(issues({ ...pr, pieces: [{ ...pr.pieces[0], x: 1000 }] })).toEqual([]);
    expect(issues({ ...pr, slabs: [{ ...pr.slabs[0], mirror: true }] })).toEqual([]);
    // Edge trim counts from the real edge too: exactly 20 mm is right, less is not.
    expect(issues({ ...pr, pieces: [{ ...pr.pieces[0], x: 20, y: 1580 }] })).toEqual([]);
    expect(issues({ ...pr, margin: 60, pieces: [{ ...pr.pieces[0], x: 20, y: 1500 }] })).toHaveLength(1);
  });
  it("new pieces and auto-arrange stay on the stone", () => {
    const pr = withCut();
    const spot = findFreeSpot({ ...pr, pieces: [] }, "s1", 600, 400)!;
    expect(issues({ ...pr, pieces: [{ ...pr.pieces[0], ...spot }] })).toEqual([]);
    const r = autoArrange({ ...pr, pieces: demo().pieces });
    expect(issues(r.project).filter((i) => i.kind === "placement" && !r.unplaced.length)).toEqual([]);
  });
  it("prints and exports the real edge", () => {
    expect(reportHtml(withCut())).toContain("M800 0L3200 0L3200 2000L0 2000L0 600Z");
    expect(cutList(withCut())[0].slabM2).toBeCloseTo(6.16, 2);
    expect(projectDxf(withCut())).toContain("SLAB");
  });
});

describe("projects without a slab", () => {
  it("are valid; their pieces wait for the first slab", () => {
    const pr = demo();
    const empty = removeSlab(pr, "s1");
    expect(empty.slabs).toEqual([]);
    expect(empty.pieces.map((p) => p.slab)).toEqual(["", "", ""]);
    expect(validProject(empty)).toBe(true);
    expect(issues(empty).map((i) => i.text)).toContain("Island top: not on a slab yet");
    expect(() => [cutList(empty), projectDxf(empty), reportHtml(empty), autoArrange(empty)]).not.toThrow();
    const back = placeLoosePieces({ ...empty, slabs: [{ ...pr.slabs[0], id: "new" }] });
    expect(back.pieces.map((p) => p.slab)).toEqual(["new", "new", "new"]);
    expect(issues(back)).toEqual([]);
    expect(placeLoosePieces(pr)).toBe(pr);
  });
});

describe("slab photos keep their proportions", () => {
  it("maps back from the photo to the slab", () => {
    const q: Quad = { tl: { x: 10, y: 20 }, tr: { x: 300, y: 5 }, br: { x: 320, y: 260 }, bl: { x: 0, y: 240 } };
    const p = quadToSquare(q)(squareToQuad(q)(0.3, 0.8));
    expect(p.x).toBeCloseTo(0.3, 6);
    expect(p.y).toBeCloseTo(0.8, 6);
  });
  it("measures the true width : height of a slab seen straight on or at an angle", () => {
    const W = 1600, H = 1200;
    const straight: Quad = { tl: { x: 200, y: 300 }, tr: { x: 1340, y: 300 }, br: { x: 1340, y: 800 }, bl: { x: 200, y: 800 } };
    expect(quadAspect(straight, W, H)).toBeCloseTo(2.28, 6);
    // A 3200 × 1400 slab through a real camera, turned 25° and tilted 15°.
    const f = 1300, a = (25 * Math.PI) / 180, b = (15 * Math.PI) / 180;
    const shot = (x: number, y: number) => {
      const X = x * Math.cos(a), Z = x * Math.sin(a), Y2 = y * Math.cos(b) - Z * Math.sin(b), Z2 = y * Math.sin(b) + Z * Math.cos(b) + 4200;
      return { x: W / 2 + (f * X) / Z2, y: H / 2 + (f * Y2) / Z2 };
    };
    const q: Quad = { tl: shot(-1600, -700), tr: shot(1600, -700), br: shot(1600, 700), bl: shot(-1600, 700) };
    expect(quadAspect(q, W, H)).toBeCloseTo(3200 / 1400, 3);
  });
});

describe("cut corners are found in the photo", () => {
  const W = 800, H = 500;
  const photo = (poly: { x: number; y: number }[]) => {
    const inside = (x: number, y: number) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (poly[i].y > y !== poly[j].y > y && x < ((poly[j].x - poly[i].x) * (y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) c = !c;
      return c;
    };
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const v = inside(x, y) ? 205 - (Math.sin((x * 2 + y * 3) / 25) > 0.95 ? 45 : 0) + rnd() * 12 : 75 + rnd() * 25;
        data.set([v, v, v, 255], (y * W + x) * 4);
      }
    return { data, width: W, height: H };
  };
  const frame: Quad = { tl: { x: 0.1, y: 0.1 }, tr: { x: 0.9, y: 0.1 }, br: { x: 0.9, y: 0.9 }, bl: { x: 0.1, y: 0.9 } };
  it("takes off a broken corner and keeps the whole ones", () => {
    const img = photo([{ x: 200, y: 50 }, { x: 720, y: 50 }, { x: 720, y: 450 }, { x: 80, y: 450 }, { x: 80, y: 140 }]);
    const o = detectOutline(img, frame);
    expect(o).toHaveLength(5);
    expect(Math.abs(o[0].x * W - 80)).toBeLessThan(15);
    expect(Math.abs(o[0].y * H - 140)).toBeLessThan(15);
    expect(Math.abs(o[1].x * W - 200)).toBeLessThan(15);
  });
  it("leaves a full rectangle alone", () => {
    const img = photo([{ x: 80, y: 50 }, { x: 720, y: 50 }, { x: 720, y: 450 }, { x: 80, y: 450 }]);
    expect(detectOutline(img, frame)).toHaveLength(4);
    expect(detectQuad(img)).not.toBeNull();
  });
});

describe("slab with straight edges but no 90° corners", () => {
  const q = { tl: { x: 0.2, y: 0.3 }, tr: { x: 0.9, y: 0.28 }, br: { x: 0.85, y: 0.9 }, bl: { x: 0.1, y: 0.9 } };
  it("keeps the marked shape instead of pulling it square", () => {
    const { frame, edge } = frameSlab(q, null, false);
    expect(isUpright(frame)).toBe(true);
    expect(frame.tl).toEqual({ x: 0.1, y: 0.28 });
    expect(frame.br).toEqual({ x: 0.9, y: 0.9 });
    expect(edge).toEqual([q.tl, q.tr, q.br, q.bl]);
    expect(markedCorners(edge!)).toEqual(q);
  });
  it("only pulls the corners to 90° when asked to", () => {
    expect(frameSlab(q, null, true)).toEqual({ frame: q, edge: null });
  });
  it("a true rectangle needs no outline", () => {
    expect(frameSlab({ tl: { x: 0, y: 0 }, tr: { x: 1, y: 0 }, br: { x: 1, y: 1 }, bl: { x: 0, y: 1 } }, null, false).edge).toBeNull();
  });
});
