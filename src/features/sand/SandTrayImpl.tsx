import {
  AlphaType,
  Canvas,
  ColorType,
  FilterMode,
  Fill,
  ImageShader,
  MipmapMode,
  Points,
  Shader,
  Skia,
  SkImage,
  SkPoint,
  vec,
} from '@shopify/react-native-skia';
import { Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, PixelRatio, StyleSheet, View } from 'react-native';

import { GrainFeel, grainTick, thump } from '@/lib/haptics';
import { colors, radii } from '@/theme';
import { Grains, ParticleKind } from './engine/Grains';
import type { MouldShape } from './engine/moulds';
import { ObjectKind, Objects, SandObject } from './engine/Objects';
import { FieldSnapshot, SandField } from './engine/SandField';
import { ObjectSprite, ObjectSprites } from './ObjectSprites';
import { LoopId, SandAudio } from './sandAudio';
import { SAND_SKSL } from './sandShader';
import { hexToRgb, SAND_TYPES, SandTypeId } from './sandTypes';

export type SandTool = 'finger' | 'rake' | 'dig' | 'palm' | 'pour' | 'water' | 'mould' | 'objects';
export type SandBrush = 'fine' | 'medium' | 'wide';

export type SandTrayHandle = {
  /** Level the tray with an animated sweep (also clears away objects). */
  smooth: () => void;
  /** Restore the tray to how it was before the last action. */
  undo: () => void;
};

export type SandTrayProps = {
  tool: SandTool;
  brush: SandBrush;
  sandType: SandTypeId;
  mould: MouldShape;
  objectKind: ObjectKind;
  haptics: boolean;
  sound: boolean;
  onStrokeStart?: () => void;
  /** Called whenever the undo history changes size. */
  onHistoryChange?: (canUndo: boolean) => void;
  /** A short message explaining what the sand just did (e.g. dry sand won't hold a mould). */
  onHint?: (message: string) => void;
  ref?: Ref<SandTrayHandle>;
};

/** Fingertip radius in grid cells. */
const BRUSH_RADIUS: Record<SandBrush, number> = { fine: 2.2, medium: 3.2, wide: 4.6 };
/** Mould radius in points. */
const MOULD_RADIUS: Record<SandBrush, number> = { fine: 22, medium: 32, wide: 46 };
const MOULD_HEIGHT = 0.3;
const RAKE_TINES = 5;
const MAX_UNDO = 12;
/** Target number of grid cells; keeps the simulation cheap on any screen size. */
const TARGET_CELLS = 24000;
const SWEEP_SECONDS = 1.1;
/** Poured sand and water land this far above the fingertip, so the stream is visible. */
const POUR_OFFSET = 30;
/** How long a full scoop takes to dig, and to pour back out, in frames. */
const SCOOP_FRAMES = 16;
const DUMP_FRAMES = 22;
/** Run the slow drying step this often while sand is damp but nothing else moves. */
const DRY_INTERVAL_MS = 330;

const effect = Skia.RuntimeEffect.Make(SAND_SKSL);

/** Wall-clock milliseconds; only ever called from event handlers and the frame loop. */
const clock = () => Date.now();

/** Grid cell size in points for a tray of this size. */
function cellSizeFor(width: number, height: number) {
  return Math.max(2.5, Math.sqrt((width * height) / TARGET_CELLS));
}

function makeImage(cols: number, rows: number, bytes: Uint8Array) {
  return Skia.Image.MakeImage(
    { width: cols, height: rows, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Opaque },
    Skia.Data.fromBytes(bytes),
    cols * 4,
  );
}

type Frame = {
  image: SkImage | null;
  wetImage: SkImage | null;
  time: number;
  grainsLight: SkPoint[];
  grainsDark: SkPoint[];
  shadows: SkPoint[];
  drops: SkPoint[];
  sprites: ObjectSprite[];
};
const EMPTY_FRAME: Frame = {
  image: null,
  wetImage: null,
  time: 0,
  grainsLight: [],
  grainsDark: [],
  shadows: [],
  drops: [],
  sprites: [],
};

type Snapshot = { field: FieldSnapshot; objects: SandObject[] };

type Stroke = {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  /** Height the tool presses down from; follows the terrain. */
  surface: number;
  lastHaptic: number;
  /** Sand held in the hand while digging. */
  carried: number;
  capacity: number;
  dragging: SandObject | null;
};

