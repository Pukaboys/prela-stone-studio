"use client";
/**
 * Four-corner perspective correction for slab photos taken at an angle.
 * The slab's corners are found automatically (lib/perspective.detectQuad);
 * the user can drag any corner, with a magnifier for precision, and sees a
 * live preview of the straightened slab before saving.
 *
 * Slabs are rarely true rectangles, so the slab gets exactly the shape that is
 * marked: four corners ("Straight edges") or as many points as needed
 * ("Irregular edges"). The photo is only framed, never pulled to 90° corners,
 * unless the user says it was taken at an angle. The slab's height follows the
 * photo's proportions, so nothing is stretched.
 */
import { useEffect, useRef, useState } from "react";
import { ScanSearch, RotateCcw } from "lucide-react";
import Num from "@/components/num-field";
import type { EditSettings } from "@/components/photo-editor";
import { DEFAULT_QUAD, detectOutline, detectQuad, frameSlab, isUpright, markedCorners, quadAspect, quadToSquare, squareToQuad, type Pt, type Quad } from "@/lib/perspective";

import { msg, useT } from "@/lib/i18n";
const CORNERS = ["tl", "tr", "br", "bl"] as const;
type Corner = (typeof CORNERS)[number];
const LABEL: Record<Corner, string> = { tl: msg("Back left"), tr: msg("Back right"), br: msg("Front right"), bl: msg("Front left") };

/** Enough for any broken slab; keeps the edge easy to drag. */
const MAX_POINTS = 60;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
/** What is being dragged: a frame corner, or a point of the slab's real edge. */
type Grip = Corner | number;
/** The slab as it comes out of the editor. `outline`: 0..1 of the slab. */
export type SlabFrame = { w: number; h: number; outline?: Pt[] };

/** Width ÷ height of the slab inside these corners, in a W × H photo. */
const ratioOf = (f: Quad, W: number, H: number) => {
  const px = (p: Pt) => ({ x: p.x * W, y: p.y * H });
  return quadAspect({ tl: px(f.tl), tr: px(f.tr), br: px(f.br), bl: px(f.bl) }, W, H);
};

