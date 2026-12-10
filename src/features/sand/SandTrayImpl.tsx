import { SkImage } from '@shopify/react-native-skia';
import { Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, StyleSheet, View } from 'react-native';

import { GrainFeel, grainTick, thump } from '@/lib/haptics';
import { colors, radii } from '@/theme';
import { CameraAngles, makeCamera, MAX_PITCH, unproject } from './engine/camera';
import { Grains, ParticleKind } from './engine/Grains';
import type { MouldShape } from './engine/moulds';
import { ObjectKind, Objects, SandObject } from './engine/Objects';
import { FieldSnapshot, SandField } from './engine/SandField';
import { LoopId, SandAudio } from './sandAudio';
import { EMPTY_LAYERS, makeTrayImage, SandScene, SceneLayers } from './SandScene';
import type { SavedTray } from './savedTray';
import { buildLayers, Ripple, stepRipples } from './sceneLayers';
import { SAND_TYPES, SandTypeId } from './sandTypes';

export type SandTool = 'finger' | 'rake' | 'hand' | 'bucket' | 'palm' | 'pour' | 'water' | 'mould' | 'objects';
export type SandBrush = 'fine' | 'medium' | 'wide';

export type SandTrayHandle = {
  /** Level the tray with an animated sweep (also clears away objects). */
  smooth: () => void;
  /** Restore the tray to how it was before the last action. */
  undo: () => void;
  /** Turn the 3D view by `radians`. */
  turn: (radians: number) => void;
  /** A copy of the tray, to keep in the garden. */
  capture: () => SavedTray | null;
  /** Replace the tray with a saved one. */
  load: (tray: SavedTray) => void;
};

export type SandTrayProps = {
  tool: SandTool;
  brush: SandBrush;
  sandType: SandTypeId;
  mould: MouldShape;
  objectKind: ObjectKind;
  haptics: boolean;
  sound: boolean;
  /** Show the tray in tilted 3D instead of from straight above. */
  view3d: boolean;
  onStrokeStart?: () => void;
  /** Called whenever the undo history changes size. */
  onHistoryChange?: (canUndo: boolean) => void;
  /** A short message explaining what the sand just did (e.g. dry sand won't hold a mould). */
  onHint?: (message: string) => void;
  /** How full the bucket is, 0..1. */
  onBucketChange?: (fill: number) => void;
  ref?: Ref<SandTrayHandle>;
};

/** Fingertip radius in grid cells. */
const BRUSH_RADIUS: Record<SandBrush, number> = { fine: 2.2, medium: 3.2, wide: 4.6 };
/** Mould and bucket radius in points. */
const MOULD_RADIUS: Record<SandBrush, number> = { fine: 22, medium: 32, wide: 46 };
const MOULD_HEIGHT = 0.3;
const RAKE_TINES = 5;
const MAX_UNDO = 12;
/** Target number of grid cells; keeps the simulation cheap on any screen size. */
const TARGET_CELLS = 24000;
const SWEEP_SECONDS = 1.1;
/** Poured sand and water land this far above the fingertip, so the stream is visible. */
const POUR_OFFSET = 30;
/** Sand a digging hand lifts per frame. */
const HAND_RATE = 0.11;
/** Frames for a bucket to fill, and for poured-out sand to leave it. */
const BUCKET_FILL_FRAMES = 16;
const DUMP_FRAMES = 24;
/** Damp enough to turn out of a bucket as a castle. */
const CASTLE_WETNESS = 0.25;
/** Run the slow drying step this often while sand is damp but nothing else moves. */
const DRY_INTERVAL_MS = 330;
/** Tilt of the 3D view. */
const PITCH_3D = 0.85;

/** Per-frame flow for each size: how many drops or grains, and how much each carries. */
const WATER_FLOW: Record<SandBrush, { count: number; mass: number; spread: number; burst: number }> = {
  fine: { count: 3, mass: 0.0028, spread: 0.6, burst: 0 },
  medium: { count: 8, mass: 0.0055, spread: 1.1, burst: 0 },
  wide: { count: 16, mass: 0.011, spread: 2.2, burst: 130 },
};
const SAND_FLOW: Record<SandBrush, { count: number; mass: number; spread: number }> = {
  fine: { count: 4, mass: 0.005, spread: 0.5 },
  medium: { count: 8, mass: 0.0065, spread: 0.9 },
  wide: { count: 16, mass: 0.009, spread: 1.8 },
};