const ACCESSIBILITY_HINTS: Record<SandTool, string> = {
  finger: 'Drag your finger through the sand to draw',
  rake: 'Drag to rake parallel lines',
  dig: 'Press to scoop up sand, move, then lift to pour it out',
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
  onStrokeStart,
  onHistoryChange,
  onHint,
  ref,
}: SandTrayProps) {
  const [layout, setLayout] = useState<{ width: number; height: number } | null>(null);
  const [frame, setFrame] = useState<Frame>(EMPTY_FRAME);

  const field = useRef<SandField | null>(null);
  const cell = useRef(3);
  const grains = useRef(new Grains());
  const objects = useRef(new Objects());
  const audio = useRef<SandAudio | null>(null);
  const history = useRef<Snapshot[]>([]);
  const raf = useRef<number | null>(null);
  const slowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touching = useRef(false);
  const sweeping = useRef(false);
  const needsDraw = useRef(false);
  const lastDry = useRef(0);
  const dump = useRef({ x: 0, y: 0, remaining: 0, rate: 0 });
  const stroke = useRef<Stroke>({
    x: 0,
    y: 0,
    dirX: 0,
    dirY: 0,
    surface: 0.5,
    lastHaptic: 0,
    carried: 0,
    capacity: 0,
    dragging: null,
  });
  // What is on screen now, and GPU images retired from it (disposed a few frames later).
  const shown = useRef<{ image: SkImage | null; wetImage: SkImage | null; wetVersion: number }>({
    image: null,
    wetImage: null,
    wetVersion: -1,
  });
  const retired = useRef<SkImage[]>([]);

  const material = SAND_TYPES[sandType];
  // Latest props for use inside the animation loop and touch handlers.
  const latest = useRef({ tool, brush, material, mould, objectKind, haptics, onStrokeStart, onHistoryChange, onHint });
  useEffect(() => {
    latest.current = { tool, brush, material, mould, objectKind, haptics, onStrokeStart, onHistoryChange, onHint };
  });

  const getAudio = () => {
    audio.current ??= new SandAudio();
    return audio.current;
  };

  const draw = (now: number) => {
    const f = field.current;
    if (!f) return;
    const c = cell.current;
    const current = shown.current;

    const image = makeImage(f.cols, f.rows, f.encode());
    if (current.image) retired.current.push(current.image);
    current.image = image;
    if (current.wetVersion !== f.wetVersion || !current.wetImage) {
      if (current.wetImage) retired.current.push(current.wetImage);
      current.wetImage = makeImage(f.cols, f.rows, f.encodeWet());
      current.wetVersion = f.wetVersion;
    }

    const grainsLight: SkPoint[] = [];
    const grainsDark: SkPoint[] = [];
    const shadows: SkPoint[] = [];
    const drops: SkPoint[] = [];
    grains.current.forEach((x, y, z, tone, kind) => {
      // Particles rise toward the viewer; their shadows fall away from the light.
      const p = vec(x * c - z * c * 0.4, y * c - z * c * 1.1);
      if (kind === ParticleKind.Water) drops.push(p);
      else (tone > 0.5 ? grainsLight : grainsDark).push(p);
      if (z > 0.3) shadows.push(vec(x * c + z * c * 0.9, y * c + z * c * 0.7));
    });

    const sprites: ObjectSprite[] = objects.current.items.map((o) => ({
      id: o.id,
      kind: o.kind,
      x: o.x * c,
      y: o.y * c,
      r: o.r * c,
      rot: o.rot,
      aspect: o.aspect,
      lift: o.z * c,
      opacity: 1 - objects.current.buried(o, f) * 0.97,
      seed: o.seed,
    }));

    setFrame({
      image,
      wetImage: current.wetImage,
      time: now / 1000,
      grainsLight,
      grainsDark,
      shadows,
      drops,
      sprites,
    });
    while (retired.current.length > 4) retired.current.shift()?.dispose();
  };

  /** Feel and sound of the sand under a point. */
  const feelAt = (x: number, y: number): GrainFeel => {
    const wet = field.current?.wetAt(x, y) ?? 0;
    return wet > 0.4 ? 'wet' : latest.current.material.texture;
  };

  const tickHaptic = (now: number, x: number, y: number, interval: number) => {
    const s = stroke.current;
    if (!latest.current.haptics || now - s.lastHaptic < interval) return;
    s.lastHaptic = now;
    grainTick(feelAt(x, y));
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

    if (sweeping.current) {
      const rowsPerFrame = Math.max(1, Math.ceil(f.rows / (SWEEP_SECONDS * 60)));
      if (f.stepSweep(rowsPerFrame)) sweeping.current = false;
      sfx.drive(material.texture, 0.5, now);
      needsDraw.current = true;
    }

    if (touching.current) {
      if (tool === 'dig' && s.carried < s.capacity) {
        // Cupped fingers held in the sand keep scooping until the hand is full.
        const got = f.scoop(s.x, s.y, radius * 1.3, Math.min(s.capacity - s.carried, s.capacity / SCOOP_FRAMES));
        s.carried += got;
        if (got > 0) {
          sfx.drive(feelAt(s.x, s.y) === 'wet' ? 'wet' : material.texture, 0.4, now);
          tickHaptic(now, s.x, s.y, material.hapticInterval * 1.4);
          if (s.carried >= s.capacity && haptics) thump('light');
          needsDraw.current = true;
        }
      } else if (tool === 'pour') {
        grains.current.pour(s.x, s.y - POUR_OFFSET / c, radius * 0.3, 8, 0.0065, ParticleKind.Sand);
        sfx.drive('pour', 0.55, now);
        tickHaptic(now, s.x, s.y, 110);
      } else if (tool === 'water') {
        grains.current.pour(s.x, s.y - POUR_OFFSET / c, radius * 0.35, 6, 0.004, ParticleKind.Water);
        sfx.drive('water', 0.6, now);
      }
    }

    const d = dump.current;
    if (d.remaining > 0) {
      // Sand pours back out of the hand where it was lifted.
      const amount = Math.min(d.remaining, d.rate);
      grains.current.pour(d.x, d.y, radius * 0.45, 10, amount / 10, ParticleKind.Sand);
      d.remaining -= amount;
      if (d.remaining < 1e-6) d.remaining = 0;
      sfx.drive('pour', 0.5, now);
      if (haptics && now - s.lastHaptic > 90) {
        s.lastHaptic = now;
        grainTick(material.texture);
      }
    }

    if (objects.current.falling) {
      for (const { impact } of objects.current.step(f, grains.current, material.grainMass)) {
        sfx.thud(0.25 + impact * 0.75);
        if (haptics) thump(impact > 0.7 ? 'heavy' : impact > 0.35 ? 'medium' : 'light');
      }
      needsDraw.current = true;
    }

    if (grains.current.active) {
      grains.current.step(f);
      needsDraw.current = true;
    }

    if (f.hasWater) {
      f.stepWater();
      needsDraw.current = true; // ripples animate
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
      objects.current.falling ||
      d.remaining > 0 ||
      f.isSettling ||
      f.hasWater ||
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

  // (Re)build the tray when its size is known.
  const buildTray = useEffectEvent((layout: { width: number; height: number }) => {
    const c = cellSizeFor(layout.width, layout.height);
    cell.current = c;
    const f = new SandField(Math.ceil(layout.width / c) + 1, Math.ceil(layout.height / c) + 1);
    f.setTalus(latest.current.material.talus);
    field.current = f;
    grains.current.clear();
    objects.current.clear();
    dump.current.remaining = 0;
    history.current = [];
    latest.current.onHistoryChange?.(false);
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
      dump.current.remaining = 0;
      latest.current.onHistoryChange?.(history.current.length > 0);
      needsDraw.current = true;
      schedule();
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
    } else if (tool === 'dig') {
      // Moving cupped fingers through the sand scoops as they go.
      if (s.carried < s.capacity) {
        s.carried += f.scoop(x, y, radius * 1.3, Math.min(s.capacity - s.carried, s.capacity / 8));
      }
      objects.current.push(x, y, radius * 1.3, f);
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

  const toGrid = (e: GestureResponderEvent) => ({
    x: e.nativeEvent.locationX / cell.current,
    y: e.nativeEvent.locationY / cell.current,
  });

  const handleGrant = (e: GestureResponderEvent) => {
    const f = field.current;
    if (!f || sweeping.current) return;
    const { tool, brush, mould, objectKind, haptics, onStrokeStart, onHint } = latest.current;
    const p = toGrid(e);
    const now = clock();
    const radius = BRUSH_RADIUS[brush];
    let dragging: SandObject | null = null;

    onStrokeStart?.();
    touching.current = true;

    if (tool === 'objects') {
      dragging = objects.current.hit(p.x, p.y) ?? null;
      if (dragging) {
        pushHistory();
        if (haptics) thump('light');
      } else if (objects.current.isFull) {
        onHint?.('The tray is full. Drag a few things off the edge to make room.');
      } else {
        pushHistory();
        objects.current.drop(objectKind, p.x, p.y, cell.current);
      }
    } else if (tool === 'mould') {
      pushHistory();
      const wetness = f.mould(p.x, p.y, MOULD_RADIUS[brush] / cell.current, mould, MOULD_HEIGHT);
      getAudio().thud(0.45);
      if (haptics) thump('medium');
      if (wetness < 0.22) onHint?.('Dry sand slumps. Add water first and the edges stay crisp.');
      else if (wetness > 0.9) onHint?.('Too soggy to hold its shape. Let the water drain a little.');
    } else {
      pushHistory();
    }

    stroke.current = {
      x: p.x,
      y: p.y,
      dirX: 0,
      dirY: 0,
      surface: f.heightAt(p.x, p.y),
      lastHaptic: now,
      carried: 0,
      capacity: tool === 'dig' ? Math.PI * (radius * 1.3) ** 2 * 0.09 : 0,
      dragging,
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
    const { tool, brush, material } = latest.current;
    const p = toGrid(e);
    const s = stroke.current;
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
    const friction: LoopId = feelAt(p.x, p.y) === 'wet' ? 'wet' : material.texture;
    const speedLevel = Math.min(0.95, 0.18 + dist * 0.2);

    if (tool === 'objects') {
      if (s.dragging) {
        objects.current.drag(s.dragging, p.x, p.y, f);
        sfx.drive(friction, speedLevel * 0.8, now);
        tickHaptic(now, p.x, p.y, material.hapticInterval * 1.3);
      }
    } else if (tool !== 'pour' && tool !== 'water' && tool !== 'mould') {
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
      sfx.drive(friction, tool === 'palm' ? speedLevel * 0.55 : speedLevel, now);
      // Faster strokes rattle over more grains per second.
      tickHaptic(now, p.x, p.y, material.hapticInterval * Math.min(1.6, Math.max(0.6, 1.6 / dist)));
    }
    // Pour and water streams simply follow the hand; the frame loop does the pouring.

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
    const { tool, onHint } = latest.current;
    if (f && tool === 'dig' && s.carried > 0) {
      dump.current = { x: s.x, y: s.y, remaining: s.carried, rate: s.carried / DUMP_FRAMES };
      s.carried = 0;
    }
    if (f && s.dragging) {
      // Dragged right to the edge: lift it out of the tray.
      const o = s.dragging;
      const margin = o.r * 0.6;
      if (o.x < margin || o.y < margin || o.x > f.cols - 1 - margin || o.y > f.rows - 1 - margin) {
        objects.current.remove(o);
        onHint?.('Lifted out of the tray.');
        needsDraw.current = true;
      }
      s.dragging = null;
    }
    schedule();
  };

  const [sandRgb, shadeRgb, glintRgb, fleckRgb] = [material.sand, material.shade, material.glint, material.fleck].map(hexToRgb);
  const uniforms = {
    size: layout ? [layout.width, layout.height] : [1, 1],
    cell: layout ? cellSizeFor(layout.width, layout.height) : 3,
    density: PixelRatio.get(),
    time: frame.time,
    sand: sandRgb,
    shade: shadeRgb,
    glint: glintRgb,
    fleck: fleckRgb,
    grainSize: material.grainSize,
    grainContrast: material.grainContrast,
    fleckAmount: material.fleckAmount,
    sparkle: material.sparkle,
  };

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (!layout || Math.abs(layout.width - width) > 1 || Math.abs(layout.height - height) > 1) {
      setLayout({ width, height });
    }
  };

  const traySize = layout ? { x: 0, y: 0, width: layout.width, height: layout.height } : null;
  const sampling = { filter: FilterMode.Linear, mipmap: MipmapMode.None };

  return (
    <View
      style={styles.tray}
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
      {traySize && effect && frame.image && frame.wetImage ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Fill>
            <Shader source={effect} uniforms={uniforms}>
              <ImageShader image={frame.image} fit="fill" rect={traySize} sampling={sampling} />
              <ImageShader image={frame.wetImage} fit="fill" rect={traySize} sampling={sampling} />
            </Shader>
          </Fill>
          <ObjectSprites sprites={frame.sprites} />
          <Points points={frame.shadows} mode="points" color="rgba(0,0,0,0.2)" strokeWidth={material.particleSize + 0.4} strokeCap="round" />
          <Points points={frame.grainsDark} mode="points" color={material.shade} strokeWidth={material.particleSize} strokeCap="round" />
          <Points points={frame.grainsLight} mode="points" color={material.glint} strokeWidth={material.particleSize * 0.9} strokeCap="round" />
          <Points points={frame.drops} mode="points" color="rgba(214,236,245,0.75)" strokeWidth={2.2} strokeCap="round" />
        </Canvas>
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
});