export default function PerspectiveEditor({
  src,
  initialQuad,
  initialOutline,
  initialSquare,
  width,
  height,
  measured,
  onCancel,
  onApply,
}: {
  src: string;
  initialQuad?: Quad;
  /** Real slab edge saved earlier, 0..1 of the slab. */
  initialOutline?: Pt[];
  /** The corners were pulled to 90° on purpose (photo taken at an angle). */
  initialSquare?: boolean;
  /** Slab size in mm. */
  width: number;
  height: number;
  /** The size was measured or confirmed: do not replace it by the photo's proportions. */
  measured: boolean;
  onCancel: () => void;
  onApply: (image: HTMLImageElement, settings: EditSettings, frame: SlabFrame) => Promise<void>;
}) {
  const t = useT();
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [small, setSmall] = useState<ImageData | null>(null);
  // What was marked earlier, back on the photo. Four corners reopen as "Straight edges".
  const [start] = useState(() => {
    const pts = initialOutline && initialQuad ? initialOutline.map((p) => squareToQuad(initialQuad)(p.x, p.y)) : null;
    const corners = pts && isUpright(initialQuad!) ? markedCorners(pts) : null;
    return { quad: corners ?? initialQuad ?? null, outline: corners ? null : pts };
  });
  const [quad, setQuad] = useState<Quad | null>(start.quad);
  const [status, setStatus] = useState(msg("Loading photo…"));
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<Grip | null>(null);
  // The slab's real edge (0..1 of the photo); null = straight edges, four corners.
  const [outline, setOutline] = useState<Pt[] | null>(start.outline);
  /** Photo taken at an angle: pull the four corners to 90°. */
  const [angled, setAngled] = useState(!!initialSquare || (!!start.outline && !isUpright(initialQuad!)));
  const [w, setW] = useState(width);
  const [typedH, setTypedH] = useState(height);
  const [keepShape, setKeepShape] = useState(!measured);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  function autoDetect(data: ImageData, irregular = !!outline) {
    const r = detectQuad(data);
    if (irregular) setOutline(detectOutline(data, r?.quad ?? DEFAULT_QUAD));
    if (r) {
      setQuad(r.quad);
      setStatus(
        r.confidence > 0.6
          ? msg("Slab corners found automatically. Check them and drag any corner that is off.")
          : msg("Corners found, but the edges are faint. Please check every corner."),
      );
    } else {
      setQuad(DEFAULT_QUAD);
      setStatus(msg("Couldn't find the slab edges. Drag the four corners onto the slab corners."));
    }
  }

  // Load the photo (and a small copy for detection and the live preview).
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const data = ctx.getImageData(0, 0, c.width, c.height);
      setImage(img);
      setSmall(data);
      // A height that came from the photo keeps following it when the edge is changed.
      if (initialQuad && Math.abs((height * ratioOf(initialQuad, img.naturalWidth, img.naturalHeight)) / width - 1) < 0.02) setKeepShape(true);
      if (initialQuad) setStatus(msg("Drag any corner to adjust. Auto-detect finds the corners again."));
      else autoDetect(data);
    };
    img.onerror = () => !cancelled && setStatus(msg("The photo could not be loaded."));
    img.src = src;
    return () => {
      cancelled = true;
    };
    // initialQuad only seeds the first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Photo fitted into the stage.
  const iw = image?.naturalWidth ?? 1, ih = image?.naturalHeight ?? 1;
  const fit = Math.min((size.w - 24) / iw, (size.h - 24) / ih);
  const ox = (size.w - iw * fit) / 2, oy = (size.h - ih * fit) / 2;
  const toScreen = (p: Pt) => ({ x: ox + p.x * iw * fit, y: oy + p.y * ih * fit });
  const toNorm = (x: number, y: number) => ({
    x: Math.min(1.02, Math.max(-0.02, (x - ox) / (iw * fit))),
    y: Math.min(1.02, Math.max(-0.02, (y - oy) / (ih * fit))),
  });

  /** The part of the photo that becomes the slab, and the slab's own edge in it. */
  const framed = quad && frameSlab(quad, outline, angled);
  const frame = framed?.frame ?? null, shape = framed?.edge ?? null;
  const edge = outline ?? (quad ? CORNERS.map((k) => quad[k]) : []);
  const ratio = frame && image ? ratioOf(frame, iw, ih) : width / height;
  const photoH = Math.min(20000, Math.max(1, Math.round(w / Math.max(0.05, ratio))));
  const h = keepShape ? photoH : typedH;
  const stretched = Math.abs(h / photoH - 1);

  // Draw the stage: photo, outline, dimmed outside, magnifier while dragging.
  useEffect(() => {
    const cv = stage.current;
    if (!cv || !image || !quad || size.w < 10) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(size.h * dpr);
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.drawImage(image, ox, oy, iw * fit, ih * fit);
    const pts = edge.map(toScreen);
    ctx.fillStyle = "rgba(6,9,11,.55)";
    ctx.beginPath();
    ctx.rect(0, 0, size.w, size.h);
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill("evenodd");
    ctx.strokeStyle = "#bde96e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    if (outline && angled) {
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = "#65cbd5";
      ctx.beginPath();
      CORNERS.map((k) => toScreen(quad[k])).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (active !== null) {
      // Magnifier: 3× view around the dragged corner, in the opposite corner of the stage.
      const p = toScreen(typeof active === "number" ? edge[active] : quad[active]);
      const R = Math.min(70, size.w / 6), zoom = 3;
      const cx = p.x < size.w / 2 ? size.w - R - 12 : R + 12, cy = R + 12;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();
      const sx = ((p.x - ox) / fit) - R / (zoom * fit), sy = ((p.y - oy) / fit) - R / (zoom * fit);
      ctx.fillStyle = "#000";
      ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.drawImage(image, sx, sy, (2 * R) / (zoom * fit), (2 * R) / (zoom * fit), cx - R, cy - R, 2 * R, 2 * R);
      ctx.strokeStyle = "#bde96e";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.stroke();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, quad, outline, angled, size, active]);

  // Live preview of the straightened slab.
  useEffect(() => {
    const cv = preview.current;
    if (!cv || !small || !frame) return;
    const PW = 260, PH = Math.min(520, Math.max(40, Math.round((PW * h) / w)));
    cv.width = PW;
    cv.height = PH;
    const ctx = cv.getContext("2d")!;
    const out = ctx.createImageData(PW, PH);
    const W = small.width, H = small.height;
    const map = squareToQuad({
      tl: { x: frame.tl.x * W, y: frame.tl.y * H }, tr: { x: frame.tr.x * W, y: frame.tr.y * H },
      br: { x: frame.br.x * W, y: frame.br.y * H }, bl: { x: frame.bl.x * W, y: frame.bl.y * H },
    });
    for (let y = 0; y < PH; y++)
      for (let x = 0; x < PW; x++) {
        const s = map((x + 0.5) / PW, (y + 0.5) / PH);
        const sx = Math.round(s.x), sy = Math.round(s.y), j = (y * PW + x) * 4;
        if (sx < 0 || sy < 0 || sx >= W || sy >= H) {
          out.data[j] = 42; out.data[j + 1] = 50; out.data[j + 2] = 54; out.data[j + 3] = 255;
          continue;
        }
        const i = (sy * W + sx) * 4;
        out.data[j] = small.data[i]; out.data[j + 1] = small.data[i + 1]; out.data[j + 2] = small.data[i + 2]; out.data[j + 3] = 255;
      }
    ctx.putImageData(out, 0, 0);
    if (shape) {
      const back = quadToSquare(frame);
      ctx.fillStyle = "rgba(12,17,20,.82)";
      ctx.beginPath();
      ctx.rect(0, 0, PW, PH);
      shape.map(back).forEach((p, i) => (i ? ctx.lineTo(p.x * PW, p.y * PH) : ctx.moveTo(p.x * PW, p.y * PH)));
      ctx.closePath();
      ctx.fill("evenodd");
    }
    // `frame` and `shape` follow from quad, outline and angled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [small, quad, outline, angled, w, h]);

  const local = (e: React.PointerEvent) => {
    const r = host.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function onDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!quad) return;
    const p = local(e);
    const nearest = (grips: [Grip, Pt][], reach: number): Grip | null => {
      let best: Grip | null = null, dist = reach;
      for (const [grip, at] of grips) {
        const c = toScreen(at), d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < dist) { dist = d; best = grip; }
      }
      return best;
    };
    const corners = CORNERS.map((k): [Grip, Pt] => [k, quad[k]]);
    let best = outline ? nearest(outline.map((q, i) => [i, q]), 22) : nearest(corners, 34); // generous for fingers
    if (outline && best === null) {
      // On the line between two points: add a point there and drag it.
      for (let i = 0; i < outline.length && best === null; i++) {
        const a = toScreen(outline[i]), b = toScreen(outline[(i + 1) % outline.length]);
        const dx = b.x - a.x, dy = b.y - a.y, u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
        if (u > 0 && u < 1 && outline.length < MAX_POINTS && Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy) < 12) {
          setOutline([...outline.slice(0, i + 1), toNorm(a.x + u * dx, a.y + u * dy), ...outline.slice(i + 1)]);
          best = i + 1;
        }
      }
      if (best === null && angled) best = nearest(corners, 34);
    }
    if (best === null) return;
    setActive(best);
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    if (active === null || !quad) return;
    const p = local(e), to = toNorm(p.x, p.y);
    if (typeof active === "number") setOutline((o) => o && o.map((q, i) => (i === active ? to : q)));
    else setQuad({ ...quad, [active]: to });
  }
  /** Double-click (or double-tap) on a point of the slab's edge removes it. */
  function onDouble(e: React.MouseEvent<HTMLDivElement>) {
    if (!outline || outline.length <= 3) return;
    const r = host.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const i = outline.findIndex((q) => { const c = toScreen(q); return Math.hypot(c.x - x, c.y - y) < 18; });
    if (i >= 0) setOutline(outline.filter((_, k) => k !== i));
  }
  function setIrregular(on: boolean) {
    if (!on) setOutline(null);
    else if (!outline && quad) {
      setOutline(small ? detectOutline(small, quad) : CORNERS.map((k) => quad[k]));
      setStatus(msg("Follow the real edge of the slab: drag the points, click on the line to add one, double-click a point to remove it."));
    }
  }

  return (
    <div className="persp">
      <div
        ref={host}
        className="persp-stage"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={() => setActive(null)}
        onPointerCancel={() => setActive(null)}
        onDoubleClick={onDouble}
      >
        <canvas ref={stage} style={{ width: size.w, height: size.h }} role="img" aria-label={t("Slab photo with the four slab corners")} />
        {outline?.map((q, i) => {
          const c = toScreen(q);
          return <span key={i} className={"persp-handle point" + (active === i ? " active" : "")} style={{ left: c.x, top: c.y }} />;
        })}
        {quad &&
          (!outline || angled) &&
          CORNERS.map((k) => {
            const c = toScreen(quad[k]);
            return (
              <span key={k} className={"persp-handle" + (outline ? " frame" : "") + (active === k ? " active" : "")} style={{ left: c.x, top: c.y }} title={t(LABEL[k])} />
            );
          })}
      </div>
      <div className="persp-side">
        <p className="persp-status" role="status">{t(status)}</p>
        <div className="persp-kind" role="radiogroup" aria-label={t("Slab shape")}>
          <button type="button" role="radio" aria-checked={!outline} disabled={busy} onClick={() => setIrregular(false)}>
            {t("Straight edges")}
          </button>
          <button type="button" role="radio" aria-checked={!!outline} disabled={busy || !quad} onClick={() => setIrregular(true)}>
            {t("Irregular edges")}
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={angled} onChange={(e) => setAngled(e.target.checked)} />
          <span>{outline ? t("Photo taken at an angle: correct it with the blue frame") : t("Photo taken at an angle: pull the corners to 90°")}</span>
        </label>
        <div className="persp-preview">
          <small>{t("Straightened slab")}</small>
          <canvas ref={preview} />
        </div>
        <div className="persp-size">
          <div className="twocol">
            <Num label={t("Width")} value={w} min={1} onChange={setW} />
            <Num label={t("Height")} value={h} min={1} onChange={(n) => { setKeepShape(false); setTypedH(n); }} />
          </div>
          <label className="check">
            <input type="checkbox" checked={keepShape} onChange={(e) => { setKeepShape(e.target.checked); setTypedH(h); }} />
            <span>{t("Height from the photo, so the slab is not stretched")}</span>
          </label>
          {!keepShape && stretched > 0.05 && (
            <p className="persp-warn">{t("This size stretches the photo by {n}%. By the photo, the height is about {h} mm.", { n: Math.round(stretched * 100), h: photoH })}</p>
          )}
        </div>
        <div className="persp-tools">
          <button type="button" disabled={!small || busy} onClick={() => small && autoDetect(small)}>
            <ScanSearch size={16} /> {t("Auto-detect corners")}
          </button>
          <button type="button" disabled={busy} onClick={() => { setQuad(DEFAULT_QUAD); setOutline(null); setStatus(msg("Drag the four corners onto the slab corners.")); }}>
            <RotateCcw size={16} /> {t("Reset")}
          </button>
        </div>
        <p className="hint">
          {outline || !angled
            ? t("The slab keeps its real shape: pieces can only be placed on the stone, not in the missing corners. Width × height is the full size, from one end to the other.")
            : t("Put each handle on a corner of the slab, even if it is hidden behind a clamp: follow the slab edges to where they meet. The outline becomes the whole slab at its measured width × height.")}
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={onCancel} disabled={busy}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={!image || !quad || busy}
            onClick={async () => {
              if (!image || !frame) return;
              setBusy(true);
              try {
                await onApply(
                  image,
                  { straighten: 0, vertical: 0, horizontal: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, quad: frame, square: angled || undefined },
                  { w, h, outline: shape?.map(quadToSquare(frame)).map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) })) },
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? t("Saving…") : t("Straighten slab")}
          </button>
        </div>
      </div>
    </div>
  );
}
