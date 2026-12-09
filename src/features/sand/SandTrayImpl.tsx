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
import { Ref, useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, PixelRatio, StyleSheet, View } from 'react-native';

import { softTap } from '@/lib/haptics';
import { colors, radii } from '@/theme';
import { Grains } from './engine/Grains';
import { SandField } from './engine/SandField';
import { SAND_SKSL } from './sandShader';
import { hexToRgb, SAND_TYPES, SandTypeId } from './sandTypes';

export type SandTool = 'finger' | 'rake';
export type SandBrush = 'fine' | 'medium' | 'wide';

export type SandTrayHandle = {
  /** Level the tray with an animated sweep. */
  smooth: () => void;
  /** Restore the sand to how it was before the last stroke. */
  undo: () => void;
};

export type SandTrayProps = {
  tool: SandTool;
  brush: SandBrush;
  sandType: SandTypeId;
  haptics: boolean;
  onStrokeStart?: () => void;
  /** Called whenever the undo history changes size. */
  onHistoryChange?: (canUndo: boolean) => void;
  ref?: Ref<SandTrayHandle>;
};

/** Fingertip radius in grid cells. */
const BRUSH_RADIUS: Record<SandBrush, number> = { fine: 2.2, medium: 3.2, wide: 4.6 };
const RAKE_TINES = 5;
const MAX_UNDO = 12;
/** Target number of grid cells; keeps the simulation cheap on any screen size. */
const TARGET_CELLS = 24000;
const SWEEP_SECONDS = 1.1;
const HAPTIC_INTERVAL_MS = 45;

const effect = Skia.RuntimeEffect.Make(SAND_SKSL);

/** Grid cell size in points for a tray of this size. */
function cellSizeFor(width: number, height: number) {
  return Math.max(2.5, Math.sqrt((width * height) / TARGET_CELLS));
}

type Frame = { image: SkImage | null; grainsLight: SkPoint[]; grainsDark: SkPoint[]; shadows: SkPoint[] };
const EMPTY_FRAME: Frame = { image: null, grainsLight: [], grainsDark: [], shadows: [] };

