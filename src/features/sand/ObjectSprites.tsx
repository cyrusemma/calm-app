import {
  BlurMask,
  Circle,
  CornerPathEffect,
  Group,
  LinearGradient,
  Oval,
  Path,
  RadialGradient,
  rect,
  Skia,
  SkPath,
  vec,
} from '@shopify/react-native-skia';
import { useMemo } from 'react';

import type { ObjectKind } from './engine/Objects';

/** An object ready to draw, in points. */
export type ObjectSprite = {
  id: number;
  kind: ObjectKind;
  x: number;
  y: number;
  r: number;
  rot: number;
  aspect: number;
  /** Height above the sand while falling, in points. */
  lift: number;
  /** 1 = visible, 0 = buried. */
  opacity: number;
  seed: number;
};

const PEBBLES = [
  ['#D3CDC2', '#8F887D', '#45403A'],
  ['#DCC8AE', '#9C8164', '#4B3A2A'],
  ['#B5BCBF', '#6E777C', '#2E3438'],
  ['#E6DDD3', '#B3A392', '#5C5045'],
  ['#C9B7A8', '#7D6556', '#3A2C25'],
];
const MARBLES = ['#5FA8C9', '#6CC4A4', '#E0A45A', '#9B8FD6', '#D9727C'];
const GLASS = ['#9FD3C7', '#B6D7E8', '#C9E4B4', '#8FB8A8'];
const SHELLS = [
  ['#F4E6D6', '#C98E77'],
  ['#F3D9CB', '#B9806E'],
  ['#EFE8DC', '#BFA48A'],
];

/** World-space light direction, top-left, expressed in an object's rotated frame. */
function lightOffset(r: number, rot: number) {
  const wx = -0.35 * r;
  const wy = -0.42 * r;
  const c = Math.cos(-rot);
  const s = Math.sin(-rot);
  return vec(wx * c - wy * s, wx * s + wy * c);
}

const pick = <T,>(list: T[], seed: number) => list[seed % list.length];

function shellPath(r: number): SkPath {
  const p = Skia.PathBuilder.Make();
  const hingeY = 0.75 * r;
  p.moveTo(-0.42 * r, hingeY + 0.05 * r);
  p.lineTo(-0.45 * r, hingeY - 0.28 * r);
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const phi = -1.12 + (2.24 * i) / steps;
    const rho = 1.5 * r * (1 + 0.035 * Math.cos(phi * 16));
    p.lineTo(Math.sin(phi) * rho, hingeY - Math.cos(phi) * rho);
  }
  p.lineTo(0.45 * r, hingeY - 0.28 * r);
  p.lineTo(0.42 * r, hingeY + 0.05 * r);
  p.close();
  return p.build();
}

function ribPath(r: number): SkPath {
  const p = Skia.PathBuilder.Make();
  const hingeY = 0.75 * r;
  for (let k = -7; k <= 7; k++) {
    const phi = (k / 7) * 1.05;
    p.moveTo(0, hingeY - 0.1 * r);
    p.lineTo(Math.sin(phi) * 1.45 * r, hingeY - Math.cos(phi) * 1.45 * r);
  }
  return p.build();
}

function glassPath(r: number, seed: number): SkPath {
  const p = Skia.PathBuilder.Make();
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.72 + 0.28 * (((seed * (i + 3) * 7919) % 100) / 100));
    if (i === 0) p.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else p.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  p.close();
  return p.build();
}

