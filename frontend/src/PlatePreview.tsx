// 3D preview of the build plate: models at real size, in their filament
// colours, positioned as they will print. Loaded lazily (three.js is big).

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { api } from "./api";
import { creasedGeometry } from "./meshNormals";
import type { MeshTransform, Turn } from "./types";
import { tr } from "./i18n";

export interface PreviewData {
  kind: "layout" | "model";
  bed: { shape: [number, number][]; width: number; depth: number; height: number };
  objects: {
    name: string;
    /** 3MF object id; empty for bare meshes. */
    object_id: string;
    filament: number;
    instance: number;
    color: string | null;
    /** u16 xyz triples; position = origin + q * step. */
    positions: string;
    origin: [number, number, number];
    step: [number, number, number];
    /** Triangle indices, `index_bits` wide. */
    indices: string;
    index_bits: 16 | 32;
    triangles: number;
  }[];
  bounds: [number, number, number, number, number, number];
  triangles: number;
}

type Props = {
  jobId: string;
  plate?: number;
  printerId?: string;
  source?: "input" | "sliced";
  /** Colour for a 1-based filament slot; return null to use the file's own. */
  colorFor?: (filament: number, fileColor: string | null) => string | null;
  /** Bare meshes: size/copies/rotation to apply before display. */
  transform?: MeshTransform;
  /** Shown under the size readout. */
  note?: string;
  /** Object ids left out of the print, not drawn. */
  hidden?: string[];
  /** Projects: how each object (id) is turned; tipped objects are put down where they stood. */
  rotations?: Record<string, Turn>;
  /** Offers "Lay on face": the tapped face goes down. Gets the object id (null for a bare mesh) and its new turn. */
  onLayFace?: (objectId: string | null, turn: Turn) => void;
  /** Offers "Move" (drag an object) and "Arrange". Gets each moved object's id (null for a bare mesh) and its whole move in mm. */
  onMove?: (moves: { id: string | null; dx: number; dy: number }[]) => void;
};

/** One object (or one bare model) on the plate, as Move and Arrange see it. */
type Movable = { id: string | null; move: [number, number] };

const FALLBACK = ["#d9dde0", "#3a6ea5", "#c0392b", "#2f7d5b", "#d9a441", "#7d4fa6", "#4d575e"];
const GAP = 6; // mm between copies, roughly what the arranger leaves

/** Tipped around X, then Y, then turned around Z, as the slicer does it. */
function eulerOf(t: Turn) {
  const r = THREE.MathUtils.degToRad;
  return new THREE.Euler(r(t.x ?? 0), r(t.y ?? 0), r(t.z ?? 0), "ZYX");
}

/** Turn a group whose contents are centred on its origin, then put the middle of its footprint at (x, y) and its lowest point at z. */
function placeTurned(g: THREE.Group, t: Turn, x: number, y: number, z: number) {
  g.rotation.copy(eulerOf(t));
  g.position.set(0, 0, 0);
  g.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(g, true);
  const c = box.getCenter(new THREE.Vector3());
  g.position.set(x - c.x, y - c.y, z - box.min.z);
}

function bytesOf(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/** Packed u16 positions back to millimetres. */
function decodePositions(o: PreviewData["objects"][number]): Float32Array {
  const q = new Uint16Array(bytesOf(o.positions));
  const out = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) out[i] = o.origin[i % 3] + q[i] * o.step[i % 3];
  return out;
}