export default function SandTrayImpl({
  tool,
  brush,
  sandType,
  haptics,
  onStrokeStart,
  onHistoryChange,
  ref,
}: SandTrayProps) {
  const [layout, setLayout] = useState<{ width: number; height: number } | null>(null);
  const [frame, setFrame] = useState<Frame>(EMPTY_FRAME);

  const field = useRef<SandField | null>(null);
  const cell = useRef(3);
  const grains = useRef(new Grains());
  const history = useRef<Float32Array[]>([]);
  const raf = useRef<number | null>(null);
  const touching = useRef(false);
  const sweeping = useRef(false);
  const needsDraw = useRef(false);
  const stroke = useRef({ x: 0, y: 0, dirX: 0, dirY: 0, lastHaptic: 0 });
  // Images retired from the screen; disposed a few frames later so the GPU is done with them.
  const retired = useRef<SkImage[]>([]);

  // Latest props for use inside the animation loop and touch handlers.
  const latest = useRef({ tool, brush, haptics, onStrokeStart, onHistoryChange });
  useEffect(() => {
    latest.current = { tool, brush, haptics, onStrokeStart, onHistoryChange };
  });

  const draw = () => {
    const f = field.current;
    if (!f) return;
    const c = cell.current;
    const data = Skia.Data.fromBytes(f.encode());
    const image = Skia.Image.MakeImage(
      { width: f.cols, height: f.rows, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Opaque },
      data,
      f.cols * 4,
    );
    const grainsLight: SkPoint[] = [];
    const grainsDark: SkPoint[] = [];
    const shadows: SkPoint[] = [];
    grains.current.forEach((x, y, z, tone) => {
      // Grains rise toward the viewer; their shadows fall away from the light.
      (tone > 0.5 ? grainsLight : grainsDark).push(vec(x * c - z * c * 0.4, y * c - z * c * 1.1));
      shadows.push(vec(x * c + z * c * 0.9, y * c + z * c * 0.7));
    });
    setFrame((prev) => {
      if (prev.image) retired.current.push(prev.image);
      return { image, grainsLight, grainsDark, shadows };
    });
    while (retired.current.length > 3) retired.current.shift()?.dispose();
  };

  const tick = () => {
    raf.current = null;
    const f = field.current;
    if (!f) return;
    if (sweeping.current) {
      const rowsPerFrame = Math.max(1, Math.ceil(f.rows / (SWEEP_SECONDS * 60)));
      if (f.stepSweep(rowsPerFrame)) sweeping.current = false;
      needsDraw.current = true;
    }
    if (grains.current.active) {
      grains.current.step(f);
      needsDraw.current = true;
    }
    if (f.isSettling && !sweeping.current) {
      f.relax(2);
      needsDraw.current = true;
    }
    if (needsDraw.current) {
      needsDraw.current = false;
      draw();
    }
    if (touching.current || sweeping.current || grains.current.active || f.isSettling) schedule();
  };

  const schedule = () => {
    if (raf.current == null) raf.current = requestAnimationFrame(tick);
  };

  // (Re)build the tray when its size is known.
  const buildTray = useEffectEvent((layout: { width: number; height: number }) => {
    const c = cellSizeFor(layout.width, layout.height);
    cell.current = c;
    field.current = new SandField(Math.ceil(layout.width / c) + 1, Math.ceil(layout.height / c) + 1);
    grains.current.clear();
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
      retired.current.forEach((img) => img.dispose());
    },
    [],
  );

  const pushHistory = () => {
    const f = field.current;
    if (!f) return;
    history.current.push(f.snapshot());
    if (history.current.length > MAX_UNDO) history.current.shift();
    latest.current.onHistoryChange?.(true);
  };

  useImperativeHandle(ref, () => ({
    smooth: () => {
      const f = field.current;
      if (!f || sweeping.current) return;
      pushHistory();
      grains.current.clear();
      f.beginSweep();
      sweeping.current = true;
      schedule();
    },
    undo: () => {
      const f = field.current;
      const snap = history.current.pop();
      if (!f || !snap || sweeping.current) return;
      f.restore(snap);
      grains.current.clear();
      latest.current.onHistoryChange?.(history.current.length > 0);
      needsDraw.current = true;
      schedule();
    },
  }));

  /** Press the current tool into the sand at grid position (x, y). */
  const press = (x: number, y: number, dirX: number, dirY: number) => {
    const f = field.current;
    if (!f) return;
    const radius = BRUSH_RADIUS[latest.current.brush];
    if (latest.current.tool === 'finger') {
      f.stamp({ x, y, radius, depth: 0.17 + radius * 0.012, dirX, dirY });
      return;
    }
    // Rake: a row of thin tines across the direction of travel. Needs a direction.
    if (dirX === 0 && dirY === 0) return;
    const tineRadius = Math.max(1.1, radius * 0.42);
    const spacing = radius * 1.25;
    for (let t = 0; t < RAKE_TINES; t++) {
      const offset = (t - (RAKE_TINES - 1) / 2) * spacing;
      f.stamp({ x: x - dirY * offset, y: y + dirX * offset, radius: tineRadius, depth: 0.12, dirX, dirY });
    }
  };

  const toGrid = (e: GestureResponderEvent) => ({
    x: e.nativeEvent.locationX / cell.current,
    y: e.nativeEvent.locationY / cell.current,
  });

  const handleGrant = (e: GestureResponderEvent) => {
    if (!field.current || sweeping.current) return;
    touching.current = true;
    pushHistory();
    const p = toGrid(e);
    stroke.current = { x: p.x, y: p.y, dirX: 0, dirY: 0, lastHaptic: 0 };
    press(p.x, p.y, 0, 0);
    latest.current.onStrokeStart?.();
    needsDraw.current = true;
    schedule();
  };

  const handleMove = (e: GestureResponderEvent) => {
    const f = field.current;
    if (!f || !touching.current) return;
    const p = toGrid(e);
    const s = stroke.current;
    const dx = p.x - s.x;
    const dy = p.y - s.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.3) return;

    // Smoothed heading so the groove and rake stay steady through small jitters.
    let dirX = s.dirX === 0 && s.dirY === 0 ? dx / dist : s.dirX * 0.55 + (dx / dist) * 0.45;
    let dirY = s.dirX === 0 && s.dirY === 0 ? dy / dist : s.dirY * 0.55 + (dy / dist) * 0.45;
    const len = Math.hypot(dirX, dirY) || 1;
    dirX /= len;
    dirY /= len;

    // Stamp densely along the path so fast strokes leave a continuous groove.
    const radius = BRUSH_RADIUS[latest.current.brush];
    const step = Math.max(0.5, radius * 0.35);
    const steps = Math.ceil(dist / step);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      press(s.x + dx * t, s.y + dy * t, dirX, dirY);
    }
    if (latest.current.tool === 'finger') grains.current.spray(f, p.x, p.y, dirX, dirY, dist, radius);

    const now = Date.now();
    if (latest.current.haptics && now - s.lastHaptic > HAPTIC_INTERVAL_MS) {
      s.lastHaptic = now;
      softTap();
    }
    stroke.current = { x: p.x, y: p.y, dirX, dirY, lastHaptic: s.lastHaptic };
    needsDraw.current = true;
    schedule();
  };

  const handleEnd = () => {
    touching.current = false;
    schedule();
  };

  const palette = SAND_TYPES[sandType];
  const uniforms = useMemo(
    () => ({
      size: layout ? [layout.width, layout.height] : [1, 1],
      cell: layout ? cellSizeFor(layout.width, layout.height) : 3,
      density: PixelRatio.get(),
      sand: hexToRgb(palette.sand),
      shade: hexToRgb(palette.shade),
      glint: hexToRgb(palette.glint),
    }),
    [layout, palette],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (!layout || Math.abs(layout.width - width) > 1 || Math.abs(layout.height - height) > 1) {
      setLayout({ width, height });
    }
  };

  return (
    <View
      style={styles.tray}
      onLayout={onLayout}
      accessibilityLabel="Sand tray"
      accessibilityHint="Drag your finger through the sand to draw"
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={handleGrant}
      onResponderMove={handleMove}
      onResponderRelease={handleEnd}
      onResponderTerminate={handleEnd}>
      {layout && effect && frame.image ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Fill>
            <Shader source={effect} uniforms={uniforms}>
              <ImageShader
                image={frame.image}
                fit="fill"
                rect={{ x: 0, y: 0, width: layout.width, height: layout.height }}
                sampling={{ filter: FilterMode.Linear, mipmap: MipmapMode.None }}
              />
            </Shader>
          </Fill>
          <Points points={frame.shadows} mode="points" color="rgba(0,0,0,0.22)" strokeWidth={1.8} strokeCap="round" />
          <Points points={frame.grainsDark} mode="points" color={palette.shade} strokeWidth={1.5} strokeCap="round" />
          <Points points={frame.grainsLight} mode="points" color={palette.glint} strokeWidth={1.4} strokeCap="round" />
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