/** Wall-clock milliseconds; only ever called from event handlers and the frame loop. */
const clock = () => Date.now();
/** Random 0..1 for natural variation; only called from the frame loop and handlers. */
const jitter = () => Math.random();

/** Grid cell size in points for a tray of this size. */
function cellSizeFor(width: number, height: number) {
  return Math.max(2.5, Math.sqrt((width * height) / TARGET_CELLS));
}

type Frame = { image: SkImage | null; wetImage: SkImage | null; time: number; layers: SceneLayers; angles: CameraAngles | null };
const EMPTY_FRAME: Frame = { image: null, wetImage: null, time: 0, layers: EMPTY_LAYERS, angles: null };

type Snapshot = { field: FieldSnapshot; objects: SandObject[] };

type Stroke = {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  /** Height the tool presses down from; follows the terrain. */
  surface: number;
  lastHaptic: number;
  lastSound: number;
  /** Which way a digging hand throws its sand. */
  throwX: number;
  throwY: number;
  dragging: SandObject | null;
  /** Two fingers on the tray: turning the 3D view instead of using the tool. */
  orbit: { x: number; y: number } | null;
};

const ACCESSIBILITY_HINTS: Record<SandTool, string> = {
  finger: 'Drag your finger through the sand to draw',
  rake: 'Drag to rake parallel lines',
  hand: 'Hold to dig a hole; the sand is thrown aside',
  bucket: 'Hold to fill the bucket, then tap somewhere to tip it out',
  palm: 'Drag to smooth the sand flat',
  pour: 'Hold to pour a stream of sand',
  water: 'Hold to pour water',
  mould: 'Tap to turn out a sand mould',
  objects: 'Tap to drop an object, or drag one through the sand',
};

