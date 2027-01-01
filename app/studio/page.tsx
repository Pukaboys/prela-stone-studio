"use client";
import { useState, useRef, useEffect } from "react";
import Assembly3D from "@/components/assembly-3d";
import Num from "@/components/num-field";
import Inspector from "@/components/studio/inspector";
import SlabCanvas, { GuideLines, slabView } from "@/components/studio/slab-canvas";
import { ChecksContent, DefectsContent, HelpContent } from "@/components/studio/dialogs";
import { DefectPainter, SlabThumb, ZoomBoard } from "@/components/studio/basics";
import {
  BUILD,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  dialogCopy,
  saveLabels,
  type DialogId,
  type DragState,
  type ProjectSummary,
  type SaveState,
} from "@/lib/studio-config";
import OpeningsEditor from "@/components/openings-editor";
import StudioGate, { type StudioUser } from "@/components/studio/gate";
import LicenceBanner from "@/components/studio/licence-banner";
import SettingsContent from "@/components/studio/settings-dialog";
import { DEFAULT_PREFS, loadPrefs, savePrefs, type Prefs } from "@/lib/preferences";
import QuotePanel from "@/components/quote-panel";
import SyncPanel from "@/components/sync-panel";
import SharePanel from "@/components/share-panel";
import { isLang, loadLang, locale, msg, useLang, useT } from "@/lib/i18n";
import ShapeThumb from "@/components/shape-thumb";
import { hasRoom, placeInAssembly, tiltedFloor } from "@/lib/assembly";
import PerspectiveEditor, { type SlabFrame } from "@/components/perspective-editor";
import EdgeCutsEditor from "@/components/edge-cuts";
import ShapeEditor from "@/components/shape-editor";
import ShapeScanner, { type ScannedShape } from "@/components/shape-scanner";
import DxfImporter from "@/components/dxf-importer";
import StockPicker from "@/components/stock-picker";
import type { StockItem } from "@/lib/office";
import type { ImportedPiece } from "@/lib/dxf-import";
import { magnet, magnetReach, type Guide } from "@/lib/snap";
import { SHAPE_LABEL, pathD, pieceOutline } from "@/lib/shapes";
import PiecesPage from "@/components/pieces-page";
import AssemblyPad, { applyDelta } from "@/components/assembly-pad";
import type { ModelFormat } from "@/lib/export-3d";
import PhotoEditor, { bakeEdit, type EditSettings } from "@/components/photo-editor";
import {
  Plus,
  Upload,
  Undo2,
  Redo2,
  Download,
  Save,
  FolderOpen,
  Settings as SettingsIcon,
  Layers,
  ClipboardList,
  ScanLine,
  Move,
  Trash2,
  Check,
  TriangleAlert,
  Maximize2,
  ArrowUpRight,
  CircleHelp,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  LayoutGrid,
  Wand2,
  FlipHorizontal2,
  Printer,
  Receipt,
  Link2,
  LogOut,
  UserRound,
  Crop,
  Box,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import {
  defaultProject,
  colors,
  footprint,
  issues,
  hasIssue,
  pieceGap,
  findFreeSpot,
  removeSlab,
  placeLoosePieces,
  outlineOnSlab,
  slabArea,
  slabOutline,
  NO_SLAB,
  placement,
  rotateOnSlab,
  slabAngleOf,
  pieceArea,
  pieceHoles,
  validProject,
  slabCrop,
  slabImageRect,
  type Project,
  type Piece,
  type Slab,
} from "@/lib/model";
/** The studio: shown once the account (website) or licence (desktop app) checks out. */
export default function Studio() {
  return <StudioGate>{(user) => <StudioApp user={user} />}</StudioGate>;
}

/** A text that follows the language on screen, for messages made before it loaded. */
function Tr({ text, vars }: { text: string; vars?: Record<string, string | number> }) {
  return <>{useT()(text, vars)}</>;
}
/** "Hearth" → "Hearth copy" → "Hearth copy 2" (not "Hearth copy copy …"). */
function copyName(name: string) {
  const m = name.match(/^(.*) copy(?: (\d+))?$/);
  const base = m ? m[1] : name,
    suffix = m ? ` copy ${Number(m[2] ?? 1) + 1}` : " copy";
  return base.slice(0, 60 - suffix.length) + suffix;
}
/** Autosave delay after the last change. */
const AUTOSAVE_MS = 3000;
const DRAFT = "jeo-studio-draft",
  LAST_PROJECT = "jeo-studio-last-project";
// Browser storage can be unavailable (private windows, blocked site data).
const recall = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const remember = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage full or blocked: the server copy still counts */
  }
};
const forget = (k: string) => {
  try {
    localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
};
const clearDraft = () => forget(DRAFT);

function StudioApp({ user }: { user: StudioUser }) {
  const lang = useLang();
  const t = useT();
  const [pr, setPr] = useState<Project>(defaultProject),
    [sid, setSid] = useState("s1"),
    [selected, setSelected] = useState("p1"),
    [view, setView] = useState("pieces"),
    [dialog, setDialog] = useState<DialogId>(""),
    // Slab photo correction: four corners (perspective) or dials + crop.
    [photoMode, setPhotoMode] = useState<"corners" | "dials">("corners"),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState<SaveState>("new"),
    [projects, setProjects] = useState<ProjectSummary[]>([]),
    [loadError, setLoadError] = useState(""),
    [zoom, setZoom] = useState(1),
    // Lines a dragged piece is snapped to.
    [guides, setGuides] = useState<{ assembly: boolean; lines: Guide[] } | null>(null),
    [showLabels, setShowLabels] = useState(true),
    [assembly3d, setAssembly3d] = useState(true);
  const replacePhoto = useRef(false);
  // Working preferences for this computer (snap, steps, new sizes, autosave).
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const setPrefs = (next: Prefs) => {
    setPrefsState(next);
    savePrefs(next);
  };
  useEffect(() => {
    // After the first render (keeps server and client markup equal).
    Promise.resolve().then(() => {
      setPrefsState(loadPrefs());
      // Every project has its own id from the start, before its first save:
      // a save or an undo can then never mix up two projects.
      setPr((p) => (p.id ? p : { ...p, id: crypto.randomUUID() }));
    });
  }, []);
  // Autosave and the unsaved-changes copy kept on this device.
  const saving = useRef(false),
    autosaveFailed = useRef(false),
    [autoSaving, setAutoSaving] = useState(false),
    [autoTick, setAutoTick] = useState(0),
    savedNow = useRef(saved);
  savedNow.current = saved;
  // Desktop limited mode (licence ended, or offline too long): view only.
  const limited = user.mode === "desktop" && user.limited;
  const blocked = (what: string) => {
    if (!limited) return false;
    toast.error(t("{what} is switched off in limited mode.", { what: t(what) }), {
      description: user.mode === "desktop" && user.reason === "offline-too-long" ? t("Connect to the internet so the app can check your licence.") : t("Renew your licence to continue."),
    });
    return true;
  };
  const past = useRef<Project[]>([]),
    future = useRef<Project[]>([]),
    // Re-render when undo/redo history changes (the stacks live in refs).
    [, historyUpdate] = useState(0),
    file = useRef<HTMLInputElement>(null),
    jsonFile = useRef<HTMLInputElement>(null),
    drag = useRef<DragState | null>(null),
    current = useRef(pr);
  current.current = pr;
  // A new project starts without a slab.
  const hasSlab = pr.slabs.length > 0;
  const slab = pr.slabs.find((s) => s.id === sid) || pr.slabs[0] || NO_SLAB,
    piece = pr.pieces.find((p) => p.id === selected),
    photoCrop = slabCrop(slab),
    slabImage = slabImageRect(slab),
    warnings = issues(pr, t),
    slabPieces = pr.pieces.filter((p) => p.slab === slab.id);
  const used = hasSlab
    ? (slabPieces.reduce((a, p) => a + pieceArea(p), 0) / slabArea(slab)) * 100
    : 0;
  const assemblyCorners = pr.pieces.flatMap((p) => {
    const tilted = tiltedFloor(pr, p);
    if (tilted) return tilted;
    const angle = ((p.rz ?? 0) * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle);
    return [
      [0, 0],
      [p.w, 0],
      [p.w, p.h],
      [0, p.h],
    ].map(([x, y]) => ({ x: p.ax + x * c - y * s, y: p.ay + x * s + y * c }));
  });
  const assemblyMinX = Math.min(0, ...assemblyCorners.map((p) => p.x)),
    assemblyMinY = Math.min(0, ...assemblyCorners.map((p) => p.y));
  const aw = Math.max(
      2200,
      Math.max(0, ...assemblyCorners.map((p) => p.x)) - assemblyMinX + 100,
    ),
    ah = Math.max(
      1500,
      Math.max(0, ...assemblyCorners.map((p) => p.y)) - assemblyMinY + 100,
    );
  // Zoomed out, the drawing area grows around the pieces instead of the picture shrinking.
  const wide = 1 / Math.min(1, zoom);
  const assemblyBox =
    (drag.current?.assembly && drag.current.box) ||
    `${assemblyMinX - 80 - ((aw + 160) * (wide - 1)) / 2} ${assemblyMinY - 80 - ((ah + 160) * (wide - 1)) / 2} ${(aw + 160) * wide} ${(ah + 160) * wide}`;
  function checkpoint() {
    past.current.push(structuredClone(current.current));
    if (past.current.length > 50) past.current.shift();
    future.current = [];
    historyUpdate((x) => x + 1);
  }
  function change(fn: (p: Project) => Project, record = true) {
    if (record) checkpoint();
    setPr((p) => fn(p));
    setSaved("dirty");
  }
  function patch(v: Partial<Piece>) {
    if (piece)
      change((p) => ({
        ...p,
        pieces: p.pieces.map((q) => (q.id === piece.id ? { ...q, ...v } : q)),
      }));
  }
  function undo(redo = false) {
    const src = redo ? future : past,
      dst = redo ? past : future;
    const p = src.current.pop();
    if (p) {
      dst.current.push(current.current);
      setPr(p);
      setSaved("dirty");
      historyUpdate((x) => x + 1);
    }
  }
  /** The server keeps at most 100 pieces per project: say so instead of a failing save later. */
  function full(adding = 1) {
    if (current.current.pieces.length + adding <= 100) return false;
    toast.error(t("A project holds at most 100 pieces."));
    return true;
  }
  function addPiece() {
    if (blocked(msg("Adding pieces")) || full()) return;
    const id = crypto.randomUUID();
    changeWithNew((p) => {
      const spot = findFreeSpot(p, slab.id, prefs.pieceW, prefs.pieceH) ?? { x: p.margin, y: p.margin };
      return {
      ...p,
      pieces: [
        ...p.pieces,
        {
          id,
          name: `${t("Piece")} ${p.pieces.length + 1}`,
          slab: slab.id,
          w: prefs.pieceW,
          h: prefs.pieceH,
          x: spot.x,
          y: spot.y,
          ax: 0,
          ay: Math.max(0, ...p.pieces.map((q) => q.ay + q.h + 20)),
          rot: false,
          holeW: 0,
          holeH: 0,
          holeEdgeX: "left",
          holeDX: 0,
          holeEdgeY: "front",
          holeDY: 0,
          color: colors[p.pieces.length % colors.length],
        },
      ],
      };
    }, id);
    setSelected(id);
  }
  /** Add one piece to the project; it also gets a free place in the assembly. */
  function changeWithNew(fn: (p: Project) => Project, id: string) {
    change((p) => {
      const next = fn(p);
      const to = placeInAssembly(next, id, {});
      return { ...next, pieces: next.pieces.map((q) => (q.id === id ? { ...q, ...to } : q)) };
    });
  }
  function duplicatePiece(source: Piece) {
    if (blocked(msg("Adding pieces")) || full()) return;
    const id = crypto.randomUUID();
    changeWithNew((p) => {
      const f = footprint(source);
      const spot = findFreeSpot(p, source.slab, f.w, f.h) ?? {
        x: source.x + 50,
        y: source.y + 50,
      };
      return {
      ...p,
      pieces: [
        ...p.pieces,
        {
          ...source,
          id,
          name: copyName(source.name),
          x: spot.x,
          y: spot.y,
          ax: source.ax + 50,
          ay: source.ay + 50,
          color: colors[p.pieces.length % colors.length],
        },
      ],
      };
    }, id);
    setSelected(id);
  }
  /**
   * Delete a slab and its defect marks. Its pieces are not lost: they move to
   * the first remaining slab, each into a free spot; without another slab
   * they wait for the next one.
   */
  function deleteSlab(target: Slab) {
    const before = current.current;
    const rest = before.slabs.filter((s) => s.id !== target.id);
    const moving = before.pieces.filter((p) => p.slab === target.id);
    const question = moving.length && !rest.length
      ? t("Delete slab “{name}”?", { name: target.name }) + "\n\n" + t("Its pieces ({n}) are kept and go onto the next slab you add.", { n: moving.length })
      : moving.length
      ? t("Delete slab “{name}”?", { name: target.name }) + "\n\n" + t("Its pieces ({n}) will move to “{to}”.", { n: moving.length, to: rest[0].name })
      : t("Delete slab “{name}”?", { name: target.name });
    if (!window.confirm(question)) return;
    change((p) => removeSlab(p, target.id));
    if (sid === target.id) setSid(rest[0]?.id ?? "");
    if (dialog === "slab" || dialog === "photo") setDialog("");
    toast(t("Deleted slab “{name}”", { name: target.name }), {
      description: moving.length && rest.length ? t("Pieces moved to “{to}”: {n}", { n: moving.length, to: rest[0].name }) : undefined,
      action: { label: t("Undo"), onClick: () => undo() },
    });
  }
  /** Add each scanned shape as a free-form piece in the first free spot. */
  function addScannedPieces(shapes: ScannedShape[]) {
    if (blocked(msg("Adding pieces"))) return;
    if (!shapes.length || full(shapes.length)) return;
    let firstId = "";
    change((p) => {
      let next = p;
      shapes.forEach((sh, n) => {
        const id = crypto.randomUUID();
        if (!n) firstId = id;
        const spot = findFreeSpot(next, slab.id, sh.w, sh.h) ?? { x: next.margin, y: next.margin };
        next = {
          ...next,
          pieces: [
            ...next.pieces,
            {
              id,
              name: t("Scanned {n}", { n: next.pieces.length + 1 }),
              slab: slab.id,
              w: sh.w,
              h: sh.h,
              ...spot,
              ax: 0,
              ay: Math.max(0, ...next.pieces.map((q) => q.ay + q.h + 20)),
              rot: false,
              holeW: 0,
              holeH: 0,
              color: colors[next.pieces.length % colors.length],
              shape: { kind: "polygon", points: sh.points },
            },
          ],
        };
      });
      return next;
    });
    if (firstId) setSelected(firstId);
    setDialog("");
    toast.success(t("Scanned pieces added: {n}", { n: shapes.length }));
  }
  /**
   * Add a slab or remnant from the stock: its photo, size and thickness, and
   * mark it reserved for this project.
   */
  async function addStockSlab(item: StockItem) {
    if (blocked(msg("Adding slabs"))) return;
    setBusy(true);
    try {
      // Fit the photo to the slab's proportions (centre crop), as for uploads.
      const img = new Image();
      await new Promise<void>((ok, fail) => {
        img.onload = () => ok();
        img.onerror = () => fail(Error(msg("The stock photo could not load.")));
        img.src = item.image;
      });
      const photoWidth = img.naturalWidth, photoHeight = img.naturalHeight;
      const sourceAspect = photoWidth / photoHeight, targetAspect = item.w / item.h;
      const crop = sourceAspect > targetAspect
        ? { x: (1 - targetAspect / sourceAspect) / 2, y: 0, w: targetAspect / sourceAspect, h: 1 }
        : { x: 0, y: (1 - sourceAspect / targetAspect) / 2, w: 1, h: sourceAspect / targetAspect };
      const id = crypto.randomUUID();
      const name = `${item.kind === "remnant" ? t("Remnant") + " · " : ""}${item.material}${item.ref ? " #" + item.ref : ""}`.slice(0, 120);
      change((p) => placeLoosePieces({
        ...p,
        slabs: [...p.slabs, { id, name, w: item.w, h: item.h, thickness: item.thickness, image: item.image, photoWidth, photoHeight, crop, stockId: item.id }],
      }));
      setSid(id);
      setDialog("");
      const r = await fetch("/api/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...item, status: "reserved", projectId: current.current.id || item.projectId }),
      });
      toast.success(t("Added “{name}”", { name }), { description: r.ok ? t("Marked as reserved in the stock.") : t("Could not mark it reserved in the stock.") });
    } catch (e) {
      toast.error(t(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }
  /** Add pieces read from a DXF drawing, each in the first free spot of the current slab. */
  function addImportedPieces(found: ImportedPiece[]) {
    if (blocked(msg("Adding pieces"))) return;
    const room = 100 - current.current.pieces.length;
    if (room <= 0) {
      toast.error(t("A project holds at most 100 pieces."));
      return;
    }
    const list = found.slice(0, room);
    let firstId = "";
    change((p) => {
      let next = p;
      list.forEach((f, n) => {
        const id = crypto.randomUUID();
        if (!n) firstId = id;
        const spot = findFreeSpot(next, slab.id, f.w, f.h) ?? { x: next.margin, y: next.margin };
        const piece: Piece = {
          id,
          name: f.name,
          slab: slab.id,
          w: f.w,
          h: f.h,
          ...spot,
          ax: 0,
          ay: Math.max(0, ...next.pieces.map((q) => q.ay + q.h + 20)),
          rot: false,
          holeW: 0,
          holeH: 0,
          color: colors[next.pieces.length % colors.length],
          ...(f.shape ? { shape: f.shape } : {}),
          ...(f.openings.length ? { openings: f.openings } : {}),
        };
        next = { ...next, pieces: [...next.pieces, piece] };
      });
      return next;
    });
    if (firstId) setSelected(firstId);
    setDialog("");
    toast.success(t("Pieces added from DXF: {n}", { n: list.length }), {
      description: list.length < found.length ? t("{n} left out: a project holds at most 100 pieces.", { n: found.length - list.length }) : t("Use Auto-arrange on the slab layout to place them."),
    });
  }
  /** Automatic layout; `onlyProblems` keeps well-placed pieces where they are. */
  async function arrange(onlyProblems: boolean) {
    const { autoArrange } = await import("@/lib/nesting");
    const r = autoArrange(current.current, { onlyProblems });
    if (!r.placed && !r.unplaced.length) return;
    change(() => r.project);
    const left = issues(r.project).filter((i) => i.kind === "placement").length;
    const text = t("Pieces placed: {n}", { n: r.placed }) + (r.unplaced.length ? "; " + t("no room for {names}", { names: r.unplaced.join(", ") }) : "");
    if (r.unplaced.length || left) toast.warning(text, { description: left ? t("Placement issues left: {n}. Add a slab or resize pieces.", { n: left }) : undefined, action: { label: t("Undo"), onClick: () => undo() } });
    else toast.success(text, { action: { label: t("Undo"), onClick: () => undo() } });
  }
  /** Patch any piece by id (the inspector's `patch` only edits the selection). */
  function patchPiece(id: string, values: Partial<Piece>, record = true) {
    change(
      (p) => ({ ...p, pieces: p.pieces.map((q) => (q.id === id ? { ...q, ...values } : q)) }),
      record,
    );
  }
  /** Move a piece to another slab, into its first free spot. */
  function moveToSlab(target: Piece, slabId: string) {
    const f = footprint(target);
    const spot = findFreeSpot(current.current, slabId, f.w, f.h, target.id) ?? {
      x: current.current.margin,
      y: current.current.margin,
    };
    patchPiece(target.id, { slab: slabId, ...spot });
    setSelected(target.id);
    setSid(slabId);
  }
  function deletePiece(target: Piece) {
    change((p) => ({
      ...p,
      pieces: p.pieces.filter((q) => q.id !== target.id),
    }));
    setSelected("");
    toast(t("Deleted “{name}”", { name: target.name }), {
      action: { label: t("Undo"), onClick: () => undo() },
    });
  }
  /** Save to this copy's project store; returns the project id, or null on failure. */
  async function save(): Promise<string | null> {
    if (blocked(msg("Saving"))) return null;
    return persist(false);
  }
  /**
   * Write the project to the store. quiet = autosave: no busy state and no
   * "saved" toast; a failure is reported once (the draft copy on this device
   * keeps the changes meanwhile).
   */
  async function persist(quiet: boolean): Promise<string | null> {
    if (saving.current) {
      if (quiet) return null; // the autosave timer tries again after the running save
      while (saving.current) await new Promise((r) => setTimeout(r, 100));
    }
    saving.current = true;
    if (quiet) setAutoSaving(true);
    else setBusy(true);
    const snapshot = current.current;
    // Another project may be opened while this one is still being saved.
    const stillOpen = () => current.current.id === snapshot.id;
    try {
      const r = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(snapshot),
      });
      if (!r.ok) throw Error(await r.text());
      const { id } = (await r.json()) as { id: string };
      if (stillOpen()) {
        const clean = current.current === snapshot;
        setSaved(clean ? "saved" : "dirty");
        if (clean) clearDraft();
        remember(LAST_PROJECT, id);
      }
      autosaveFailed.current = false;
      if (!quiet) toast.success(t("Project saved"));
      return id;
    } catch (e) {
      const message = t(e instanceof Error ? e.message : String(e));
      if (!quiet) toast.error(message);
      else if (stillOpen() && !autosaveFailed.current) {
        autosaveFailed.current = true;
        toast.error(t("Autosave failed"), { description: `${message} ${t("Your changes are kept on this device; press Save project to try again.")}` });
      }
      return null;
    } finally {
      saving.current = false;
      if (quiet) setAutoSaving(false);
      else setBusy(false);
      setAutoTick((t) => t + 1);
    }
  }
  /** An empty project: no slab and no pieces, with your prices and cutting rules. */
  function startProject(name: string) {
    if (saved === "dirty" && !confirm(t("Discard unsaved changes and start a new project?"))) return;
    checkpoint();
    const p = defaultProject();
    p.id = crypto.randomUUID();
    p.name = name.trim() || t("Untitled project");
    p.slabs = [];
    p.pieces = [];
    p.defects = [];
    // Cutting rules chosen in Settings → "Use for new projects".
    const { kerf, margin, ...cut } = prefs.newProject;
    Object.assign(p, { kerf, margin, cut });
    setPr(p);
    setSid("");
    setSelected("");
    setView("pieces");
    // A named project is meant to be kept: autosave stores it.
    setSaved(name.trim() && !limited ? "dirty" : "new");
    setDialog("");
  }
  async function openProjects() {
    setDialog("projects");
    setLoadError("");
    setProjects([]);
    try {
      const r = await fetch("/api/projects");
      if (!r.ok) throw Error(await r.text());
      setProjects(await r.json());
    } catch (e) {
      setLoadError(String(e));
    }
  }
  async function load(id: string) {
    if (
      saved === "dirty" &&
      !window.confirm(t("Open this project and discard unsaved changes?"))
    )
      return;
    try {
      // A running save of this same project must land first, or an older copy opens.
      while (saving.current) await new Promise((r) => setTimeout(r, 100));
      const r = await fetch("/api/projects?id=" + id);
      if (!r.ok) throw Error(await r.text());
      const p = await r.json();
      if (!validProject(p)) throw Error(msg("This project could not be read."));
      checkpoint();
      setPr(p);
      setSid(p.slabs[0]?.id ?? "");
      setSelected(p.pieces[0]?.id || "");
      setSaved("saved");
      clearDraft();
      remember(LAST_PROJECT, p.id);
      setDialog("");
    } catch (e) {
      toast.error(String(e));
    }
  }
  async function upload(f?: File) {
    if (!f || blocked(msg("Adding slab photos"))) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
      toast.error(t("Choose JPG, PNG, or WebP. For iPhone photos, export as JPG."),
      );
      return;
    }
    if (f.size > 25000000) {
      toast.error(t("Choose an image under 25 MB."));
      return;
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(f);
      const photoWidth = bitmap.width,
        photoHeight = bitmap.height;
      const scale = Math.min(1, 2400 / Math.max(photoWidth, photoHeight));
      const c = document.createElement("canvas");
      c.width = photoWidth * scale;
      c.height = photoHeight * scale;
      c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height);
      bitmap.close();
      const blob = await new Promise<Blob>((resolve, reject) =>
        c.toBlob(
          (b) => (b ? resolve(b) : reject(Error(msg("Could not process image")))),
          "image/jpeg",
          0.92,
        ),
      );
      const r = await fetch("/api/images", {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: blob,
      });
      if (!r.ok) throw Error(await r.text());
      const { url } = (await r.json()) as { url: string },
        id = crypto.randomUUID();
      const replacement = replacePhoto.current;
      const targetId = replacement ? sid : id;
      const targetW = replacement ? slab.w : 3200;
      const targetH = replacement ? slab.h : 2000;
      const sourceAspect = photoWidth / photoHeight;
      const targetAspect = targetW / targetH;
      const crop = sourceAspect > targetAspect
        ? { x: (1 - targetAspect / sourceAspect) / 2, y: 0, w: targetAspect / sourceAspect, h: 1 }
        : { x: 0, y: (1 - sourceAspect / targetAspect) / 2, w: 1, h: sourceAspect / targetAspect };
      change((p) => {
        const next = {
          id: targetId,
          name: f.name.replace(/\.[^.]+$/, ""),
          w: targetW,
          h: targetH,
          thickness: replacement ? slab.thickness : prefs.slabThickness,
          image: url,
          photoWidth,
          photoHeight,
          crop,
          // A new photo invalidates any corner calibration or adjustments
          // made for the previous one.
          calibration: undefined,
          adjustments: undefined,
          edit: undefined,
          outline: undefined,
        };
        return placeLoosePieces({ ...p, slabs: replacement ? p.slabs.map((s) => s.id === sid ? { ...s, ...next } : s) : [...p.slabs, next] });
      });
      replacePhoto.current = false;
      setSid(targetId);
      setPhotoMode("corners");
      setDialog("photo");
      // The photo dialog opens now: keep the message clear of its buttons (bottom right).
      toast.success(t("Photo uploaded. Check the slab corners, then confirm its dimensions."), { position: "top-center" });
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }
  /** Bake the editor settings into a corrected photo and use it for the slab. */
  async function applyPhotoEdit(image: HTMLImageElement, settings: EditSettings, frame?: SlabFrame) {
    const target = { ...slab, ...(frame ? { w: frame.w, h: frame.h } : {}) };
    const source = target.edit?.source ?? target.image;
    try {
      const baked = await bakeEdit(image, settings, target.w / target.h);
      const r = await fetch("/api/images", {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: baked.blob,
      });
      if (!r.ok) throw Error(await r.text());
      const { url } = (await r.json()) as { url: string };
      change((p) => ({
        ...p,
        slabs: p.slabs.map((s) =>
          s.id === target.id
            ? {
                ...s,
                w: target.w,
                h: target.h,
                outline: frame?.outline,
                image: url,
                photoWidth: baked.width,
                photoHeight: baked.height,
                crop: { x: 0, y: 0, w: 1, h: 1 },
                calibration: undefined,
                adjustments: undefined,
                edit: { source, ...settings },
              }
            : s,
        ),
      }));
      setDialog("slab");
      toast.success(t("Slab photo straightened and framed."), { position: "top-center" });
    } catch (e) {
      toast.error(String(e));
    }
  }
  function point(e: React.PointerEvent<SVGElement>) {
    const svg =
      e.currentTarget.ownerSVGElement || (e.currentTarget as SVGSVGElement);
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.getScreenCTM()!.inverse(),
    );
    return { x: q.x, y: q.y };
  }
  function start(
    e: React.PointerEvent<SVGElement>,
    p: Piece,
    assembly = false,
  ) {
    e.preventDefault();
    e.stopPropagation();
    setSelected(p.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    const q = point(e);
    drag.current = {
      id: p.id,
      assembly,
      start: q,
      x: assembly ? p.ax : p.x,
      y: assembly ? p.ay : p.y,
      recorded: false,
      box: assembly ? assemblyBox : undefined,
    };
  }
  /** Saving a PDF in the desktop app failed (the website prints instead). */
  const pdfFailed = (e: unknown) => {
    console.error(e);
    toast.error(t("Could not save the PDF."));
  };
  /** Assembly: the final place of a piece, next to its neighbours and never inside them. */
  function settle(id: string, to: Partial<Piece>, hold: boolean, mmPerPixel = 0, project = current.current) {
    const lines: Guide[] = [];
    const place = placeInAssembly(project, id, to, hold ? { snap: prefs.snap ? magnetReach(prefs.snapDistance, mmPerPixel) : 0, grid: prefs.grid, guides: lines } : {});
    if (hold) setGuides(lines.length ? { assembly: true, lines } : null);
    return place;
  }
  function endDrag() {
    const d = drag.current;
    drag.current = null;
    setGuides(null);
    if (d?.assembly) historyUpdate((x) => x + 1); // the drawing area may change again
    // Dropped outside the visible part of the slab layout: zoom out so it stays in sight.
    if (d && !d.assembly && d.recorded && zoom <= 1) setZoom((z) => Math.min(z, fitZoom()));
  }
  /** Largest zoom (up to 100%) that shows the slab and all its pieces. */
  function fitZoom() {
    let z = 1;
    const full = slabView(slab, 1);
    for (const p of current.current.pieces) {
      if (p.slab !== slab.id) continue;
      const f = footprint(p);
      const reachX = Math.max(Math.abs(p.x - slab.w / 2), Math.abs(p.x + f.w - slab.w / 2)) + 40,
        reachY = Math.max(Math.abs(p.y - slab.h / 2), Math.abs(p.y + f.h - slab.h / 2)) + 40;
      z = Math.min(z, full.w / 2 / reachX, full.h / 2 / reachY);
    }
    return Math.max(ZOOM_MIN, Math.floor(z * 100) / 100);
  }
  /**
   * Magnetic snap on the slab: against the edge trim (also of a slanted or
   * broken edge), or next to a neighbour with exactly `pieceGap` mm of space
   * (4 mm, or the saw thickness if larger), and in line with its edges. A
   * free direction follows the grid.
   */
  function snapPosition(project: Project, moving: Piece, x: number, y: number, hold: boolean, mmPerPixel: number) {
    const slab = project.slabs.find((s) => s.id === moving.slab);
    const grid = (v: number) => Math.round(v / prefs.grid) * prefs.grid;
    const free = { x: grid(x), y: grid(y), lines: [] as Guide[] };
    if (!slab) return free;
    const f = footprint(moving);
    // Pieces may wait anywhere around the slab, as far as the view zooms out.
    x = Math.min(slab.w * 2.4 - f.w, Math.max(-slab.w * 1.4, x));
    y = Math.min(slab.h * 2.4 - f.h, Math.max(-slab.h * 1.4, y));
    if (!prefs.snap || !hold) return { ...free, x: grid(x), y: grid(y) };
    const outline = outlineOnSlab({ ...moving, x, y }), gap = pieceGap(project);
    const others = project.pieces.filter((o) => o.id !== moving.id && o.slab === moving.slab).map((o) => outlineOnSlab(o));
    const m = magnet({
      piece: outline,
      others: others.map((poly) => ({ poly, touch: true, align: true })),
      gap,
      // Never pull a piece onto another one or closer than the saw needs.
      free: (dx, dy) => hasRoom(outline.map((q) => ({ x: q.x + dx, y: q.y + dy })), others, gap),
      inside: {
        poly: slabOutline(slab) ?? [{ x: 0, y: 0 }, { x: slab.w, y: 0 }, { x: slab.w, y: slab.h }, { x: 0, y: slab.h }],
        margin: project.margin,
      },
      reach: magnetReach(prefs.snapDistance, mmPerPixel),
    });
    const along = m.held.length === 1 ? m.held[0] : null;
    const tidy = (v: number) => Math.round(v * 100) / 100;
    return {
      x: !m.held.length || (along && Math.abs(along.x) < 1e-9) ? grid(x) : tidy(x + m.dx),
      y: !m.held.length || (along && Math.abs(along.y) < 1e-9) ? grid(y) : tidy(y + m.dy),
      lines: m.guides,
    };
  }
  function move(e: React.PointerEvent<SVGElement>) {
    if (!drag.current) return;
    const d = drag.current,
      q = point(e);
    const rawX = d.x + q.x - d.start.x,
      rawY = d.y + q.y - d.start.y;
    const svg = e.currentTarget.ownerSVGElement ?? (e.currentTarget as SVGSVGElement),
      mmPerPixel = 1 / (svg.getScreenCTM()?.a || 1);
    let x = rawX,
      y = rawY;
    if (d.assembly) {
      const to = settle(d.id, { ax: rawX, ay: rawY }, !e.altKey, mmPerPixel);
      if (e.altKey) setGuides(null);
      x = to.ax ?? rawX;
      y = to.ay ?? rawY;
    } else {
      const moving = current.current.pieces.find((p) => p.id === d.id);
      if (moving) {
        const snapped = snapPosition(current.current, moving, rawX, rawY, !e.altKey, mmPerPixel);
        setGuides(snapped.lines.length ? { assembly: false, lines: snapped.lines } : null);
        x = snapped.x;
        y = snapped.y;
      }
    }
    if (x === d.x && y === d.y && !d.recorded) return;
    if (!d.recorded) {
      checkpoint();
      d.recorded = true;
    }
    change(
      (p) => ({
        ...p,
        pieces: p.pieces.map((a) =>
          a.id === d.id
            ? { ...a, ...(d.assembly ? { ax: x, ay: y } : { x, y }) }
            : a,
        ),
      }),
      false,
    );
  }
  function keys(
    e: React.KeyboardEvent<SVGGElement>,
    p: Piece,
    assembly = false,
  ) {
    const v: Record<string, number[]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (!v[e.key]) return;
    e.preventDefault();
    const step = e.shiftKey ? prefs.nudge * 10 : prefs.nudge;
    const [dx, dy] = v[e.key];
    change((a) => ({
      ...a,
      pieces: a.pieces.map((q) =>
        q.id === p.id
          ? {
              ...q,
              ...(assembly
                ? settle(q.id, { ax: q.ax + dx * step, ay: q.ay + dy * step }, false, 0, a)
                : {
                    x: Math.max(-20000, Math.min(50000, q.x + dx * step)),
                    y: Math.max(-20000, Math.min(50000, q.y + dy * step)),
                  }),
            }
          : q,
      ),
    }));
  }
  function download(data: Blob, name: string) {
    if (blocked(msg("Downloading"))) return;
    const u = URL.createObjectURL(data),
      a = document.createElement("a");
    a.href = u;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  const fileBase = () =>
    (pr.name || "jeo-assembly")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "jeo-assembly";
  /** Backup file with the slab photos embedded, so it opens in any copy of the studio. */
  async function exportBackup() {
    if (blocked(msg("Downloading"))) return;
    const id = toast.loading(t("Preparing backup with slab photos…"));
    try {
      const { createBackup } = await import("@/lib/backup");
      const blob = await createBackup(current.current);
      download(blob, `${fileBase()}-backup.json`);
      toast.success(t("Backup downloaded ({mb} MB, photos included)", { mb: (blob.size / 1e6).toFixed(1) }), { id });
    } catch (e) {
      toast.error(t(e instanceof Error ? e.message : String(e)), { id });
    }
  }
  async function exportModel(format: ModelFormat) {
    if (blocked(msg("Downloading"))) return;
    const id = toast.loading(t("Preparing 3D model (.{format})…", { format }));
    try {
      const { exportAssembly } = await import("@/lib/export-3d");
      const blob = await exportAssembly(current.current, format);
      download(blob, `${fileBase()}.${format}`);
      toast.success(t("3D model downloaded (.{format}, {mb} MB)", { format, mb: (blob.size / 1e6).toFixed(1) }), { id });
    } catch (e) {
      toast.error(t(e instanceof Error ? e.message : String(e)), { id });
    }
  }
  async function exportSvg() {
    if (blocked(msg("Downloading"))) return;
    try {
      const root = document.getElementById(
        "assembly-svg",
      ) as unknown as SVGSVGElement;
      if (!root) throw Error(msg("Show the assembly preview first."));
      const copy = root.cloneNode(true) as SVGSVGElement;
      copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      copy.setAttribute("width", "1800");
      copy.setAttribute("height", String(Math.round((1800 * ah) / aw)));
      const embedded = new Map<string, Promise<string>>();
      const embed = async (href: string) => {
        const response = await fetch(href);
        if (!response.ok) throw Error(msg("Could not include a slab image."));
        const b = await response.blob();
        return new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(Error(msg("Could not include a slab image.")));
          r.readAsDataURL(b);
        });
      };
      for (const el of Array.from(copy.querySelectorAll("image"))) {
        const href = el.getAttribute("href")!;
        if (!embedded.has(href)) embedded.set(href, embed(href));
        el.setAttribute("href", await embedded.get(href)!);
      }
      download(
        new Blob([new XMLSerializer().serializeToString(copy)], {
          type: "image/svg+xml",
        }),
        "jeo-assembly.svg",
      );
    } catch (e) {
      toast.error(String(e));
    }
  }
  // Scroll over a piece on the slab to rotate it (5°, Shift 1°, Ctrl/⌘ 15°).
  // A burst of wheel steps is one undo step.
  const slabSvg = useRef<SVGSVGElement>(null);
  const lastWheel = useRef(0);
  const wheelRotate = useRef<(id: string, e: WheelEvent) => void>(() => {});
  wheelRotate.current = (id, e) => {
    const p = current.current.pieces.find((q) => q.id === id);
    const delta = Math.sign(e.deltaY || e.deltaX);
    if (!p || !delta) return;
    const step = e.shiftKey ? 1 : e.ctrlKey || e.metaKey ? 15 : prefs.rotateStep;
    const angle = Math.round((slabAngleOf(p) + delta * step) / step) * step;
    const now = Date.now();
    if (now - lastWheel.current > 700) checkpoint();
    lastWheel.current = now;
    change((pr) => ({ ...pr, pieces: pr.pieces.map((q) => (q.id === id ? { ...q, ...rotateOnSlab(q, angle) } : q)) }), false);
    if (selected !== id) {
      setSelected(id);
      setSid(p.slab);
    }
  };
  useEffect(() => {
    const svg = slabSvg.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      const g = (e.target as Element | null)?.closest?.("[data-piece]");
      if (!g) return; // not over a piece: scroll the page as usual
      e.preventDefault();
      wheelRotate.current(g.getAttribute("data-piece")!, e);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [view]);
  const shortcut = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcut.current = (e) => {
    const mod = e.ctrlKey || e.metaKey,
      key = e.key.toLowerCase();
    if (mod && key === "s") {
      e.preventDefault();
      if (!busy) save();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (dialog || target?.closest("input, textarea, select, [contenteditable='true']")) return;
    if (mod && key === "z") {
      e.preventDefault();
      undo(e.shiftKey);
    } else if (mod && key === "y") {
      e.preventDefault();
      undo(true);
    } else if (mod && key === "d" && piece) {
      e.preventDefault();
      duplicatePiece(piece);
    } else if ((e.key === "Delete" || e.key === "Backspace") && piece && !mod) {
      e.preventDefault();
      deletePiece(piece);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcut.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Autosave: a few seconds after the last change (not in limited mode).
  useEffect(() => {
    if (saved !== "dirty" || limited || !prefs.autosave) return;
    const t = setTimeout(() => void persist(true), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [pr, saved, limited, autoTick, prefs.autosave]);
  // Keep a copy of unsaved changes on this device (crash, closed window, lost connection).
  useEffect(() => {
    if (saved !== "dirty") return;
    const t = setTimeout(() => remember(DRAFT, JSON.stringify({ at: new Date().toISOString(), project: pr })), 600);
    return () => clearTimeout(t);
  }, [pr, saved]);
  // On start: offer unsaved changes from last time, otherwise reopen the last project.
  useEffect(() => {
    let draft: { at: string; project: Project } | null = null;
    try {
      draft = JSON.parse(recall(DRAFT) ?? "null");
    } catch {
      draft = null;
    }
    if (draft && validProject(draft.project)) {
      const d = draft;
      // Shown at start-up, before the chosen language may have loaded: these
      // parts translate themselves once it has (a plain t() would stay English).
      toast(<Tr text={msg("Unsaved changes found")} />, {
        description: <Tr text={msg("“{name}” from {date} was not saved.")} vars={{ name: d.project.name, date: new Date(d.at).toLocaleString() }} />,
        duration: Infinity,
        action: {
          label: <Tr text={msg("Restore")} />,
          onClick: () => {
            setPr({ ...d.project, id: d.project.id || crypto.randomUUID() });
            setSid(d.project.slabs[0]?.id ?? "");
            setSelected(d.project.pieces[0]?.id || "");
            setSaved("dirty");
          },
        },
        cancel: { label: <Tr text={msg("Discard")} />, onClick: () => clearDraft() },
      });
      return;
    }
    const last = loadPrefs().reopenLast ? recall(LAST_PROJECT) : null;
    if (!last) return;
    fetch("/api/projects?id=" + encodeURIComponent(last))
      .then(async (r) => {
        if (!r.ok) throw Error();
        const p = await r.json();
        if (!validProject(p)) throw Error();
        if (savedNow.current !== "new") return; // something was changed meanwhile
        setPr(p);
        setSid(p.slabs[0]?.id ?? "");
        setSelected(p.pieces[0]?.id || "");
        setSaved("saved");
      })
      .catch(() => forget(LAST_PROJECT));
  }, []);
  useEffect(() => {
    if (saved !== "dirty") return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saved]);
  useEffect(() => {
    // Optional WebMCP hook (browsers/agents that expose document.modelContext).
    type ModelContext = { registerTool?: (tool: unknown, options: { signal: AbortSignal }) => unknown };
    const ctx = (document as Document & { modelContext?: ModelContext }).modelContext;
    if (!ctx?.registerTool) return;
    const lifecycle = new AbortController();
    Promise.resolve(
      ctx.registerTool!(
        {
          name: "get_slab_layout",
          description: t("Read current slab dimensions, pieces, and placement warnings."),
          inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
          },
          annotations: { readOnlyHint: true },
          execute: (input: unknown) => {
            if (
              !input ||
              typeof input !== "object" ||
              Object.keys(input).length
            )
              throw Error("Expected an empty object.");
            return { ...current.current, warnings: issues(current.current) };
          },
        },
        { signal: lifecycle.signal },
      ),
    ).catch(() => {});
    return () => lifecycle.abort();
  }, []);
  return (
    <main className="studio">
      <Toaster theme="dark" position="bottom-right" />
      <header className="topbar">
        <div className="brand">
          <span className="brandmark">
            <ScanLine size={23} />
          </span>
          <div>
            <b>
              JEO<span> {t("STONE STUDIO")}</span>
            </b>
            <small>{t("Slab planning & vein matching")}</small>
          </div>
        </div>
        <div className="topproject">
          <input
            aria-label={t("Project name")}
            title={t("Project name")}
            value={pr.name}
            onChange={(e) => change((p) => ({ ...p, name: e.target.value.slice(0, 150) }))}
          />
          <span className={"save-status " + saved} role="status">
            {autoSaving ? t("Saving…") : t(saveLabels[saved])}
          </span>
          <button className="quiet help-link" title={t("How it works")} onClick={() => setDialog("help")}>
            <CircleHelp size={16} /> <span>{t("How it works")}</span>
          </button>
        </div>
        <div className="topactions">
          <a className="quiet" href="/office" title={t("Orders, customers, stock and prices")}>
            <ClipboardList size={16} /> {t("Office")}
          </a>
          <button
            className="quiet signout"
            title={
              user.mode === "web"
                ? t("Signed in as {email} · {plan}, {days} days left", { email: user.email, plan: user.plan === "trial" ? t("trial") : user.plan, days: user.daysLeft })
                : t("Licensed to {who}", { who: user.email ?? t("this computer") }) + (user.expiresAt ? " · " + t("until {date}", { date: new Date(user.expiresAt).toLocaleDateString(locale(lang)) }) : "")
            }
            onClick={async () => {
              if (saved === "dirty" && !confirm(t("Sign out and discard unsaved changes?"))) return;
              if (user.mode === "web") {
                await fetch("/api/auth/logout", { method: "POST" });
                window.location.href = "/";
              } else {
                if (!confirm(t("Sign out of this computer? The licence activation is freed for another computer."))) return;
                await fetch("/api/desktop/licence", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "signout" }),
                });
                window.location.reload();
              }
            }}
          >
            <LogOut size={16} /> <span>{t("Sign out")}</span>
          </button>
          {user.mode === "web" && (
            <a className="quiet account-link" href="/account" title={t("Account, licence and downloads")}>
              <UserRound size={16} /> <span>{t("Account")}</span>
            </a>
          )}
          <button className="quiet settings-button" onClick={() => setDialog("settings")} title={t("Settings")} aria-label={t("Settings")}>
            <SettingsIcon size={17} />
          </button>
          <button onClick={openProjects}>
            <FolderOpen /> <span>{t("Projects")}</span>
          </button>
          <button onClick={() => !blocked(msg("Exporting")) && setDialog("export")}>
            <Download />
            <span>{t("Export")}</span>
          </button>
          <button className="primary" onClick={save} disabled={busy}>
            <Save />
            {busy ? t("Working…") : t("Save project")}
          </button>
        </div>
      </header>
      {user.mode === "desktop" && <LicenceBanner user={user} />}
      <div className="workgrid">
        <aside className="leftpanel">
          <div className="panelhead">
            <h2>
              <Layers /> {t("Slabs")}
            </h2>
            <span>{pr.slabs.length.toString().padStart(2, "0")}</span>
          </div>
          <div className="slablist">
            {!hasSlab && <p className="empty">{t("No slab yet. Upload a photo of your slab, or take one from the stock.")}</p>}
            {pr.slabs.map((s, i) => (
              <div key={s.id} className="slabcard-wrap">
                <button
                  className={"slabcard " + (slab.id === s.id ? "active" : "")}
                  onClick={() => setSid(s.id)}
                >
                  <div className="thumb">
                    <SlabThumb key={s.image} src={s.image} alt={s.name} mirror={s.mirror} />
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    {slab.id === s.id && <Check size={16} />}
                  </div>
                  <b>{s.name}</b>
                  <small>
                    {s.w} × {s.h} × {s.thickness} mm
                  </small>
                </button>
                <button
                  className="slab-delete danger"
                  title={t("Delete slab")}
                  aria-label={t("Delete slab {name}", { name: s.name })}
                  onClick={() => deleteSlab(s)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
          <button
            className="upload"
            disabled={busy}
            onClick={() => { replacePhoto.current = false; file.current?.click(); }}
          >
            <Upload size={17} /> {t("Upload slab photo")}
          </button>
          <button className="upload" disabled={busy || limited} onClick={() => setDialog("stock")}>
            <Layers size={17} /> {t("Slab from stock")}
          </button>
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => upload(e.target.files?.[0])}
          />
          <p className="hint">{t("Straight-on photo, cropped to the slab edges.")}</p>
          <div className="statsbar side-stats" aria-label={t("Selected slab")}>
            <div>
              <small>{t("Slab area")}</small>
              <b>
                {(hasSlab ? slabArea(slab) / 1e6 : 0).toFixed(2)} <em>m²</em>
              </b>
            </div>
            <div>
              <small>{t("Allocated area")}</small>
              <b>
                {((used * slabArea(slab)) / 1e8).toFixed(2)} <em>m²</em>
              </b>
            </div>
            <div className="util">
              <small>
                {t("Slab utilization")} <b>{used.toFixed(1)}%</b>
              </small>
              <div>
                <span style={{ width: Math.min(used, 100) + "%" }} />
              </div>
            </div>
            <button
              className={"checkstatus " + (warnings.length ? "warn" : "")}
              onClick={() => setDialog("checks")}
            >
              {warnings.length ? (
                <TriangleAlert size={18} />
              ) : (
                <Check size={18} />
              )}{" "}
              {warnings.length
                ? t("Issues to check: {n}", { n: warnings.length })
                : t("Placement checks passed")}
            </button>
          </div>
          <div className="panelhead pieceheading">
            <h2>{t("Pieces")}</h2>
            <button aria-label={t("Add piece")} title={t("Add piece")} onClick={addPiece}>
              <Plus size={18} />
            </button>
          </div>
          <div className="piecelist">
            {!pr.pieces.length && (
              <p className="empty">{t("No pieces yet. Add one to start planning.")}</p>
            )}
            {pr.pieces.map((p, i) => (
              <button
                key={p.id}
                className={selected === p.id ? "selected" : ""}
                onClick={() => {
                  setSelected(p.id);
                  setSid(p.slab);
                }}
              >
                <span className="piece-number" style={{ color: p.color }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.w} × {p.h} mm
                  </small>
                </span>
                {hasIssue(warnings, p.id) && (
                  <TriangleAlert className="warningicon" size={14} />
                )}
              </button>
            ))}
          </div>
          <button className="textbutton" onClick={addPiece}>
            <Plus size={16} /> {t("Add piece")}
          </button>
          <div className="sidebarfoot">
            JEO STONE STUDIO <span>{t("Planning studio · build {build}", { build: BUILD.date + " · " + BUILD.commit })}</span>
          </div>
        </aside>
        <section className="workspace">
          <div className="toolbar">
            <Tabs value={view} onValueChange={setView}>
              <TabsList>
                <TabsTrigger value="pieces">{t("1 · Pieces")}</TabsTrigger>
                <TabsTrigger value="slab">{t("2 · Slab layout")}</TabsTrigger>
                <TabsTrigger value="assembly">{t("3 · Assembly")}</TabsTrigger>
                <TabsTrigger value="split">{t("Split view")}</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="toolicons">
              <button
                aria-label={t("Undo")}
                title={t("Undo (Ctrl+Z)")}
                disabled={!past.current.length}
                onClick={() => undo()}
              >
                <Undo2 />
              </button>
              <button
                aria-label={t("Redo")}
                title={t("Redo (Ctrl+Shift+Z)")}
                disabled={!future.current.length}
                onClick={() => undo(true)}
              >
                <Redo2 />
              </button>
              {view !== "pieces" && (
              <>
              <i />
              <button
                title={t("Zoom out")}
                aria-label={t("Zoom out")}
                disabled={zoom <= ZOOM_MIN}
                onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP))}
              >
                <ZoomOut />
              </button>
              <button
                className="zoom-readout"
                title={t("Reset zoom to 100%")}
                aria-label={Math.round(zoom * 100) + "% · " + t("Reset zoom to 100%")}
                onClick={() => setZoom(1)}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                title={t("Zoom in")}
                aria-label={t("Zoom in")}
                disabled={zoom >= ZOOM_MAX}
                onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP))}
              >
                <ZoomIn />
              </button>
              <button
                title={t("Fit view")}
                aria-label={t("Fit view")}
                onClick={() => setZoom(view === "assembly" ? 1 : fitZoom())}
              >
                <Maximize2 />
              </button>
              </>
              )}
            </div>
          </div>
          {view === "pieces" ? (
            <PiecesPage
              project={pr}
              selected={selected}
              warnings={warnings}
              onSelect={(p) => {
                setSelected(p.id);
                setSid(p.slab);
              }}
              onPatch={(p, values) => patchPiece(p.id, values)}
              onMoveToSlab={moveToSlab}
              onAdd={addPiece}
              onDuplicate={duplicatePiece}
              onDelete={deletePiece}
              onEditShape={(p) => {
                setSelected(p.id);
                setSid(p.slab);
                setDialog("shape");
              }}
              onScan={() => setDialog("scan")}
              onImportDxf={() => setDialog("dxf")}
              onEditOpenings={(p) => {
                setSelected(p.id);
                setSid(p.slab);
                setDialog("openings");
              }}
              onEditEdges={(p) => {
                setSelected(p.id);
                setSid(p.slab);
                setDialog("edges");
              }}
              onPlace={(p) => {
                setSelected(p.id);
                setSid(p.slab);
                setView("slab");
              }}
              onContinue={() => {
                if (piece) setSid(piece.slab);
                setView("slab");
              }}
            />
          ) : (
          <>
          <div className={"canvases " + view}>
            {view !== "assembly" && (
              <section className="canvaspanel">
                <div className="canvashead">
                  <h2>
                    <span className="sectionno">02</span> {t("Slab layout")}
                  </h2>
                  <div className="canvashead-actions" hidden={!hasSlab}>
                    <button
                      className="quiet"
                      title={t("Place every piece on the slabs automatically (largest first, {mm} mm apart)", { mm: pieceGap(pr) })}
                      onClick={() => arrange(false)}
                    >
                      <LayoutGrid size={15} /> {t("Auto-arrange")}
                    </button>
                    <button
                      className="quiet"
                      title={t("Move only pieces that overlap, overhang or hit a defect")}
                      disabled={!warnings.some((w) => w.kind === "placement")}
                      onClick={() => arrange(true)}
                    >
                      <Wand2 size={15} /> {t("Fix problems")}
                    </button>
                    <button className="quiet" onClick={() => setDialog("slab")}>
                      <SlidersHorizontal size={15} /> {t("Slab settings")}
                    </button>
                  </div>
                </div>
                {!hasSlab ? (
                  <div className="slab-empty">
                    <p>{t("No slab yet. Upload a photo of your slab, or take one from the stock.")}</p>
                    <div>
                      <button className="primary" disabled={busy} onClick={() => { replacePhoto.current = false; file.current?.click(); }}>
                        <Upload size={17} /> {t("Upload slab photo")}
                      </button>
                      <button disabled={busy || limited} onClick={() => setDialog("stock")}>
                        <Layers size={17} /> {t("Slab from stock")}
                      </button>
                    </div>
                  </div>
                ) : (
                <>
                <ZoomBoard zoom={Math.max(1, zoom)}>
                  <SlabCanvas
                    svgRef={slabSvg}
                    project={pr}
                    slab={slab}
                    slabImage={slabImage}
                    zoom={zoom}
                    pieces={slabPieces}
                    selected={selected}
                    warnings={warnings}
                    showLabels={showLabels}
                    guides={guides && !guides.assembly ? guides.lines : undefined}
                    onPieceDown={start}
                    onPieceMove={move}
                    onPieceUp={endDrag}
                    onPieceKey={keys}
                  />
                </ZoomBoard>
                <div className="canvascaption">
                  <span>
                    <Move size={14} /> {t("Drag a piece to explore the veins ·")}{" "}
                    {t("the magnet leaves {gap} mm between pieces, Alt switches it off", { gap: pieceGap(pr) })}
                  </span>
                  <span>
                    {slab.w} × {slab.h} mm
                  </span>
                </div>
                </>
                )}
              </section>
            )}
            {view !== "slab" && (
              <section className="canvaspanel assemblypanel">
                <div className="canvashead">
                  <h2>
                    <span className="sectionno">03</span> {t("Assembly preview")}
                  </h2>
                  <div
                    className="assembly-view-toggle"
                    role="group"
                    aria-label={t("Assembly view")}
                  >
                    <button
                      aria-pressed={!assembly3d}
                      onClick={() => setAssembly3d(false)}
                    >
                      2D
                    </button>
                    <button
                      aria-pressed={assembly3d}
                      onClick={() => setAssembly3d(true)}
                    >
                      3D
                    </button>
                    <button
                      className="assembly-download"
                      title={t("Download 3D model (.glb)")}
                      aria-label={t("Download 3D model")}
                      onClick={() => exportModel("glb")}
                    >
                      <Download size={14} /> {t("3D file")}
                    </button>
                  </div>
                </div>
                {assembly3d && (
                  <Assembly3D
                    project={pr}
                    selected={selected}
                    onMoveStart={checkpoint}
                    settle={settle}
                    guides={guides?.assembly ? guides.lines : undefined}
                    onMoveEnd={() => setGuides(null)}
                    onTransform={(id, values) =>
                      change(
                        (p) => ({
                          ...p,
                          pieces: p.pieces.map((q) =>
                            q.id === id ? { ...q, ...values } : q,
                          ),
                        }),
                        false,
                      )
                    }
                    onMove={(id, ax, ay) =>
                      change(
                        (p) => ({
                          ...p,
                          pieces: p.pieces.map((q) =>
                            q.id === id ? { ...q, ax, ay } : q,
                          ),
                        }),
                        false,
                      )
                    }
                    onSelect={(id) => {
                      setSelected(id);
                      const p = pr.pieces.find((q) => q.id === id);
                      if (p) setSid(p.slab);
                    }}
                  />
                )}
                <div className="assembly-2d" hidden={assembly3d}>
                  <ZoomBoard zoom={Math.max(1, zoom)} className="assemblyboard">
                    <svg
                      id="assembly-svg"
                      className="assembly-svg"
                      viewBox={assemblyBox}
                      role="img"
                      aria-label={t("Assembly preview. Drag pieces to position the finished layout.")}
                    >
                      <rect
                        x={assemblyMinX - 50000}
                        y={assemblyMinY - 50000}
                        width={aw + 100000}
                        height={ah + 100000}
                        fill="#151b1f"
                      />
                      {pr.pieces.map((p, i) => {
                        const s = pr.slabs.find((s) => s.id === p.slab) ?? NO_SLAB,
                          outlinePath = pathD(pieceOutline(p)),
                          holePath = pieceHoles(p).map(pathD).join(""),
                          img = slabImageRect(s),
                          // Standing or tilted: drawn as it stands on the floor, where the magnet holds it.
                          floor = tiltedFloor(pr, p);
                        return (
                          <g
                            key={p.id}
                            transform={floor ? undefined : `translate(${p.ax} ${p.ay}) rotate(${p.rz ?? 0})`}
                            tabIndex={0}
                            role="button"
                            aria-label={t("{name} assembly position", { name: p.name })}
                            onPointerDown={(e) => start(e, p, true)}
                            onPointerMove={move}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                            onKeyDown={(e) => keys(e, p, true)}
                            className="draggable"
                          >
                            {floor ? (
                              <>
                                <path d={pathD(floor)} fill="transparent" stroke="transparent" strokeWidth={60} />
                                <path d={pathD(floor)} fill={p.color} fillOpacity={0.45} stroke={selected === p.id ? p.color : "#9aa5a5"} strokeWidth={selected === p.id ? 6 : 3} />
                              </>
                            ) : (<>
                            <defs>
                              <clipPath id={"clip-" + p.id}>
                                <path
                                  d={outlinePath + holePath}
                                  clipRule="evenodd"
                                />
                              </clipPath>
                            </defs>
                            <g clipPath={`url(#clip-${p.id})`}>
                              <rect width={p.w} height={p.h} fill="#42474b" />
                              {s.image && <image
                                href={s.image}
                                x={img.x}
                                y={img.y}
                                width={img.w}
                                height={img.h}
                                preserveAspectRatio="none"
                                transform={(() => {
                                  // slab = origin + R·piece  →  piece = Rᵀ·(slab − origin)
                                  const m = placement(p), c = m.cos, n = m.sin, o = m.origin;
                                  const [a, b, cc, d, e, f] = [c, -n, n, c, -(c * o.x + n * o.y), n * o.x - c * o.y];
                                  // A book-matched slab's photo is mirrored left–right first.
                                  return s.mirror
                                    ? `matrix(${-a} ${-b} ${cc} ${d} ${a * s.w + e} ${b * s.w + f})`
                                    : `matrix(${a} ${b} ${cc} ${d} ${e} ${f})`;
                                })()}
                              />}
                            </g>
                            <path
                              d={outlinePath + holePath}
                              fill="none"
                              stroke={selected === p.id ? p.color : "#727777"}
                              strokeWidth={selected === p.id ? 6 : 2}
                            />
                            </>)}
                            {showLabels && (
                              <g transform={floor ? `translate(${Math.min(...floor.map((q) => q.x))} ${Math.min(...floor.map((q) => q.y))})` : undefined}>
                                <rect
                                  x={12}
                                  y={12}
                                  width={360}
                                  height={70}
                                  rx={8}
                                  fill="#14201feb"
                                />
                                <text x={27} y={61} fontSize={39} fill="white">
                                  {String(i + 1).padStart(2, "0")} · {p.name}
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      })}
                      {guides?.assembly && <GuideLines lines={guides.lines} />}
                    </svg>
                  </ZoomBoard>
                </div>
                <div className="canvascaption">
                  <span>
                    {assembly3d
                      ? t("Move pieces or orbit using the controls above")
                      : t("Drag to arrange the finished pieces, they snap together. Alt switches the magnet off.")}
                  </span>
                  {!assembly3d && (
                    <button
                      className="quiet"
                      onClick={() => setShowLabels((v) => !v)}
                    >
                      {showLabels ? t("Hide labels") : t("Show labels")}
                    </button>
                  )}
                </div>
                <AssemblyPad
                  pieces={pr.pieces}
                  piece={piece}
                  onSelect={(id) => {
                    const p = pr.pieces.find((q) => q.id === id);
                    if (!p) return;
                    setSelected(id);
                    setSid(p.slab);
                  }}
                  onBegin={checkpoint}
                  onDelta={(id, delta) =>
                    change(
                      (p) => ({
                        ...p,
                        pieces: p.pieces.map((q) => (q.id === id ? { ...q, ...settle(id, applyDelta(q, delta), false, 0, p) } : q)),
                      }),
                      false,
                    )
                  }
                  onReset={(id) => patchPiece(id, settle(id, { rx: 0, ry: 0, rz: 0 }, false))}
                />
              </section>
            )}
          </div>
          <p className="workspace-note">
            {!hasSlab ? "" : slab.image === "/demo-slab.png"
              ? t("Illustrative demo texture. Upload your actual slab before planning a job.")
              : t("Photo mapped to your entered dimensions. Confirm scale and measurements before cutting.")}
          </p>
          </>
          )}
        </section>
        <Inspector
          project={pr}
          piece={piece}
          slab={slab}
          patch={patch}
          change={change}
          setDialog={setDialog}
          moveToSlab={moveToSlab}
          duplicatePiece={duplicatePiece}
          deletePiece={deletePiece}
        />
      </div>
      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog("")}>
        <DialogContent
          className={
            "studio-dialog" +
            (dialog === "photo" ? " photo-dialog" : "") +
            (dialog === "shape" || dialog === "scan" || dialog === "dxf" || dialog === "quote" || dialog === "settings" ? " wide-dialog" : "")
          }
        >
          <DialogTitle>{dialog && t(dialogCopy[dialog].title)}</DialogTitle>
          <DialogDescription>
            {dialog && t(dialogCopy[dialog].description)}
          </DialogDescription>
          {dialog === "slab" && (
            <>
              <label className="field">
                <span>{t("Slab name")}</span>
                <input
                  value={slab.name}
                  onChange={(e) =>
                    change((p) => ({
                      ...p,
                      slabs: p.slabs.map((s) =>
                        s.id === slab.id ? { ...s, name: e.target.value } : s,
                      ),
                    }))
                  }
                />
              </label>
              <label className="check mirror-toggle">
                <input
                  type="checkbox"
                  checked={!!slab.mirror}
                  onChange={(e) =>
                    change((p) => ({
                      ...p,
                      slabs: p.slabs.map((x) => (x.id === slab.id ? { ...x, mirror: e.target.checked || undefined } : x)),
                    }))
                  }
                />
                <FlipHorizontal2 size={15} /> {t("Book-matched slab: show the photo mirrored")}
              </label>
              <div className="twocol">
                {(["w", "h", "thickness"] as const).map((key, i) => (
                  <Num
                    key={key}
                    label={["Width", "Height", "Thickness"][i]}
                    value={slab[key]}
                    min={1}
                    onChange={(n) =>
                      change((p) => ({
                        ...p,
                        slabs: p.slabs.map((s) =>
                          s.id === slab.id ? { ...s, [key]: n } : s,
                        ),
                      }))
                    }
                  />
                ))}
              </div>
              <div className="photo-entry">
                <div className="photo-entry-thumb">
                  <img src={slab.image} alt={slab.name} className={slab.mirror ? "mirrored" : undefined} />
                </div>
                <div>
                  <b>{t("Slab photo")}</b>
                  <p className="hint">
                    {slab.edit
                      ? t("Straighten {a}° · vertical {v}° · horizontal {h}°", { a: slab.edit.straighten.toFixed(1), v: slab.edit.vertical.toFixed(1), h: slab.edit.horizontal.toFixed(1) })
                      : t("Straighten the photo, fix perspective and frame the slab edges.")}
                  </p>
                  <button
                    className="primary"
                    onClick={() => {
                      setPhotoMode(slab.edit && !slab.edit.quad ? "dials" : "corners");
                      setDialog("photo");
                    }}
                  >
                    <Crop size={16} /> {t("Adjust photo")}
                  </button>
                </div>
              </div>
              <h3>{t("Paint slab defects")}</h3>
              <DefectPainter
                slab={slab}
                crop={photoCrop}
                defects={pr.defects.filter((d) => d.slab === slab.id)}
                onAdd={(defect) => change((p) => ({ ...p, defects: [...p.defects, defect] }))}
              />
              <div className="calibration-card">
                <div className="row-between">
                  <div>
                    <b>{t("Photo calibration")}</b>
                    <p className="hint">{t("The entered slab dimensions map the photo to real millimetres.")}</p>
                  </div>
                  <button className="quiet" onClick={() => { replacePhoto.current = true; file.current?.click(); }}>{t("Replace photo")}</button>
                </div>
                {slab.photoWidth && slab.photoHeight ? (
                  <p className="hint">{t("Source image: {size} px · calibrated scale: {scale} mm/px", { size: slab.photoWidth + " × " + slab.photoHeight, scale: (slab.w / slab.photoWidth).toFixed(3) })}</p>
                ) : (
                  <p className="hint">{t("Upload a straight-on photo, then enter the measured width and height above.")}</p>
                )}
              </div>
              <p className="hint">
                {t("For accurate matching, photograph the whole slab. Use Adjust photo to straighten it and line the frame up with the slab edges, then confirm the measured width and height.")}
              </p>
              <div className="dialog-actions">
                <button
                  className="danger"
                  title={t("Delete this slab")}
                  onClick={() => deleteSlab(slab)}
                >
                  <Trash2 size={16} /> {t("Delete slab")}
                </button>
                <button className="primary" onClick={() => setDialog("")}>
                  {t("Apply dimensions")}
                </button>
              </div>
            </>
          )}
          {dialog === "shape" && piece && (
            <ShapeEditor
              key={piece.id}
              piece={piece}
              onCancel={() => setDialog("")}
              onApply={(values) => {
                patch(values);
                setDialog("");
                toast.success(t("Shape updated: {shape}", { shape: t(SHAPE_LABEL[values.shape?.kind ?? "rect"]) }));
              }}
            />
          )}
          {dialog === "edges" && piece && (
            <>
              <div className="edges-dialog-head">
                <ShapeThumb piece={piece} size={44} />
                <b>{piece.name}</b>
              </div>
              <EdgeCutsEditor
                piece={piece}
                thickness={pr.slabs.find((x) => x.id === piece.slab)?.thickness ?? 20}
                onPatch={patch}
              />
              <div className="dialog-actions">
                <span />
                <button className="primary" onClick={() => setDialog("")}>
                  {t("Done")}
                </button>
              </div>
            </>
          )}
          {dialog === "openings" && piece && (
            <>
              <div className="edges-dialog-head">
                <ShapeThumb piece={piece} size={44} />
                <b>{piece.name}</b>
              </div>
              <OpeningsEditor piece={piece} onPatch={patch} />
              <div className="dialog-actions">
                <span />
                <button className="primary" onClick={() => setDialog("")}>
                  {t("Done")}
                </button>
              </div>
            </>
          )}
          {dialog === "share" && (
            <SharePanel
              projectId={saved === "new" ? "" : pr.id}
              projectName={pr.name}
              hasPieces={pr.pieces.length > 0}
              dirty={saved !== "saved"}
              saveCurrent={save}
              notify={(kind, text) => (kind === "success" ? toast.success(text) : toast.error(t(text)))}
            />
          )}
          {dialog === "quote" && (
            <QuotePanel
              project={pr}
              onPricing={(pricing) => change((p) => ({ ...p, pricing }), false)}
              onPrint={async () => {
                const { reportHtml, printHtml } = await import("@/lib/print-report");
                const { DEFAULT_PRICING } = await import("@/lib/production");
                await printHtml(reportHtml(current.current, { t, lang, quote: { ...DEFAULT_PRICING, ...current.current.pricing } }), current.current.name).catch(pdfFailed);
              }}
              onCustomerPdf={async () => {
                const [{ customerQuoteHtml }, { printHtml }, { loadCompany }, { DEFAULT_PRICING }] = await Promise.all([
                  import("@/lib/customer-quote"),
                  import("@/lib/print-report"),
                  import("@/lib/company"),
                  import("@/lib/production"),
                ]);
                const p = current.current;
                // When the project is shared, the quote carries the link and the customer's language.
                const share = p.id
                  ? ((await fetch("/api/share?projectId=" + encodeURIComponent(p.id))
                      .then((r) => (r.ok ? (r.json() as Promise<{ share?: unknown }>) : null))
                      .then((d) => d?.share ?? null)
                      .catch(() => null)) as { url: string; lang?: string } | null)
                  : null;
                const shareLang = share?.lang;
                if (isLang(shareLang)) await loadLang(shareLang);
                await printHtml(
                  customerQuoteHtml(p, {
                    lang: isLang(shareLang) ? shareLang : lang,
                    company: loadCompany(),
                    pricing: { ...DEFAULT_PRICING, ...p.pricing },
                    shareUrl: share?.url,
                  }),
                  p.name,
                ).catch(pdfFailed);
              }}
              onSend={() => setDialog("share")}
            />
          )}
          {dialog === "scan" && (
            <ShapeScanner multiple onCancel={() => setDialog("")} onUse={addScannedPieces} />
          )}
          {dialog === "stock" && (
            <StockPicker usedIds={pr.slabs.flatMap((s) => (s.stockId ? [s.stockId] : []))} onCancel={() => setDialog("")} onPick={addStockSlab} />
          )}
          {dialog === "dxf" && (
            <DxfImporter onCancel={() => setDialog("")} onUse={addImportedPieces} />
          )}
          {dialog === "photo" && (
            <>
              <div className="photo-modes" role="tablist" aria-label={t("Correction")}>
                <button role="tab" aria-selected={photoMode === "corners"} onClick={() => setPhotoMode("corners")}>
                  {t("Corners (perspective)")}
                </button>
                <button role="tab" aria-selected={photoMode === "dials"} onClick={() => setPhotoMode("dials")}>
                  {t("Straighten & crop")}
                </button>
              </div>
              {photoMode === "corners" ? (
                <PerspectiveEditor
                  key={"q" + slab.id + (slab.edit?.source ?? slab.image)}
                  src={slab.edit?.source ?? slab.image}
                  initialQuad={slab.edit?.quad}
                  initialOutline={slab.outline}
                  initialSquare={slab.edit?.square}
                  width={slab.w}
                  height={slab.h}
                  // A just uploaded photo still has the stand-in size.
                  measured={!!slab.edit || !!slab.stockId || slab.w !== 3200 || slab.h !== 2000}
                  onCancel={() => setDialog("slab")}
                  onApply={applyPhotoEdit}
                />
              ) : (
                <PhotoEditor
                  key={slab.id + (slab.edit?.source ?? slab.image)}
                  src={slab.edit?.source ?? slab.image}
                  initial={slab.edit?.quad ? undefined : slab.edit}
                  onCancel={() => setDialog("slab")}
                  onApply={applyPhotoEdit}
                />
              )}
            </>
          )}
          {dialog === "projects" && (
            <>
              <div className="projectlist">
                {loadError ? (
                  <p className="error">{loadError}</p>
                ) : projects.length ? (
                  projects.map((p) => (
                    <button key={p.id} onClick={() => load(p.id)}>
                      <FolderOpen size={18} />
                      <span>
                        <b>{p.name}</b>
                        <small>{new Date(p.updated).toLocaleString()}</small>
                      </span>
                      <ArrowUpRight size={16} />
                    </button>
                  ))
                ) : (
                  <p className="hint">
                    {t("No saved projects loaded. Save your workspace to keep it here.")}
                  </p>
                )}
              </div>
              <SyncPanel
                saveCurrent={save}
                onDownloaded={(id) => load(id)}
                notify={(kind, text) => (kind === "success" ? toast.success(text) : toast.error(t(text)))}
              />
              <button onClick={() => setDialog("new")}>
                <Plus /> {t("New project")}
              </button>
            </>
          )}
          {dialog === "new" && (
            <form
              className="new-project"
              onSubmit={(e) => {
                e.preventDefault();
                startProject(String(new FormData(e.currentTarget).get("name") ?? ""));
              }}
            >
              <label className="field">
                <span>{t("Project name")}</span>
                <input name="name" autoFocus maxLength={150} autoComplete="off" placeholder={t("e.g. Kitchen Smith")} />
              </label>
              <div className="dialog-actions">
                <button type="button" onClick={() => setDialog("projects")}>
                  {t("Cancel")}
                </button>
                <button className="primary">
                  <Plus /> {t("Create project")}
                </button>
              </div>
            </form>
          )}
          {dialog === "export" && (
            <div className="exportactions">
              <button onClick={exportBackup}>
                <Download /> {t("Download project backup")}
              </button>
              <button onClick={() => jsonFile.current?.click()}>
                <Upload /> {t("Open project backup")}
              </button>
              <button
                onClick={async () => {
                  const { reportHtml, printHtml } = await import("@/lib/print-report");
                  await printHtml(reportHtml(current.current, { t, lang }), current.current.name).catch(pdfFailed);
                }}
              >
                <Printer /> {t("Print cut list / Save PDF")}
              </button>
              <button
                onClick={async () => {
                  const { projectDxf } = await import("@/lib/production");
                  download(new Blob([projectDxf(current.current)], { type: "application/dxf" }), `${fileBase()}.dxf`);
                  toast.success(t("DXF downloaded (millimetres; layers CUT, OPENING, MITRE, SLAB)"));
                }}
              >
                <Download /> {t("Download DXF for CNC / saw")}
              </button>
              <button onClick={() => setDialog("quote")}>
                <Receipt /> {t("Quote…")}
              </button>
              <button className="primary" onClick={() => setDialog("share")}>
                <Link2 /> {t("Customer approval link…")}
              </button>
              <button onClick={() => exportModel("glb")}>
                <Box /> {t("Download 3D model (.glb)")}
              </button>
              <button onClick={() => exportModel("usdz")}>
                <Box /> {t("Download 3D model for iPhone AR (.usdz)")}
              </button>
              <button onClick={exportSvg}>
                <ScanLine /> {t("Download assembly SVG")}
              </button>
              <button
                onClick={async () => {
                  const { desktopSavePdf } = await import("@/lib/print-report");
                  const save = desktopSavePdf();
                  if (save) await save(undefined, current.current.name).catch(pdfFailed);
                  else window.print();
                }}
              >
                <Download /> {t("Print layout / Save PDF")}
              </button>
              <p className="hint">
                {t("Backups include the slab photos, so they open on the website and in the desktop app. 3D models are in metres with the slab texture; .glb opens in Windows 3D Viewer, Blender and SketchUp, .usdz in AR on iPhone and iPad. Planning layouts only; not machine-ready cutting files. Review dimensions and allowances with your operator.")}
              </p>
            </div>
          )}
          {dialog === "checks" && <ChecksContent warnings={warnings} />}
          {dialog === "help" && <HelpContent />}
          {dialog === "settings" && (
            <SettingsContent project={pr} change={change} prefs={prefs} setPrefs={setPrefs} notify={(text) => toast.success(text)} />
          )}

          {dialog === "defects" && <DefectsContent project={pr} slab={slab} change={change} />}
        </DialogContent>
      </Dialog>
      <input
        ref={jsonFile}
        type="file"
        accept="application/json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (jsonFile.current) jsonFile.current.value = "";
          if (!f) return;
          if (saved === "dirty" && !confirm(t("Replace unsaved changes with this backup?"))) return;
          const id = toast.loading(t("Opening backup and restoring slab photos…"));
          try {
            const { restoreBackup } = await import("@/lib/backup");
            const { project: p, missing } = await restoreBackup(await f.text());
            checkpoint();
            setPr({ ...p, id: crypto.randomUUID() }); // a copy: never replaces the project it was made from
            setSid(p.slabs[0]?.id ?? "");
            setSelected(p.pieces[0]?.id || "");
            setSaved("dirty");
            setDialog("");
            if (missing.length)
              toast.warning(t("Backup opened, but some slab photos are missing"), {
                id,
                duration: 12000,
                description: `${missing.join(", ")}: ${t("this backup was made before photos were included. Export the backup again from the copy that has the photos, or use Replace photo in Slab settings.")}`,
              });
            else toast.success(t("Backup opened with its slab photos"), { id });
          } catch (err) {
            toast.error(t(err instanceof Error ? err.message : String(err)), { id });
          }
        }}
      />
    </main>
  );
}