function Body({ s }: { s: ObjectSprite }) {
  const { r, kind, seed, aspect, rot } = s;
  const lo = lightOffset(r, rot);
  const shapes = useMemo(
    () =>
      kind === 'shell'
        ? { outline: shellPath(r), ribs: ribPath(r) }
        : kind === 'glass'
          ? { outline: glassPath(r, seed), ribs: null }
          : { outline: null, ribs: null },
    [kind, r, seed],
  );

  if (kind === 'pebble') {
    const [light, mid, dark] = pick(PEBBLES, seed);
    return (
      <Oval rect={rect(-r, -r * aspect, r * 2, r * 2 * aspect)}>
        <RadialGradient c={lo} r={r * 1.7} colors={[light, mid, dark]} positions={[0, 0.55, 1]} />
      </Oval>
    );
  }

  if (kind === 'marble') {
    const tint = pick(MARBLES, seed);
    return (
      <Group>
        <Circle cx={0} cy={0} r={r}>
          <RadialGradient c={lo} r={r * 1.8} colors={['#FFFFFFEE', `${tint}DD`, `${tint}FF`, '#0B1A22F0']} positions={[0, 0.25, 0.7, 1]} />
        </Circle>
        <Circle cx={-lo.x * 0.55} cy={-lo.y * 0.55} r={r * 0.32} color={`${tint}66`}>
          <BlurMask blur={r * 0.2} style="normal" />
        </Circle>
        <Circle cx={lo.x * 0.85} cy={lo.y * 0.85} r={r * 0.17} color="#FFFFFFE6">
          <BlurMask blur={r * 0.05} style="normal" />
        </Circle>
      </Group>
    );
  }

  if (kind === 'glass' && shapes.outline) {
    const tint = pick(GLASS, seed);
    return (
      <Group>
        <Path path={shapes.outline} color={`${tint}B0`}>
          <CornerPathEffect r={r * 0.45} />
        </Path>
        <Path path={shapes.outline} style="stroke" strokeWidth={r * 0.12} color="#FFFFFF40">
          <CornerPathEffect r={r * 0.45} />
        </Path>
        <Circle cx={lo.x * 0.6} cy={lo.y * 0.6} r={r * 0.3} color="#FFFFFF55">
          <BlurMask blur={r * 0.25} style="normal" />
        </Circle>
      </Group>
    );
  }

  if (kind === 'shell' && shapes.outline && shapes.ribs) {
    const [rim, hinge] = pick(SHELLS, seed);
    return (
      <Group>
        <Path path={shapes.outline}>
          <LinearGradient start={vec(0, 0.75 * r)} end={vec(0, -0.8 * r)} colors={[hinge, rim]} />
        </Path>
        <Path path={shapes.ribs} style="stroke" strokeWidth={r * 0.07} strokeCap="round" color="#6E4A3A38" />
        <Path path={shapes.outline} style="stroke" strokeWidth={r * 0.05} color="#6E4A3A30" />
        <Circle cx={lo.x} cy={lo.y} r={r * 1.2} color="#FFFFFF1F">
          <BlurMask blur={r * 0.6} style="normal" />
        </Circle>
      </Group>
    );
  }
  return null;
}

function Sprite({ s }: { s: ObjectSprite }) {
  const { x, y, r, rot, lift, aspect } = s;
  const translucent = s.kind === 'marble' || s.kind === 'glass';
  // Like the grains, things in the air rise toward the viewer and cast a shadow away from the light.
  const bx = x - lift * 0.4;
  const by = y - lift * 1.1;
  const sx = x + r * 0.22 + lift * 0.9;
  const sy = y + r * 0.28 + lift * 0.7;
  const shadowAlpha = translucent ? 0.22 : 0.38;
  return (
    <Group opacity={s.opacity}>
      <Group transform={[{ translateX: sx }, { translateY: sy }, { rotate: rot }]}>
        <Oval rect={rect(-r, -r * aspect, r * 2, r * 2 * aspect)} color={`rgba(25,15,5,${shadowAlpha})`}>
          <BlurMask blur={r * 0.22 + lift * 0.25} style="normal" />
        </Oval>
      </Group>
      {translucent ? (
        // Light passing through glass makes a coloured glow on the sand.
        <Circle
          cx={x + r * 0.4}
          cy={y + r * 0.45}
          r={r * 0.5}
          color={s.kind === 'marble' ? `${pick(MARBLES, s.seed)}55` : `${pick(GLASS, s.seed)}55`}>
          <BlurMask blur={r * 0.35} style="normal" />
        </Circle>
      ) : null}
      <Group transform={[{ translateX: bx }, { translateY: by }, { rotate: rot }]}>
        <Body s={s} />
      </Group>
    </Group>
  );
}

export function ObjectSprites({ sprites }: { sprites: ObjectSprite[] }) {
  return (
    <>
      {sprites.map((s) => (
        <Sprite key={s.id} s={s} />
      ))}
    </>
  );
}