export default function SandTrayImpl({
  tool,
  brush,
  sandType,
  mould,
  objectKind,
  haptics,
  sound,
  view3d,
  onStrokeStart,
  onHistoryChange,
  onHint,
  onBucketChange,
  ref,
}: SandTrayProps) {
  const [layout, setLayout] = useState<{ width: number; height: number } | null>(null);
  const [frame, setFrame] = useState<Frame>(EMPTY_FRAME);

  const field = useRef<SandField | null>(null);
  const cell = useRef(3);
  const grains = useRef(new Grains());
  const objects = useRef(new Objects());
  const ripples = useRef<Ripple[]>([]);
  const audio = useRef<SandAudio | null>(null);
  const history = useRef<Snapshot[]>([]);
  const raf = useRef<number | null>(null);
  const slowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touching = useRef(false);
  const sweeping = useRef(false);
  const needsDraw = useRef(false);
  const lastDry = useRef(0);
  const lastRipple = useRef(0);
  const dump = useRef({ x: 0, y: 0, remaining: 0, rate: 0 });
  const bucket = useRef({ load: 0, wetness: 0, capacity: 1 });
  const cam = useRef({ pitch: 0, yaw: 0, targetPitch: 0, targetYaw: 0 });
  const stroke = useRef<Stroke>({
    x: 0,
    y: 0,
    dirX: 0,
    dirY: 0,
    surface: 0.5,
    lastHaptic: 0,
    lastSound: 0,
    throwX: 1,
    throwY: 0,
    dragging: null,
    orbit: null,
  });
  // What is on screen now, and GPU images retired from it (disposed a few frames later).
  const shown = useRef<{ image: SkImage | null; wetImage: SkImage | null; wetVersion: number }>({
    image: null,
    wetImage: null,
    wetVersion: -1,
  });
  const retired = useRef<SkImage[]>([]);
  // A saved tray asked for before the tray had a size; loaded once it does.
  const pendingLoad = useRef<SavedTray | null>(null);

  const material = SAND_TYPES[sandType];
  // Latest props for use inside the animation loop and touch handlers.
  const latest = useRef({ tool, brush, material, mould, objectKind, haptics, view3d, onStrokeStart, onHistoryChange, onHint, onBucketChange });
  useEffect(() => {
    latest.current = { tool, brush, material, mould, objectKind, haptics, view3d, onStrokeStart, onHistoryChange, onHint, onBucketChange };
  });

  const getAudio = () => {
    audio.current ??= new SandAudio();
    return audio.current;
  };

  /** The 3D camera right now, or null while the view is flat. */
  const camera = () => {
    const f = field.current;
    const { pitch, yaw } = cam.current;
    if (!f || !layout || pitch < 0.003) return null;
    return makeCamera({ pitch, yaw }, layout.width, layout.height, cell.current);
  };

  const draw = (now: number) => {
    const f = field.current;
    if (!f) return;
    const current = shown.current;

    const image = makeTrayImage(f.cols, f.rows, f.encode());
    if (current.image) retired.current.push(current.image);
    current.image = image;
    if (current.wetVersion !== f.wetVersion || !current.wetImage) {
      if (current.wetImage) retired.current.push(current.wetImage);
      current.wetImage = makeTrayImage(f.cols, f.rows, f.encodeWet());
      current.wetVersion = f.wetVersion;
    }

    const { pitch, yaw } = cam.current;
    const layers = buildLayers(f, objects.current, grains.current, ripples.current, cell.current, camera(), pitch, yaw);
    setFrame({
      image,
      wetImage: current.wetImage,
      time: now / 1000,
      layers,
      angles: pitch >= 0.003 ? { pitch, yaw } : null,
    });
    while (retired.current.length > 4) retired.current.shift()?.dispose();
  };

  /** Feel and sound of the sand under a point. */
  const feelAt = (x: number, y: number): GrainFeel => {
    const wet = field.current?.wetAt(x, y) ?? 0;
    return wet > 0.4 ? 'wet' : latest.current.material.texture;
  };
  const frictionAt = (x: number, y: number): LoopId =>
    (field.current?.wetAt(x, y) ?? 0) > 0.4 ? 'wet' : latest.current.material.id;

  const tickHaptic = (now: number, x: number, y: number, interval: number) => {
    const s = stroke.current;
    if (!latest.current.haptics || now - s.lastHaptic < interval) return;
    s.lastHaptic = now;
    grainTick(feelAt(x, y));
  };

  const addRipple = (x: number, y: number, strength: number, now: number, minGap = 0) => {
    if (now - lastRipple.current < minGap) return;
    lastRipple.current = now;
    ripples.current.push({ x, y, age: 0, strength });
  };

  const setBucket = (load: number, wetness: number) => {
    bucket.current.load = load;
    bucket.current.wetness = wetness;
    latest.current.onBucketChange?.(Math.min(1, load / bucket.current.capacity));
  };

  const tick = () => {
    raf.current = null;
    const f = field.current;
    if (!f) return;
    const now = clock();
    const s = stroke.current;
    const { tool, brush, material, haptics } = latest.current;
    const sfx = getAudio();
    const c = cell.current;
    const radius = BRUSH_RADIUS[brush];

    // Ease the camera toward where it is heading.
    const k = cam.current;
    if (Math.abs(k.targetPitch - k.pitch) > 0.002 || Math.abs(k.targetYaw - k.yaw) > 0.002) {
      k.pitch += (k.targetPitch - k.pitch) * 0.12;
      k.yaw += (k.targetYaw - k.yaw) * 0.12;
      needsDraw.current = true;
    } else {
      k.pitch = k.targetPitch;
      k.yaw = k.targetYaw;
    }

    if (sweeping.current) {
      const rowsPerFrame = Math.max(1, Math.ceil(f.rows / (SWEEP_SECONDS * 60)));
      if (f.stepSweep(rowsPerFrame)) sweeping.current = false;
      sfx.drive(material.id, 0.5, now);
      needsDraw.current = true;
    }

    if (touching.current && !s.orbit) {
      if (tool === 'hand') {
        // Cupped fingers scoop sand and toss it aside, so the hole keeps getting deeper.
        const r = radius * 1.4;
        const got = f.scoop(s.x, s.y, r, HAND_RATE);
        if (got > 0) {
          // Each handful lands a little differently, building a broad spoil heap.
          const reach = (r * 2.6 + 3) * (0.8 + jitter() * 0.45);
          const side = (jitter() - 0.5) * r * 1.6;
          const tx = s.x + s.throwX * reach - s.throwY * side;
          const ty = s.y + s.throwY * reach + s.throwX * side;
          grains.current.toss(s.x, s.y, tx, ty, r * 0.8, 6, got / 6, 16);
          sfx.drive(frictionAt(s.x, s.y), 0.3, now);
          if (now - s.lastSound > 380) {
            s.lastSound = now;
            sfx.play('scoop', 0.5);
          }
          tickHaptic(now, s.x, s.y, material.hapticInterval * 1.5);
          objects.current.push(s.x, s.y, r, f);
          needsDraw.current = true;
        }
      } else if (tool === 'bucket') {
        const b = bucket.current;
        if (b.load < b.capacity) {
          const r = (MOULD_RADIUS[brush] / c) * 0.8;
          const wet = f.wetAround(s.x, s.y, r);
          const got = f.scoop(s.x, s.y, r, Math.min(b.capacity - b.load, b.capacity / BUCKET_FILL_FRAMES));
          if (got > 0) {
            const load = b.load + got;
            setBucket(load, (b.wetness * b.load + wet * got) / load);
            sfx.drive(frictionAt(s.x, s.y), 0.3, now);
            tickHaptic(now, s.x, s.y, material.hapticInterval * 1.6);
            if (b.load >= b.capacity * 0.999) {
              if (haptics) thump('light');
              sfx.play('scoop', 0.6);
              latest.current.onHint?.('Bucket full. Tap anywhere to tip it out.');
            }
            needsDraw.current = true;
          }
        }
      } else if (tool === 'pour') {
        const flow = SAND_FLOW[brush];
        grains.current.pour(s.x, s.y - POUR_OFFSET / c, flow.spread, flow.count, flow.mass, ParticleKind.Sand);
        sfx.drive('pour', 0.22 + flow.count * 0.012, now);
        tickHaptic(now, s.x, s.y, 120);
      } else if (tool === 'water') {
        const flow = WATER_FLOW[brush];
        grains.current.pour(s.x, s.y - POUR_OFFSET / c, flow.spread, flow.count, flow.mass, ParticleKind.Water);
        sfx.drive(brush === 'wide' ? 'gush' : 'trickle', brush === 'fine' ? 0.25 : 0.4, now);
      }
    }

    const d = dump.current;
    if (d.remaining > 0) {
      // Sand pours out of the tipped bucket.
      const amount = Math.min(d.remaining, d.rate);
      grains.current.pour(d.x, d.y, radius * 0.6, 14, amount / 14, ParticleKind.Sand);
      d.remaining -= amount;
      if (d.remaining < 1e-6) d.remaining = 0;
      sfx.drive('pour', 0.4, now);
      if (haptics && now - s.lastHaptic > 90) {
        s.lastHaptic = now;
        grainTick(material.texture);
      }
    }

    if (objects.current.moving || objects.current.floating) {
      for (const { object, impact, inWater } of objects.current.step(f, grains.current, material.grainMass)) {
        if (inWater) {
          sfx.play('plop', 0.3 + impact * 0.6);
          addRipple(object.x, object.y, 1, now);
          ripples.current.push({ x: object.x, y: object.y, age: -0.18, strength: 0.7 });
          ripples.current.push({ x: object.x, y: object.y, age: -0.4, strength: 0.45 });
        } else {
          sfx.play('thud', 0.2 + impact * 0.6);
        }
        if (haptics) thump(impact > 0.7 ? 'heavy' : impact > 0.35 ? 'medium' : 'light');
      }
      needsDraw.current = true;
    }

    if (grains.current.active) {
      grains.current.step(f, (x, y) => addRipple(x, y, 0.35, now, 70));
      needsDraw.current = true;
    }

    if (ripples.current.length > 0) {
      stepRipples(ripples.current);
      needsDraw.current = true;
    }

    if (f.hasWater) {
      f.stepWater();
      needsDraw.current = true; // water ripples animate
    } else if (f.isWet && now - lastDry.current > DRY_INTERVAL_MS) {
      if (lastDry.current > 0) f.dry(Math.min(60, (now - lastDry.current) / 16.7));
      lastDry.current = now;
      needsDraw.current = true;
    }

    if (f.isSettling && !sweeping.current) {
      f.relax(2);
      needsDraw.current = true;
    }

    const audible = sfx.update(now);

    if (needsDraw.current) {
      needsDraw.current = false;
      draw(now);
    }

    const busy =
      touching.current ||
      sweeping.current ||
      grains.current.active ||
      objects.current.moving ||
      ripples.current.length > 0 ||
      d.remaining > 0 ||
      f.isSettling ||
      f.hasWater ||
      k.pitch !== k.targetPitch ||
      k.yaw !== k.targetYaw ||
      audible;
    if (busy) schedule();
    else if (f.isWet) scheduleSlow();
  };

  const schedule = () => {
    if (slowTimer.current != null) {
      clearTimeout(slowTimer.current);
      slowTimer.current = null;
    }
    if (raf.current == null) raf.current = requestAnimationFrame(tick);
  };

  /** Wake up occasionally to let damp sand dry, without running every frame. */
  const scheduleSlow = () => {
    if (slowTimer.current != null || raf.current != null) return;
    slowTimer.current = setTimeout(() => {
      slowTimer.current = null;
      schedule();
    }, DRY_INTERVAL_MS);
  };

  const applySound = useEffectEvent(() => getAudio().setEnabled(sound));
  useEffect(() => {
    applySound();
  }, [sound]);

  const applyMaterial = useEffectEvent(() => {
    field.current?.setTalus(material.talus);
    needsDraw.current = true;
    schedule();
  });
  useEffect(() => {
    applyMaterial();
  }, [material]);

  const applyView = useEffectEvent(() => {
    cam.current.targetPitch = view3d ? PITCH_3D : 0;
    if (!view3d) cam.current.targetYaw = 0;
    schedule();
  });
  useEffect(() => {
    applyView();
  }, [view3d]);

  const applyBucketSize = useEffectEvent(() => {
    const r = (MOULD_RADIUS[brush] / cell.current) * 0.8;
    bucket.current.capacity = Math.PI * r * r * 0.14;
    latest.current.onBucketChange?.(Math.min(1, bucket.current.load / bucket.current.capacity));
  });
  useEffect(() => {
    applyBucketSize();
  }, [brush, layout]);

  const applyLoad = (tray: SavedTray) => {
    const f = field.current;
    if (!f) return;
    f.import(tray.field);
    // Objects were placed on a grid that may have been a different size.
    const sx = (f.cols - 1) / Math.max(1, tray.field.cols - 1);
    const sy = (f.rows - 1) / Math.max(1, tray.field.rows - 1);
    objects.current.restore(tray.objects.map((o) => ({ ...o, x: o.x * sx, y: o.y * sy, r: o.r * Math.sqrt(sx * sy) })));
    grains.current.clear();
    ripples.current = [];
    needsDraw.current = true;
    schedule();
  };

  // (Re)build the tray when its size is known.
  const buildTray = useEffectEvent((layout: { width: number; height: number }) => {
    const c = cellSizeFor(layout.width, layout.height);
    cell.current = c;
    const f = new SandField(Math.ceil(layout.width / c) + 1, Math.ceil(layout.height / c) + 1);
    f.setTalus(latest.current.material.talus);
    field.current = f;
    grains.current.clear();
    objects.current.clear();
    ripples.current = [];
    dump.current.remaining = 0;
    history.current = [];
    latest.current.onHistoryChange?.(false);
    if (pendingLoad.current) {
      applyLoad(pendingLoad.current);
      pendingLoad.current = null;
    }
    needsDraw.current = true;
    schedule();
  });
  useEffect(() => {
    if (layout) buildTray(layout);
  }, [layout]);

  useEffect(
    () => () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
      if (slowTimer.current != null) clearTimeout(slowTimer.current);
      audio.current?.dispose();
      shown.current.image?.dispose();
      shown.current.wetImage?.dispose();
      retired.current.forEach((img) => img.dispose());
    },
    [],
  );

  const pushHistory = () => {
    const f = field.current;
    if (!f) return;
    history.current.push({ field: f.snapshot(), objects: objects.current.snapshot() });
    if (history.current.length > MAX_UNDO) history.current.shift();
    latest.current.onHistoryChange?.(true);
  };

  useImperativeHandle(ref, () => ({
    smooth: () => {
      const f = field.current;
      if (!f || sweeping.current) return;
      pushHistory();
      grains.current.clear();
      objects.current.clear();
      ripples.current = [];
      dump.current.remaining = 0;
      f.beginSweep();
      sweeping.current = true;
      schedule();
    },
    undo: () => {
      const f = field.current;
      const snap = history.current.pop();
      if (!f || !snap || sweeping.current) return;
      f.restore(snap.field);
      objects.current.restore(snap.objects);
      grains.current.clear();
      ripples.current = [];
      dump.current.remaining = 0;
      latest.current.onHistoryChange?.(history.current.length > 0);
      needsDraw.current = true;
      schedule();
    },
    turn: (radians: number) => {
      cam.current.targetYaw += radians;
      schedule();
    },
    capture: () => {
      const f = field.current;
      if (!f) return null;
      return { sandType: latest.current.material.id, field: f.export(), objects: objects.current.snapshot() };
    },
    load: (tray: SavedTray) => {
      if (!field.current) {
        pendingLoad.current = tray;
        return;
      }
      pushHistory();
      applyLoad(tray);
    },
  }));

  /** Press the current tool into the sand at grid position (x, y). */
  const press = (x: number, y: number, dirX: number, dirY: number) => {
    const f = field.current;
    if (!f) return;
    const { tool, brush } = latest.current;
    const radius = BRUSH_RADIUS[brush];
    const s = stroke.current;
    if (tool === 'finger') {
      objects.current.push(x, y, radius, f);
      f.stamp({ x, y, radius, depth: 0.17 + radius * 0.012, dirX, dirY, surface: s.surface });
    } else if (tool === 'palm') {
      objects.current.push(x, y, radius * 1.6, f);
      f.palm(x, y, radius * 2, 0.45);
    } else if (tool === 'hand') {
      // Dragging cupped fingers digs a trench, throwing the sand to one side.
      const r = radius * 1.4;
      const got = f.scoop(x, y, r, HAND_RATE * 0.35);
      if (got > 0) {
        const reach = r * 2.4 + 3;
        grains.current.toss(x, y, x + s.throwX * reach, y + s.throwY * reach, r * 0.5, 3, got / 3, 15);
      }
      objects.current.push(x, y, r, f);
    } else if (tool === 'rake' && (dirX !== 0 || dirY !== 0)) {
      // A row of thin tines across the direction of travel.
      const tineRadius = Math.max(1.1, radius * 0.42);
      const spacing = radius * 1.25;
      for (let t = 0; t < RAKE_TINES; t++) {
        const offset = (t - (RAKE_TINES - 1) / 2) * spacing;
        const tx = x - dirY * offset;
        const ty = y + dirX * offset;
        objects.current.push(tx, ty, tineRadius, f);
        f.stamp({ x: tx, y: ty, radius: tineRadius, depth: 0.12, dirX, dirY, surface: s.surface });
      }
    }
  };

  /** Touch position in grid cells, looking through the 3D camera when the tray is tilted. */
  const toGrid = (lx: number, ly: number) => {
    const c = cell.current;
    const cameraNow = camera();
    const f = field.current;
    if (!cameraNow || !f) return { x: lx / c, y: ly / c };
    const p = unproject(cameraNow, lx, ly, (x, y) => f.heightAt(x / c, y / c));
    return { x: p.x / c, y: p.y / c };
  };

  const centroid = (e: GestureResponderEvent) => {
    const touches = e.nativeEvent.touches;
    let x = 0;
    let y = 0;
    for (const t of touches) {
      x += t.pageX;
      y += t.pageY;
    }
    return { x: x / touches.length, y: y / touches.length };
  };

  const handleGrant = (e: GestureResponderEvent) => {
    const f = field.current;
    if (!f || sweeping.current) return;
    const { tool, brush, mould, objectKind, haptics, view3d, onStrokeStart, onHint } = latest.current;
    const now = clock();
    const sfx = getAudio();

    touching.current = true;
    if (view3d && e.nativeEvent.touches.length >= 2) {
      stroke.current.orbit = centroid(e);
      return;
    }

    const p = toGrid(e.nativeEvent.locationX, e.nativeEvent.locationY);
    const c = cell.current;
    let dragging: SandObject | null = null;
    onStrokeStart?.();

    if (tool === 'objects') {
      dragging = objects.current.hit(p.x, p.y, 16 / c) ?? null;
      if (dragging) {
        pushHistory();
        if (haptics) thump('light');
      } else if (objects.current.isFull) {
        onHint?.('The tray is full. Drag a few things off the edge to make room.');
      } else {
        pushHistory();
        objects.current.drop(objectKind, p.x, p.y, c);
      }
    } else if (tool === 'mould') {
      pushHistory();
      const wetness = f.mould(p.x, p.y, MOULD_RADIUS[brush] / c, mould, MOULD_HEIGHT);
      sfx.play('thud', 0.35);
      if (haptics) thump('medium');
      if (wetness < 0.22) onHint?.('Dry sand slumps. Add water first and the edges stay crisp.');
      else if (wetness > 0.9) onHint?.('Too soggy to hold its shape. Let the water drain a little.');
    } else if (tool === 'bucket' && bucket.current.load > 0.01) {
      // Tip the bucket out: damp sand stands up as a castle, dry sand pours into a heap.
      pushHistory();
      const b = bucket.current;
      if (b.wetness >= CASTLE_WETNESS) {
        const used = f.turnOut(p.x, p.y, (MOULD_RADIUS[brush] / c) * 0.8, 'tower', b.load, b.wetness);
        const left = b.load - used;
        if (left > 0.001) dump.current = { x: p.x, y: p.y, remaining: left, rate: left / DUMP_FRAMES };
        sfx.play('thud', 0.45);
        if (haptics) thump('medium');
        onHint?.('A sandcastle! Damp sand keeps its shape.');
      } else {
        dump.current = { x: p.x, y: p.y, remaining: b.load, rate: b.load / DUMP_FRAMES };
        if (b.wetness < 0.05) onHint?.('Dry sand pours out. Scoop damp sand to turn out a castle.');
      }
      setBucket(0, 0);
      touching.current = false;
    } else if (tool === 'water' && WATER_FLOW[brush].burst > 0) {
      // A whole pail at once.
      pushHistory();
      grains.current.pour(p.x, p.y - POUR_OFFSET / c, 3, WATER_FLOW[brush].burst, 0.012, ParticleKind.Water);
      sfx.play('plop', 0.35);
    } else {
      pushHistory();
    }

    // Dig away from the middle of the tray, so the spoil heap builds up on the open side.
    const away = { x: p.x - f.cols / 2, y: p.y - f.rows / 2 };
    const len = Math.hypot(away.x, away.y);
    stroke.current = {
      x: p.x,
      y: p.y,
      dirX: 0,
      dirY: 0,
      surface: f.heightAt(p.x, p.y),
      lastHaptic: now,
      lastSound: 0,
      throwX: len > 4 ? away.x / len : 1,
      throwY: len > 4 ? away.y / len : 0,
      dragging,
      orbit: null,
    };
    if (tool === 'finger') {
      press(p.x, p.y, 0, 0);
      if (haptics) grainTick(feelAt(p.x, p.y));
    }
    needsDraw.current = true;
    schedule();
  };

  const handleMove = (e: GestureResponderEvent) => {
    const f = field.current;
    if (!f || !touching.current) return;
    const { tool, brush, material, view3d } = latest.current;
    const s = stroke.current;

    // Two fingers in 3D: turn and tilt the tray.
    if (view3d && (s.orbit || e.nativeEvent.touches.length >= 2)) {
      const m = centroid(e);
      if (s.orbit && e.nativeEvent.touches.length >= 2) {
        cam.current.targetYaw += (m.x - s.orbit.x) * 0.008;
        cam.current.targetPitch = Math.min(MAX_PITCH, Math.max(0.15, cam.current.targetPitch - (m.y - s.orbit.y) * 0.005));
        cam.current.yaw = cam.current.targetYaw;
        cam.current.pitch = cam.current.targetPitch;
        needsDraw.current = true;
        schedule();
      }
      s.orbit = m;
      return;
    }

    const p = toGrid(e.nativeEvent.locationX, e.nativeEvent.locationY);
    const dx = p.x - s.x;
    const dy = p.y - s.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.3) return;
    const now = clock();
    const sfx = getAudio();

    // Smoothed heading so the groove and rake stay steady through small jitters.
    let dirX = s.dirX === 0 && s.dirY === 0 ? dx / dist : s.dirX * 0.55 + (dx / dist) * 0.45;
    let dirY = s.dirX === 0 && s.dirY === 0 ? dy / dist : s.dirY * 0.55 + (dy / dist) * 0.45;
    const len = Math.hypot(dirX, dirY) || 1;
    dirX /= len;
    dirY /= len;
    s.dirX = dirX;
    s.dirY = dirY;

    const radius = BRUSH_RADIUS[brush];
    const friction = frictionAt(p.x, p.y);
    // Quiet at a slow, mindful pace; a little fuller when moving quickly.
    const speedLevel = Math.min(0.7, 0.12 + dist * 0.12);

    if (tool === 'objects') {
      if (s.dragging) {
        objects.current.drag(s.dragging, p.x, p.y, f);
        sfx.drive(friction, speedLevel * 0.7, now);
        tickHaptic(now, p.x, p.y, material.hapticInterval * 1.3);
        if (f.waterAt(p.x, p.y) > 0.006) addRipple(p.x, p.y, 0.6, now, 120);
      }
    } else if (tool === 'finger' || tool === 'rake' || tool === 'palm' || tool === 'hand') {
      // Follow the terrain so strokes over mounds and into hollows keep an even depth.
      const ahead = f.heightAt(p.x + dirX * (radius + 2), p.y + dirY * (radius + 2));
      s.surface += (ahead - s.surface) * 0.25;

      // Stamp densely along the path so fast strokes leave a continuous groove.
      const step = Math.max(0.5, radius * 0.35);
      const steps = Math.ceil(dist / step);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        press(s.x + dx * t, s.y + dy * t, dirX, dirY);
      }
      if (tool === 'finger' || tool === 'rake') {
        const looseness = material.spray * (1 - f.wetAt(p.x, p.y) * 0.9);
        grains.current.spray(f, p.x, p.y, dirX, dirY, dist, radius, looseness, material.grainMass);
      }
      if (f.waterAt(p.x, p.y) > 0.006) addRipple(p.x, p.y, 0.5, now, 110);
      sfx.drive(friction, tool === 'palm' ? speedLevel * 0.6 : speedLevel, now);
      // Faster strokes rattle over more grains per second.
      tickHaptic(now, p.x, p.y, material.hapticInterval * Math.min(1.6, Math.max(0.6, 1.6 / dist)));
    }
    // Pour, water and bucket follow the hand; the frame loop does the work.

    s.x = p.x;
    s.y = p.y;
    needsDraw.current = true;
    schedule();
  };

  const handleEnd = () => {
    if (!touching.current) return;
    touching.current = false;
    const f = field.current;
    const s = stroke.current;
    s.orbit = null;
    if (f && s.dragging) {
      // Dragged right to the edge: lift it out of the tray.
      const o = s.dragging;
      const margin = o.r * 0.6;
      if (o.x < margin || o.y < margin || o.x > f.cols - 1 - margin || o.y > f.rows - 1 - margin) {
        objects.current.remove(o);
        latest.current.onHint?.('Lifted out of the tray.');
        needsDraw.current = true;
      }
      s.dragging = null;
    }
    schedule();
  };

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (!layout || Math.abs(layout.width - width) > 1 || Math.abs(layout.height - height) > 1) {
      setLayout({ width, height });
    }
  };

  const sceneCamera =
    layout && frame.angles ? makeCamera(frame.angles, layout.width, layout.height, cellSizeFor(layout.width, layout.height)) : null;

  return (
    <View
      style={[styles.tray, view3d && styles.tray3d]}
      onLayout={onLayout}
      accessibilityLabel="Sand tray"
      accessibilityHint={ACCESSIBILITY_HINTS[tool]}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={handleGrant}
      onResponderMove={handleMove}
      onResponderRelease={handleEnd}
      onResponderTerminate={handleEnd}>
      {layout && frame.image && frame.wetImage ? (
        <SandScene
          width={layout.width}
          height={layout.height}
          cell={cellSizeFor(layout.width, layout.height)}
          material={material}
          image={frame.image}
          wetImage={frame.wetImage}
          time={frame.time}
          camera={sceneCamera}
          layers={frame.layers}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tray: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    flex: 1,
    overflow: 'hidden',
  },
  tray3d: { backgroundColor: 'transparent' },
});
