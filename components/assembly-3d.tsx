"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NO_SLAB, type Project, type Piece } from "@/lib/model";
import { buildPieceGeometry, applyPiecePose } from "@/lib/piece-mesh";
import { assemblyGaps } from "@/lib/assembly";

import type { Guide } from "@/lib/snap";
import { msg, useT, type T } from "@/lib/i18n";

/** Outline of pieces that are not selected: a faint dark line. */
const EDGE_LINE = "#1d2224";
type Props = {
  project: Project;
  selected: string;
  onSelect: (id: string) => void;
  onMoveStart: () => void;
  onMove: (id: string, ax: number, ay: number) => void;
  onTransform: (id: string, values: Partial<Piece>) => void;
  /** Final place for a move: next to its neighbours, never inside them. `magnet` also snaps. */
  settle?: (id: string, to: Partial<Piece>, magnet: boolean, mmPerPixel?: number) => Partial<Piece>;
  /** Lines the dragged piece is snapped to. */
  guides?: Guide[];
  onMoveEnd?: () => void;
  /** View only (customer approval page): orbit and zoom, no editing. */
  readOnly?: boolean;
  /** Text in this language instead of the studio's (customer page). */
  t?: T;
};

export default function Assembly3D({
  project,
  selected,
  onSelect,
  onMoveStart,
  onMove,
  onTransform,
  settle = (_, to) => to,
  guides,
  onMoveEnd,
  readOnly = false,
  t: tOverride,
}: Props) {
  const studioT = useT();
  const t = tOverride ?? studioT;
  const tRef = useRef(t);
  const host = useRef<HTMLDivElement>(null);
  const select = useRef(onSelect);
  const latest = useRef({
    project,
    selected,
    onMoveStart,
    onMove,
    onTransform,
    settle,
    guides,
    onMoveEnd,
  });
  const sync = useRef<() => void>(() => {});
  const [mode, setMode] = useState<"move" | "height" | "rotate" | "orbit">(
    readOnly ? "orbit" : "move",
  );
  const modeRef = useRef(mode);
  const readOnlyRef = useRef(readOnly);
  // Keep the latest props for the three.js event handlers, which live outside
  // React. Updated after render (before effects), not during it.
  useLayoutEffect(() => {
    select.current = onSelect;
    latest.current = { project, selected, onMoveStart, onMove, onTransform, settle, guides, onMoveEnd };
    modeRef.current = mode;
    readOnlyRef.current = readOnly;
    tRef.current = t;
  });
  const geometryKey = JSON.stringify({
    id: project.id,
    slabs: project.slabs,
    pieces: project.pieces.map((p) => ({
      ...p,
      ax: 0,
      ay: 0,
      az: 0,
      rx: 0,
      ry: 0,
      rz: 0,
    })),
  });
  useEffect(() => {
    sync.current();
  }, [project, selected, guides]);
  const reset = useRef<() => void>(() => {});
  const pose = useRef<{ position: number[]; target: number[] } | null>(null);
  const [error, setError] = useState("");
  const [textureError, setTextureError] = useState(false);
  useEffect(() => {
    let stopped = false,
      cleanup = () => {};
    async function init() {
      const THREE = await import("three");
      if (stopped) return;
      setError("");
      setTextureError(false);
      const { OrbitControls } =
        await import("three/addons/controls/OrbitControls.js");
      if (stopped || !host.current) return;
      const container = host.current;
      const { project, selected } = latest.current;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true });
      } catch {
        setError(msg("3D is unavailable in this browser. Switch to 2D assembly."));
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);
      renderer.domElement.setAttribute(
        "aria-label",
        tRef.current(msg("3D stone assembly. In Move mode, drag a piece to reposition it. Arrow keys move the selected piece. Scroll to zoom, right-drag to pan.")),
      );
      renderer.domElement.tabIndex = 0;
      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#151b1f");
      const camera = new THREE.PerspectiveCamera(42, 1, 1, 500000);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.maxPolarAngle = Math.PI / 2 - 0.02;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x687078, 2.4));
      const light = new THREE.DirectionalLight(0xffffff, 2);
      light.position.set(-2000, 6000, 2500);
      scene.add(light);
      const group = new THREE.Group();
      scene.add(group);
      const textures: InstanceType<typeof THREE.Texture>[] = [];
      const geometries: InstanceType<typeof THREE.BufferGeometry>[] = [];
      const materials: InstanceType<typeof THREE.Material>[] = [];
      const loader = new THREE.TextureLoader();
      const bySlab = new Map<string, InstanceType<typeof THREE.Texture>>();
      for (const slab of project.slabs) {
        const texture = loader.load(
          slab.image,
          () => {
            if (stopped) texture.dispose();
          },
          undefined,
          () => {
            if (!stopped) setTextureError(true);
          },
        );
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        textures.push(texture);
        bySlab.set(slab.id, texture);
      }
      for (const piece of project.pieces) {
        // Without a slab yet the piece is drawn in plain grey.
        const slab = project.slabs.find((s) => s.id === piece.slab) ?? NO_SLAB;
        const geometry = buildPieceGeometry(THREE, piece, slab);
        geometries.push(geometry);
        const top = new THREE.MeshStandardMaterial({
          map: bySlab.get(slab.id) ?? null,
          color: slab.id ? "#ffffff" : "#9aa3a5",
          roughness: 0.55,
          metalness: 0,
        });
        // Walls show the same stone, a touch darker, like a sawn edge.
        const edge = new THREE.MeshStandardMaterial({
          map: bySlab.get(slab.id) ?? null,
          color: slab.id ? "#d4d4d4" : "#8a9294",
          roughness: 0.7,
          metalness: 0,
        });
        materials.push(top, edge);
        const mesh = new THREE.Mesh(geometry, [top, edge]);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(piece.ax, 0, piece.ay);
        mesh.userData.pieceId = piece.id;
        group.add(mesh);
        const outlineGeometry = new THREE.EdgesGeometry(geometry);
        const outlineMaterial = new THREE.LineBasicMaterial({
          color: piece.id === selected ? piece.color : EDGE_LINE,
          transparent: true,
          opacity: piece.id === selected ? 1 : 0.35,
        });
        geometries.push(outlineGeometry);
        materials.push(outlineMaterial);
        const outline = new THREE.LineSegments(
          outlineGeometry,
          outlineMaterial,
        );
        mesh.add(outline);
      }
      const guideMaterial = new THREE.LineBasicMaterial({ color: "#65e0ee", depthTest: false });
      materials.push(guideMaterial);
      const guideLines = new THREE.LineSegments(new THREE.BufferGeometry(), guideMaterial);
      guideLines.renderOrder = 10;
      guideLines.frustumCulled = false;
      guideLines.visible = false;
      scene.add(guideLines);
      // While a piece is held: the space to its neighbours, with labels in mm.
      const gapMaterial = new THREE.LineBasicMaterial({ color: "#ffd166", depthTest: false });
      materials.push(gapMaterial);
      const gapLines = new THREE.LineSegments(new THREE.BufferGeometry(), gapMaterial);
      gapLines.renderOrder = 11;
      gapLines.frustumCulled = false;
      gapLines.visible = false;
      scene.add(gapLines);
      const gapLabels = document.createElement("div");
      gapLabels.className = "assembly-3d-gaps";
      gapLabels.setAttribute("aria-hidden", "true");
      container.appendChild(gapLabels);
      let gapSpots: { at: InstanceType<typeof THREE.Vector3>; el: HTMLElement }[] = [];
      let dragging = "";
      const applyPose = (object: InstanceType<typeof THREE.Object3D>, piece: Piece) =>
        applyPiecePose(THREE, object, piece);
      sync.current = () => {
        for (const object of group.children) {
          const piece = latest.current.project.pieces.find(
            (p) => p.id === object.userData.pieceId,
          );
          if (!piece) continue;
          applyPose(object, piece);
          const outline = object.children[0] as InstanceType<
            typeof THREE.LineSegments
          >;
          const lineMaterial = outline.material as InstanceType<typeof THREE.LineBasicMaterial>;
          const isSelected = piece.id === latest.current.selected;
          lineMaterial.color.set(isSelected ? piece.color : EDGE_LINE);
          lineMaterial.opacity = isSelected ? 1 : 0.35;
        }
        const lines = latest.current.guides ?? [];
        const held = group.children.find((o) => o.userData.pieceId === latest.current.selected);
        guideLines.visible = !!held && lines.length > 0;
        if (held && lines.length) {
          held.updateMatrixWorld(true);
          const y = new THREE.Box3().setFromObject(held).max.y + 1;
          guideLines.geometry.dispose();
          guideLines.geometry = new THREE.BufferGeometry().setFromPoints(
            lines.flatMap((l) => [new THREE.Vector3(l.a.x, l.y?.[0] ?? y, l.a.y), new THREE.Vector3(l.b.x, l.y?.[1] ?? y, l.b.y)]),
          );
        }
        const gaps = dragging ? assemblyGaps(latest.current.project, dragging) : [];
        gapLines.visible = gaps.length > 0;
        gapLines.geometry.dispose();
        gapLines.geometry = new THREE.BufferGeometry().setFromPoints(
          gaps.flatMap((g) => [new THREE.Vector3(...g.a), new THREE.Vector3(...g.b)]),
        );
        gapLabels.replaceChildren();
        gapSpots = gaps.map((g) => {
          const el = document.createElement("span");
          el.textContent = `${Math.round(g.mm)} mm`;
          gapLabels.appendChild(el);
          return { at: new THREE.Vector3((g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2, (g.a[2] + g.b[2]) / 2), el };
        });
      };
      sync.current();
      const bounds = new THREE.Box3().setFromObject(group);
      const center = bounds.isEmpty()
        ? new THREE.Vector3(1000, 0, 750)
        : bounds.getCenter(new THREE.Vector3());
      const size = bounds.isEmpty()
        ? new THREE.Vector3(2000, 20, 1500)
        : bounds.getSize(new THREE.Vector3());
      const span = Math.max(size.x, size.y, size.z, 1000);
      const gridSize = Math.ceil((span * 2) / 500) * 500;
      const grid = new THREE.GridHelper(
        gridSize,
        Math.min(100, gridSize / 100),
        0x45575d,
        0x26383f,
      );
      grid.position.set(center.x, -2, center.z);
      scene.add(grid);
      geometries.push(grid.geometry);
      if (Array.isArray(grid.material)) materials.push(...grid.material);
      else materials.push(grid.material);
      function fit() {
        group.updateMatrixWorld(true);
        const currentBounds = new THREE.Box3().setFromObject(group);
        const currentCenter = currentBounds.isEmpty()
          ? center
          : currentBounds.getCenter(new THREE.Vector3());
        const currentSize = currentBounds.isEmpty()
          ? size
          : currentBounds.getSize(new THREE.Vector3());
        // Frame the pieces' bounding sphere so they fill the view (both directions).
        const radius = Math.max(currentSize.length() / 2, 400);
        const vFov = THREE.MathUtils.degToRad(camera.fov);
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
        const distance = (radius / Math.sin(Math.min(vFov, hFov) / 2)) * 1.05;
        const direction = new THREE.Vector3(0.6, 0.85, 0.8).normalize();
        camera.position.copy(currentCenter).addScaledVector(direction, distance);
        controls.target.copy(currentCenter);
        controls.update();
      }
      const resize = new ResizeObserver(() => {
        const w = container.clientWidth,
          h = container.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      });
      resize.observe(container);
      camera.aspect =
        container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      if (pose.current) {
        camera.position.fromArray(pose.current.position);
        controls.target.fromArray(pose.current.target);
        controls.update();
      } else fit();
      reset.current = fit;
      const raycaster = new THREE.Raycaster(),
        pointer = new THREE.Vector2();
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
        intersection = new THREE.Vector3();
      let down = { x: 0, y: 0 };
      let drag: {
        pointerId: number;
        mesh: InstanceType<typeof THREE.Object3D>;
        origin: InstanceType<typeof THREE.Vector3>;
        ax: number;
        ay: number;
        az: number;
        rz: number;
        screenX: number;
        mode: string;
        recorded: boolean;
      } | null = null;
      function cast(event: PointerEvent) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.set(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          (-(event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        scene.updateMatrixWorld(true);
        camera.updateMatrixWorld();
        raycaster.setFromCamera(pointer, camera);
      }
      const start = (event: PointerEvent) => {
        if (drag) return;
        down = { x: event.clientX, y: event.clientY };
        if (event.button !== 0 || modeRef.current === "orbit") return;
        cast(event);
        const hit = raycaster.intersectObjects(group.children, false)[0];
        if (!hit) return;
        if (modeRef.current === "height") {
          const normal = camera.getWorldDirection(new THREE.Vector3());
          normal.y = 0;
          if (normal.lengthSq() < 0.0001) normal.set(0, 0, 1);
          plane.setFromNormalAndCoplanarPoint(normal.normalize(), hit.point);
        } else
          plane.setFromNormalAndCoplanarPoint(
            new THREE.Vector3(0, 1, 0),
            hit.point,
          );
        if (!raycaster.ray.intersectPlane(plane, intersection)) return;
        drag = {
          pointerId: event.pointerId,
          mesh: hit.object,
          origin: intersection.clone(),
          ax: hit.object.position.x,
          ay: hit.object.position.z,
          az: hit.object.position.y,
          rz:
            latest.current.project.pieces.find(
              (p) => p.id === hit.object.userData.pieceId,
            )?.rz ?? 0,
          screenX: event.clientX,
          mode: modeRef.current,
          recorded: false,
        };
        controls.enabled = false;
        dragging = hit.object.userData.pieceId;
        renderer.domElement.setPointerCapture(event.pointerId);
        renderer.domElement.style.cursor = "grabbing";
        renderer.domElement.focus();
        select.current(hit.object.userData.pieceId);
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      const move = (event: PointerEvent) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (drag.mode === "rotate") {
          const rz = Math.max(
            -360,
            Math.min(
              360,
              Math.round(drag.rz + (event.clientX - drag.screenX) * 0.5),
            ),
          );
          const piece = latest.current.project.pieces.find(
            (p) => p.id === drag!.mesh.userData.pieceId,
          );
          if (!piece || rz === (piece.rz ?? 0)) return;
          if (!drag.recorded) {
            latest.current.onMoveStart();
            drag.recorded = true;
          }
          const turned = latest.current.settle(piece.id, { rz }, false);
          applyPose(drag.mesh, { ...piece, ...turned });
          latest.current.onTransform(piece.id, turned);
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        cast(event);
        if (!raycaster.ray.intersectPlane(plane, intersection)) return;
        // How many mm one pixel is, where the piece is: the magnet reaches as far on screen at any zoom.
        const mmPerPixel = (2 * camera.position.distanceTo(intersection) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, container.clientHeight);
        if (drag.mode === "height") {
          const lifted = Math.max(0, Math.min(50000, Math.round((drag.az + intersection.y - drag.origin.y) / 5) * 5));
          const to = latest.current.settle(drag.mesh.userData.pieceId, { az: lifted }, !event.altKey, mmPerPixel);
          // A 45° joint may also pull the piece sideways.
          const az = to.az ?? lifted, ax = to.ax ?? drag.mesh.position.x, ay = to.ay ?? drag.mesh.position.z;
          if (az === drag.mesh.position.y && ax === drag.mesh.position.x && ay === drag.mesh.position.z) return;
          if (!drag.recorded) {
            latest.current.onMoveStart();
            drag.recorded = true;
          }
          drag.mesh.position.set(ax, az, ay);
          latest.current.onTransform(drag.mesh.userData.pieceId, "ax" in to ? { ax, ay, az } : { az });
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        const to = latest.current.settle(
          drag.mesh.userData.pieceId,
          // The height it was picked up at: a 45° joint may lift it, and it comes back down when pulled away.
          { ax: Math.round(drag.ax + intersection.x - drag.origin.x), ay: Math.round(drag.ay + intersection.z - drag.origin.z), az: drag.az },
          !event.altKey,
          mmPerPixel,
        );
        if (event.altKey) latest.current.onMoveEnd?.();
        const ax = to.ax ?? drag.ax, ay = to.ay ?? drag.ay, az = to.az ?? drag.az;
        if (ax === drag.mesh.position.x && ay === drag.mesh.position.z && az === drag.mesh.position.y) return;
        if (!drag.recorded) {
          latest.current.onMoveStart();
          drag.recorded = true;
        }
        drag.mesh.position.set(ax, az, ay);
        if (az === (latest.current.project.pieces.find((p) => p.id === drag!.mesh.userData.pieceId)?.az ?? 0))
          latest.current.onMove(drag.mesh.userData.pieceId, ax, ay);
        else latest.current.onTransform(drag.mesh.userData.pieceId, { ax, ay, az });
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      const finish = (event: PointerEvent) => {
        if (drag && event.pointerId === drag.pointerId) {
          drag = null;
          dragging = "";
          sync.current();
          latest.current.onMoveEnd?.();
          controls.enabled = true;
          renderer.domElement.style.cursor = "";
          if (renderer.domElement.hasPointerCapture(event.pointerId))
            renderer.domElement.releasePointerCapture(event.pointerId);
          event.stopImmediatePropagation();
          return;
        }
        if (
          event.type !== "pointerup" ||
          event.button !== 0 ||
          Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5
        )
          return;
        cast(event);
        const hit = raycaster.intersectObjects(group.children, false)[0];
        if (hit) select.current(hit.object.userData.pieceId);
      };
      const keys = (event: KeyboardEvent) => {
        if (readOnlyRef.current) return;
        const directions: Record<string, number[]> = {
          ArrowLeft: [-1, 0],
          ArrowRight: [1, 0],
          ArrowUp: [0, -1],
          ArrowDown: [0, 1],
        };
        const direction = directions[event.key];
        const rotateShortcut = event.key.toLowerCase() === "r";
        const axisShortcut = ["x", "y", "z"].includes(event.key.toLowerCase());
        if (!direction && !["PageUp", "PageDown"].includes(event.key) && !rotateShortcut && !axisShortcut) return;
        const piece = latest.current.project.pieces.find(
          (p) => p.id === latest.current.selected,
        );
        if (!piece) return;
        event.preventDefault();
        const step = event.shiftKey ? 50 : 5;
        latest.current.onMoveStart();
        if (rotateShortcut) {
          const amount = event.shiftKey ? -45 : 45;
          latest.current.onTransform(piece.id, latest.current.settle(piece.id, { rz: ((piece.rz ?? 0) + amount + 360) % 360 }, false));
          return;
        }
        if (axisShortcut) {
          const amount = event.shiftKey ? -5 : 5;
          const key = { x: "rx", y: "ry", z: "rz" }[event.key.toLowerCase()] as "rx" | "ry" | "rz";
          latest.current.onTransform(piece.id, latest.current.settle(piece.id, { [key]: Math.max(-360, Math.min(360, (piece[key] ?? 0) + amount)) }, false));
          return;
        }
        if (event.key === "PageUp" || event.key === "PageDown") {
          const az = Math.max(0, Math.min(50000, (piece.az ?? 0) + (event.key === "PageUp" ? step : -step)));
          latest.current.onTransform(piece.id, latest.current.settle(piece.id, { az }, false));
          return;
        }
        latest.current.onTransform(piece.id, latest.current.settle(piece.id, { ax: piece.ax + direction[0] * step, ay: piece.ay + direction[1] * step }, false));
      };
      renderer.domElement.addEventListener("pointerdown", start, true);
      renderer.domElement.addEventListener("pointermove", move, true);
      renderer.domElement.addEventListener("pointerup", finish, true);
      renderer.domElement.addEventListener("pointercancel", finish, true);
      renderer.domElement.addEventListener("lostpointercapture", finish, true);
      renderer.domElement.addEventListener("keydown", keys);
      const onScreen = new THREE.Vector3();
      renderer.setAnimationLoop(() => {
        controls.update();
        renderer.render(scene, camera);
        for (const { at, el } of gapSpots) {
          onScreen.copy(at).project(camera);
          el.hidden = onScreen.z > 1;
          el.style.transform = `translate(${((onScreen.x + 1) / 2) * container.clientWidth}px, ${((1 - onScreen.y) / 2) * container.clientHeight}px) translate(-50%, -50%)`;
        }
      });
      cleanup = () => {
        pose.current = {
          position: camera.position.toArray(),
          target: controls.target.toArray(),
        };
        reset.current = () => {};
        resize.disconnect();
        renderer.setAnimationLoop(null);
        sync.current = () => {};
        renderer.domElement.removeEventListener("pointerdown", start, true);
        renderer.domElement.removeEventListener("pointermove", move, true);
        renderer.domElement.removeEventListener("pointerup", finish, true);
        renderer.domElement.removeEventListener("pointercancel", finish, true);
        renderer.domElement.removeEventListener(
          "lostpointercapture",
          finish,
          true,
        );
        renderer.domElement.removeEventListener("keydown", keys);
        controls.dispose();
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
        for (const t of textures) t.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        gapLabels.remove();
      };
    }
    init().catch(() => {
      if (!stopped)
        setError(msg("Could not load 3D assembly. Switch to 2D and try again."));
    });
    return () => {
      stopped = true;
      cleanup();
    };
  }, [geometryKey]);
  return (
    <div className="assembly-3d">
      <div ref={host} className="assembly-3d-field" />
      {error && (
        <p className="assembly-3d-message" role="alert">
          {t(error)}
        </p>
      )}
      {textureError && (
        <p className="assembly-3d-message" role="alert">
          {t("A slab photo could not load. Check the image in 2D.")}
        </p>
      )}
      {!project.pieces.length && (
        <p className="assembly-3d-message">
          {t("Add pieces to see the 3D assembly.")}
        </p>
      )}
      {readOnly ? (
        <p className="assembly-3d-help">{t("Drag to turn · Scroll or pinch to zoom · Right-drag to pan")}</p>
      ) : (
      <>
      <div
        className="assembly-3d-mode"
        role="group"
        aria-label={t("3D interaction mode")}
      >
        <button aria-pressed={mode === "move"} onClick={() => setMode("move")}>
          {t("Move pieces")}
        </button>
        <button
          aria-pressed={mode === "height"}
          onClick={() => setMode("height")}
        >
          {t("Move Z")}
        </button>
        <button
          aria-pressed={mode === "rotate"}
          onClick={() => setMode("rotate")}
        >
          {t("Rotate Z")}
        </button>
        <button
          aria-pressed={mode === "orbit"}
          onClick={() => setMode("orbit")}
        >
          {t("Orbit camera")}
        </button>
      </div>
      <p className="assembly-3d-shortcut">{t("X/Y/Z rotate +5° · Shift+X/Y/Z rotate −5° · R rotates Z by 45°")}</p>
      <p className="assembly-3d-help">
        {mode === "move"
          ? t("Drag to move X/Y · PageUp/Down: Z")
          : mode === "height"
            ? t("Drag a piece vertically to move Z")
            : mode === "rotate"
              ? t("Drag a piece left/right to turn Z")
              : t("Drag to orbit camera")}{" "}
        {t("· Scroll to zoom · Right-drag to pan")}
      </p>
      </>
      )}
      <button className="assembly-3d-reset" onClick={() => reset.current()}>
        {t("Fit 3D view")}
      </button>
    </div>
  );
}