/** PEI-gold texture with a 10 mm grid, matching the app's plate motif. */
function plateTexture(width: number, depth: number): THREE.CanvasTexture {
  const px = 4; // pixels per mm, capped below
  const scale = Math.min(px, 2048 / Math.max(width, depth));
  const c = document.createElement("canvas");
  c.width = Math.round(width * scale);
  c.height = Math.round(depth * scale);
  const g = c.getContext("2d")!;
  g.fillStyle = "#b8873b";
  g.fillRect(0, 0, c.width, c.height);
  // speckle of the textured PEI
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "rgba(255, 226, 170, 0.35)";
  for (let i = 0; i < (c.width * c.height) / 60; i++) g.fillRect(rnd() * c.width, rnd() * c.height, 1.2, 1.2);
  g.strokeStyle = "rgba(60, 40, 10, 0.18)";
  g.lineWidth = 1;
  for (let mm = 10; mm < width; mm += 10) {
    g.beginPath();
    g.moveTo(mm * scale, 0);
    g.lineTo(mm * scale, c.height);
    g.stroke();
  }
  for (let mm = 10; mm < depth; mm += 10) {
    g.beginPath();
    g.moveTo(0, mm * scale);
    g.lineTo(c.width, mm * scale);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export default function PlatePreview({ jobId, plate, printerId, source, colorFor, transform, note, hidden, rotations, onLayFace, onMove }: Props) {
  const [picking, setPicking] = useState(false);
  const [moving, setMoving] = useState(false);
  const [offPlate, setOffPlate] = useState(false);
  const [placedSize, setPlacedSize] = useState<number[] | null>(null);
  const fitted = useRef("");
  // Sliced: support paths from the G-code, `[z, x, y, x, y, …]` in 1/100 mm.
  const [showSupports, setShowSupports] = useState(false);
  const [supports, setSupports] = useState<number[][] | null>(null);
  const [supportsError, setSupportsError] = useState<string | null>(null);
  useEffect(() => {
    setSupports(null);
    setShowSupports(false);
  }, [jobId, plate, source]);
  useEffect(() => {
    if (!showSupports || supports) return;
    let cancelled = false;
    setSupportsError(null);
    api
      .get<{ paths: number[][] }>(`jobs/${jobId}/supports`)
      .then((d) => !cancelled && setSupports(d.paths))
      .catch((e) => !cancelled && setSupportsError((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [showSupports, supports, jobId]);
  const host = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<PreviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const three = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    models: THREE.Group;
    render: () => void;
    fit: (top?: boolean) => void;
    overlay: THREE.Group;
  } | null>(null);

  // ---------------------------------------------------------------- fetch
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const q = new URLSearchParams();
    if (plate) q.set("plate", String(plate));
    if (printerId) q.set("printer_id", printerId);
    if (source) q.set("source", source);
    api
      .get<PreviewData>(`jobs/${jobId}/preview?${q}`)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [jobId, plate, printerId, source]);

  // Geometry is decoded once per response.
  const geometries = useMemo(() => {
    if (!data) return [];
    return data.objects.map((o) => {
      const buf = bytesOf(o.indices);
      const g = creasedGeometry(decodePositions(o), o.index_bits === 16 ? new Uint16Array(buf) : new Uint32Array(buf));
      g.computeBoundingBox();
      return g;
    });
  }, [data]);

  // ---------------------------------------------------------------- scene setup (per bed)
  useEffect(() => {
    if (!data || !host.current) return;
    const el = host.current;
    const bed = data.bed;
    // Without WebGL (old phones, locked-down browsers) three.js throws; show
    // a message instead of taking the whole page down.
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setError(tr("this browser can't show 3D (WebGL is off or unsupported)"));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a3a, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(bed.width * 0.2, -bed.depth * 0.6, bed.height * 1.6);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(-bed.width, bed.depth * 1.5, bed.height);
    scene.add(fill);

    // Build plate
    const shape = new THREE.Shape(bed.shape.map(([x, y]) => new THREE.Vector2(x, y)));
    const plateGeo = new THREE.ShapeGeometry(shape);
    // UVs across the bed rectangle
    const uv = plateGeo.attributes.uv as THREE.BufferAttribute;
    const pos = plateGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / bed.width, pos.getY(i) / bed.depth);
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture(bed.width, bed.depth), roughness: 0.9, metalness: 0.05 });
    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.position.z = -0.2;
    scene.add(plateMesh);
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(bed.width + 12, bed.depth + 12, 4),
      new THREE.MeshStandardMaterial({ color: 0x23292e, roughness: 0.7 }),
    );
    frame.position.set(bed.width / 2, bed.depth / 2, -2.3);
    scene.add(frame);
    // Faint build volume outline
    const vol = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(bed.width, bed.depth, bed.height)),
      new THREE.LineBasicMaterial({ color: 0x8a949b, transparent: true, opacity: 0.28 }),
    );
    vol.position.set(bed.width / 2, bed.depth / 2, bed.height / 2);
    scene.add(vol);

    const models = new THREE.Group();
    scene.add(models);
    const overlay = new THREE.Group();
    scene.add(overlay);

    const camera = new THREE.PerspectiveCamera(35, el.clientWidth / el.clientHeight, 1, 10000);
    camera.up.set(0, 0, 1);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.screenSpacePanning = true;

    const render = () => renderer.render(scene, camera);
    const fit = (top = false) => {
      const box = new THREE.Box3().setFromObject(models);
      const bedCenter = new THREE.Vector3(bed.width / 2, bed.depth / 2, 0);
      const span = Math.max(bed.width, bed.depth);
      // Frame the whole plate, nudged towards the models; small models get
      // a closer view so they don't disappear on a big plate.
      let target = bedCenter.clone();
      let dist = span * 1.3;
      if (!box.isEmpty()) {
        const c = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const extent = Math.max(size.x, size.y, size.z * 1.4);
        target = c.clone().setZ(size.z * 0.35).lerp(bedCenter, extent < span * 0.35 ? 0.15 : 0.5);
        dist = Math.min(span * 1.3, Math.max(extent * 2.6, span * 0.55));
      }
      controls.target.copy(target);
      if (top) camera.position.set(target.x, target.y - 0.01, dist * 1.25);
      else camera.position.set(target.x + dist * 0.12, target.y - dist * 0.82, dist * 0.6);
      camera.lookAt(target);
      controls.update();
      render();
    };
    controls.addEventListener("change", render);

    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    });
    ro.observe(el);

    three.current = { renderer, scene, camera, controls, models, render, fit, overlay };
    return () => {
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          (Array.isArray(m.material) ? m.material : [m.material]).forEach((mat) => {
            (mat as THREE.MeshStandardMaterial).map?.dispose();
            mat.dispose();
          });
          if (m.geometry && !geometries.includes(m.geometry)) m.geometry.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      three.current = null;
    };
    // geometries are tied to data
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => () => geometries.forEach((g) => g.dispose()), [geometries]);

  // ---------------------------------------------------------------- models (colours, copies, transforms)
  const layout = useMemo(() => {
    if (!data) return null;
    if (data.kind === "layout") {
      const [x0, y0, z0, x1, y1, z1] = data.bounds;
      return { copies: [] as [number, number][], size: [x1 - x0, y1 - y0, z1 - z0], extent: [x1 - x0, y1 - y0], fits: true, s: 1, rot: 0 };
    }
    const s = (transform?.scale_percent ?? 100) / 100;
    const rot = (((transform?.rotate_z ?? 0) % 360) + 360) % 360;
    const turn: Turn = { x: transform?.rotate_x ?? 0, y: transform?.rotate_y ?? 0, z: rot };
    const n = Math.max(1, transform?.copies ?? 1);
    const [x0, y0, z0, x1, y1, z1] = data.bounds;
    // Turning a box makes a bigger box; measure the turned points instead.
    const m = new THREE.Matrix4().makeRotationFromEuler(eulerOf(turn)).multiply(new THREE.Matrix4().makeScale(s, s, s));
    const box = new THREE.Box3();
    if (turn.x || turn.y || turn.z) {
      const p = new THREE.Vector3();
      for (const g of geometries) {
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) box.expandByPoint(p.fromBufferAttribute(pos, i).applyMatrix4(m));
      }
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)).applyMatrix4(m);
    const sz = box.getSize(new THREE.Vector3());
    const [w, d, h] = [sz.x, sz.y, sz.z];
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const ext: [number, number] = [cols * w + (cols - 1) * GAP, rows * d + (rows - 1) * GAP];
    const cx = data.bed.width / 2;
    const cy = data.bed.depth / 2;
    const copies: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const inRow = r === rows - 1 ? n - r * cols : cols;
      const rowW = inRow * w + (inRow - 1) * GAP;
      copies.push([cx - rowW / 2 + w / 2 + c * (w + GAP), cy + ext[1] / 2 - d / 2 - r * (d + GAP)]);
    }
    const move: [number, number] = [transform?.move_x ?? 0, transform?.move_y ?? 0];
    if (n === 1) copies[0] = [cx + move[0], cy + move[1]];
    const fits = ext[0] <= data.bed.width && ext[1] <= data.bed.depth && h <= data.bed.height;
    return { copies, size: [w, d, h], extent: ext, fits, s, rot, turn, move };
  }, [data, geometries, transform?.scale_percent, transform?.rotate_z, transform?.rotate_x, transform?.rotate_y, transform?.copies, transform?.move_x, transform?.move_y]);

  useEffect(() => {
    const t = three.current;
    if (!t || !data || !layout) return;
    t.models.clear();
    const material = (o: PreviewData["objects"][number], i: number) =>
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(colorFor?.(o.filament, o.color) ?? o.color ?? FALLBACK[(o.filament - 1 + i) % FALLBACK.length]),
        roughness: 0.55,
        metalness: 0.02,
        // See-through while supports are shown, so the ones under overhangs show.
        ...(showSupports && supports?.length ? { transparent: true, opacity: 0.35, depthWrite: false } : {}),
      });
    if (data.kind === "layout") {
      // Each object (all its filament parts) is a group that turns about the middle of its box.
      const groups = new Map<string, { g: THREE.Group; box: THREE.Box3; id: string }>();
      data.objects.forEach((o, i) => {
        if (hidden?.includes(o.object_id)) return;
        const mesh = new THREE.Mesh(geometries[i], material(o, i));
        mesh.userData.objectId = o.object_id;
        const key = `${o.object_id}/${o.instance}`;
        let entry = groups.get(key);
        if (!entry) {
          entry = { g: new THREE.Group(), box: new THREE.Box3(), id: o.object_id };
          groups.set(key, entry);
        }
        geometries[i].computeBoundingBox();
        entry.box.union(geometries[i].boundingBox!);
        entry.g.add(mesh);
      });
      // Like the slicer: the footprint's middle stays put (plus the move) and the lowest point keeps its height.
      for (const { g, box, id } of groups.values()) {
        const c = box.getCenter(new THREE.Vector3());
        const turn = rotations?.[id] ?? {};
        const move: [number, number] = [turn.dx ?? 0, turn.dy ?? 0];
        g.children.forEach((m) => m.position.set(-c.x, -c.y, -c.z));
        placeTurned(g, turn, c.x + move[0], c.y + move[1], box.min.z);
        g.userData.turned = true;
        g.userData.movable = { id, move } satisfies Movable;
        t.models.add(g);
      }
    } else {
      const mats = data.objects.map((o, i) => material(o, i));
      for (const [x, y] of layout.copies) {
        const g = new THREE.Group();
        const inner = new THREE.Group();
        data.objects.forEach((_, i) => inner.add(new THREE.Mesh(geometries[i], mats[i])));
        inner.scale.setScalar(layout.s);
        g.add(inner);
        placeTurned(g, layout.turn ?? {}, x, y, 0);
        g.userData.turned = true;
        // Copies are laid out by the slicer; one model can be moved.
        if (layout.copies.length === 1 && layout.move) g.userData.movable = { id: null, move: layout.move } satisfies Movable;
        g.children[0].children.forEach((m) => (m.userData.objectId = null));
        t.models.add(g);
      }
    }
    // Anything past the plate's edge (0.5 mm slack)?
    const all = new THREE.Box3().setFromObject(t.models, true);
    setOffPlate(!all.isEmpty() && (all.min.x < -0.5 || all.min.y < -0.5 || all.max.x > data.bed.width + 0.5 || all.max.y > data.bed.depth + 0.5));
    const placed = all.getSize(new THREE.Vector3());
    setPlacedSize(data.kind === "layout" && !all.isEmpty() ? [placed.x, placed.y, placed.z] : null);
    // Frame the view when the model changes, not after every move or turn.
    const view = `${data.bounds.join()}/${data.kind === "model" ? `${layout.s}/${layout.copies.length}` : ""}`;
    if (fitted.current !== view) {
      fitted.current = view;
      t.fit();
    } else t.render();
  }, [data, layout, geometries, colorFor, hidden?.join(), JSON.stringify(rotations ?? {}), showSupports && !!supports?.length]);

  // Supports as lines, one layer above the other.
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    t.overlay.children.forEach((o) => {
      const l = o as THREE.LineSegments;
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    });
    t.overlay.clear();
    if (showSupports && supports?.length) {
      let n = 0;
      for (const p of supports) n += Math.max(0, (p.length - 1) / 2 - 1);
      const pos = new Float32Array(n * 6);
      let k = 0;
      for (const p of supports) {
        const z = p[0] / 100;
        for (let i = 1; i + 3 < p.length; i += 2) {
          pos.set([p[i] / 100, p[i + 1] / 100, z, p[i + 2] / 100, p[i + 3] / 100, z], k);
          k += 6;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      t.overlay.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x3fbf4f })));
    }
    t.render();
  }, [showSupports, supports, data]);

  // ---------------------------------------------------------------- lay on face
  // A tap (not a drag) on a model while picking: turn it so that face points down.
  useEffect(() => {
    const t = three.current;
    if (!t || !picking || !onLayFace) return;
    const el = t.renderer.domElement;
    let start: [number, number] | null = null;
    const down = (e: PointerEvent) => (start = [e.clientX, e.clientY]);
    const up = (e: PointerEvent) => {
      if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 6) return;
      const r = el.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), t.camera);
      const hit = ray.intersectObject(t.models, true).find((h) => h.face && "objectId" in h.object.userData);
      if (!hit?.face) return;
      t.models.updateMatrixWorld(true);
      const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      let holder: THREE.Object3D | null = hit.object;
      while (holder && !holder.userData.turned) holder = holder.parent;
      const current = holder ? holder.quaternion.clone() : new THREE.Quaternion();
      const turned = new THREE.Quaternion().setFromUnitVectors(normal, new THREE.Vector3(0, 0, -1)).multiply(current);
      const e3 = new THREE.Euler().setFromQuaternion(turned, "ZYX");
      const deg = (v: number) => {
        const d = Math.round(THREE.MathUtils.radToDeg(v) * 100) / 100;
        return ((d % 360) + 360) % 360;
      };
      setPicking(false);
      onLayFace(hit.object.userData.objectId as string | null, { x: deg(e3.x), y: deg(e3.y), z: deg(e3.z) });
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.style.cursor = "crosshair";
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      el.style.cursor = "";
    };
  }, [picking, onLayFace, data]);

  // ---------------------------------------------------------------- move
  // While moving, a drag that starts on an object moves it across the plate;
  // a drag anywhere else still turns the view. Listening on the holder while
  // capturing runs before OrbitControls, so the view stays still.
  useEffect(() => {
    const t = three.current;
    const holderEl = host.current;
    if (!t || !holderEl || !moving || !onMove) return;
    const canvas = t.renderer.domElement;
    let drag: { groups: THREE.Object3D[]; from: THREE.Vector3[]; start: THREE.Vector3; plane: THREE.Plane; pointer: number; movable: Movable } | null = null;
    const ray = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const rc = new THREE.Raycaster();
      rc.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), t.camera);
      return rc;
    };
    const down = (e: PointerEvent) => {
      if (e.target !== canvas || drag) return;
      const hit = ray(e).intersectObject(t.models, true)[0];
      let top: THREE.Object3D | null = hit?.object ?? null;
      while (top && top.parent !== t.models) top = top.parent;
      const movable = top?.userData.movable as Movable | undefined;
      if (!hit || !movable) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      const groups = t.models.children.filter((g) => (g.userData.movable as Movable | undefined)?.id === movable.id);
      drag = { groups, from: groups.map((g) => g.position.clone()), start: hit.point.clone(), plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), -hit.point.z), pointer: e.pointerId, movable };
      canvas.setPointerCapture(e.pointerId);
    };
    const step = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.pointer) return null;
      e.stopImmediatePropagation();
      const p = ray(e).ray.intersectPlane(drag.plane, new THREE.Vector3());
      return p ? p.sub(drag.start) : null;
    };
    const move = (e: PointerEvent) => {
      const d = step(e);
      if (!d || !drag) return;
      drag.groups.forEach((g, i) => g.position.set(drag!.from[i].x + d.x, drag!.from[i].y + d.y, drag!.from[i].z));
      t.render();
    };
    const up = (e: PointerEvent) => {
      const d = step(e);
      if (!drag) return;
      const { movable } = drag;
      drag = null;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      if (!d || Math.hypot(d.x, d.y) < 0.05) return;
      const r = (v: number) => Math.round(v * 10) / 10;
      onMove([{ id: movable.id, dx: r(movable.move[0] + d.x), dy: r(movable.move[1] + d.y) }]);
    };
    const opts = { capture: true };
    holderEl.addEventListener("pointerdown", down, opts);
    holderEl.addEventListener("pointermove", move, opts);
    holderEl.addEventListener("pointerup", up, opts);
    holderEl.addEventListener("pointercancel", up, opts);
    canvas.style.cursor = "grab";
    return () => {
      holderEl.removeEventListener("pointerdown", down, opts);
      holderEl.removeEventListener("pointermove", move, opts);
      holderEl.removeEventListener("pointerup", up, opts);
      holderEl.removeEventListener("pointercancel", up, opts);
      canvas.style.cursor = "";
    };
  }, [moving, onMove, data]);

  /** Lay the objects out in rows across the middle of the plate, GAP apart, as they stand now. */
  const arrange = () => {
    const t = three.current;
    if (!t || !data || !onMove) return;
    const items = new Map<string | null, { box: THREE.Box3; move: [number, number] }>();
    for (const g of t.models.children) {
      const m = g.userData.movable as Movable | undefined;
      if (!m) continue;
      const b = new THREE.Box3().setFromObject(g, true);
      const e = items.get(m.id);
      if (e) e.box.union(b);
      else items.set(m.id, { box: b, move: m.move });
    }
    const list = [...items].map(([id, { box, move }]) => ({ id, move, w: box.max.x - box.min.x, d: box.max.y - box.min.y, cx: (box.min.x + box.max.x) / 2, cy: (box.min.y + box.max.y) / 2 }));
    if (!list.length) return;
    list.sort((a, b) => b.d - a.d || b.w - a.w);
    const rows: { items: typeof list; w: number; d: number }[] = [];
    for (const it of list) {
      const row = rows[rows.length - 1];
      if (row && row.w + GAP + it.w <= data.bed.width - 2 * GAP) {
        row.items.push(it);
        row.w += GAP + it.w;
        row.d = Math.max(row.d, it.d);
      } else rows.push({ items: [it], w: it.w, d: it.d });
    }
    const depth = rows.reduce((s, r) => s + r.d, 0) + GAP * (rows.length - 1);
    const r = (v: number) => Math.round(v * 10) / 10;
    const moves: { id: string | null; dx: number; dy: number }[] = [];
    let top = data.bed.depth / 2 + depth / 2;
    for (const row of rows) {
      let x = data.bed.width / 2 - row.w / 2;
      for (const it of row.items) {
        const [tx, ty] = [x + it.w / 2, top - row.d / 2];
        moves.push({ id: it.id, dx: r(it.move[0] + tx - it.cx), dy: r(it.move[1] + ty - it.cy) });
        x += it.w + GAP;
      }
      top -= row.d + GAP;
    }
    onMove(moves);
  };
  const canMove = !!onMove && !!data && (data.kind === "layout" || (layout?.copies.length ?? 0) === 1);

  // ---------------------------------------------------------------- UI
  // Help texts can be closed; a closed one stays closed (kept in this browser).
  const [closedHints, setClosedHints] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("preview-hints-closed") ?? "[]");
    } catch {
      return [];
    }
  });
  const [closedNote, setClosedNote] = useState("");
  const hint = (key: string | null, text: string) => {
    if (key ? closedHints.includes(key) : closedNote === text) return null;
    const close = () => {
      if (!key) return setClosedNote(text);
      const next = [...closedHints, key];
      setClosedHints(next);
      try {
        localStorage.setItem("preview-hints-closed", JSON.stringify(next));
      } catch {
        /* private mode: closed for now only */
      }
    };
    return (
      <div className="preview-hint">
        <span>{text}</span>
        <button type="button" className="preview-hint-close" aria-label={tr("Close")} onClick={close}>
          ×
        </button>
      </div>
    );
  };
  const size = placedSize ?? layout?.size;
  const count = data ? (data.kind === "model" ? (layout?.copies.length ?? 1) : new Set(data.objects.map((o) => o.instance)).size) : 0;

  return (
    <figure className="preview">
      <div className="preview-canvas" ref={host} aria-label={tr("3D preview of the build plate. Drag to rotate, pinch to zoom.")}>
        {loading && <div className="preview-msg">{tr("Loading preview…")}</div>}
        {error && !loading && <div className="preview-msg">{tr("Preview not available: {0}", [error])}</div>}
        {picking && hint("lay-face", tr("Tap the face that should lie on the plate"))}
        {moving && hint("move", tr("Drag an object to move it. Drag elsewhere to turn the view."))}
        {showSupports &&
          (supportsError || (supports && !supports.length) || !supports) &&
          hint(null, supportsError ? tr("Supports not available: {0}", [supportsError]) : !supports ? tr("Loading supports…") : tr("This print has no supports."))}
      </div>
      {data && !error && (
        <div className="preview-tools">
          {source === "sliced" && (
            <button type="button" className="btn small" aria-pressed={showSupports} onClick={() => setShowSupports((v) => !v)}>
              {tr("Supports")}
            </button>
          )}
          {onLayFace && (
            <button type="button" className="btn small" aria-pressed={picking} onClick={() => (setMoving(false), setPicking((p) => !p))}>
              {picking ? tr("Cancel") : tr("Lay on face")}
            </button>
          )}
          {canMove && (
            <button type="button" className="btn small" aria-pressed={moving} onClick={() => (setPicking(false), setMoving((m) => !m))}>
              {moving ? tr("Done") : tr("Move")}
            </button>
          )}
          {canMove && (
            <button type="button" className="btn small" onClick={arrange}>
              {data.kind === "model" ? tr("Centre") : tr("Arrange")}
            </button>
          )}
          <button type="button" className="btn small" onClick={() => three.current?.fit(true)}>
            {tr("Top")}
          </button>
          <button type="button" className="btn small" onClick={() => three.current?.fit(false)}>
            {tr("Reset")}
          </button>
        </div>
      )}
      {data && size && (
        <figcaption className="preview-caption">
          <span className="num">
            {data.kind === "layout" && count > 1 ? tr("{0} objects, together ", [count]) : ""}
            {Math.round(size[0])} × {Math.round(size[1])} × {Math.round(size[2])} mm
            {data.kind === "model" && count > 1 ? tr(" each, {0} copies", [count]) : ""}
          </span>
          <span className="faint num">
            {tr(" on a {0} × {1} mm plate", [Math.round(data.bed.width), Math.round(data.bed.depth)])}
          </span>
          {layout && !layout.fits && <span className="preview-warn">{tr("Too big for the plate at this size.")}</span>}
          {offPlate && (layout?.fits ?? true) && <span className="preview-warn">{data.kind === "model" ? tr("The model is off the plate. Move it back or press Centre.") : tr("Part of the print is off the plate. Move it back or press Arrange.")}</span>}
          {note && <span className="faint preview-note">{note}</span>}
        </figcaption>
      )}
    </figure>
  );
}
