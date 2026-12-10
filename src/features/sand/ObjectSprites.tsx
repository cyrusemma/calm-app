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

/** An object ready to draw, in screen points. */
export type ObjectSprite = {
  id: number;
  kind: ObjectKind;
  x: number;
  y: number;
  r: number;
  rot: number;
  aspect: number;
  /** Height above the sand while falling, in screen points. */
  lift: number;
  /** 1 = visible, 0 = buried. */
  opacity: number;
  seed: number;
  /** Vertical foreshortening in the 3D view (1 = seen from straight above). */
  squash: number;
  /** Camera yaw in the 3D view; turns the object with the tray. */
  turn: number;
};

/** `rgba()` from a #RRGGBB colour and an alpha. */
function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const STONES = [
  ['#7D8285', '#4E5356', '#24282B'],
  ['#8A8075', '#5A5047', '#2A241F'],
  ['#6E7478', '#3F4447', '#1C1F21'],
];
const PEBBLES = [
  ['#D3CDC2', '#8F887D', '#45403A'],
  ['#DCC8AE', '#9C8164', '#4B3A2A'],
  ['#B5BCBF', '#6E777C', '#2E3438'],
  ['#E6DDD3', '#B3A392', '#5C5045'],
  ['#C9B7A8', '#7D6556', '#3A2C25'],
];
const MARBLES = ['#5FA8C9', '#6CC4A4', '#E0A45A', '#9B8FD6', '#D9727C'];
const GLASS = ['#9FD3C7', '#B6D7E8', '#C9E4B4', '#8FB8A8'];
const CRYSTALS = ['#C8B6E8', '#E8C6D8', '#CFE6F0', '#F0E2B8'];
const SHELLS = [
  ['#F4E6D6', '#C98E77'],
  ['#F3D9CB', '#B9806E'],
  ['#EFE8DC', '#BFA48A'],
];
const STARFISH = [
  ['#F2A36B', '#C4623A'],
  ['#E98C7B', '#B04F45'],
  ['#E8B86A', '#B67C32'],
];
const LEAVES = [
  ['#8DB360', '#55793A'],
  ['#D9A441', '#A0642A'],
  ['#C9653E', '#8A3B26'],
  ['#B7C46A', '#7A8A3C'],
];

const pick = <T,>(list: T[], seed: number) => list[seed % list.length];

/** Light comes from the top-left of the screen; express that in the object's own rotated frame. */
function lightOffset(r: number, angle: number) {
  const wx = -0.35 * r;
  const wy = -0.42 * r;
  const c = Math.cos(-angle);
  const s = Math.sin(-angle);
  return vec(wx * c - wy * s, wx * s + wy * c);
}

function shellPaths(r: number) {
  const hingeY = 0.75 * r;
  const outline = Skia.PathBuilder.Make();
  outline.moveTo(-0.42 * r, hingeY + 0.05 * r);
  outline.lineTo(-0.45 * r, hingeY - 0.28 * r);
  for (let i = 0; i <= 48; i++) {
    const phi = -1.12 + (2.24 * i) / 48;
    const rho = 1.5 * r * (1 + 0.035 * Math.cos(phi * 16));
    outline.lineTo(Math.sin(phi) * rho, hingeY - Math.cos(phi) * rho);
  }
  outline.lineTo(0.45 * r, hingeY - 0.28 * r);
  outline.lineTo(0.42 * r, hingeY + 0.05 * r);
  outline.close();
  const ribs = Skia.PathBuilder.Make();
  for (let k = -7; k <= 7; k++) {
    const phi = (k / 7) * 1.05;
    ribs.moveTo(0, hingeY - 0.1 * r);
    ribs.lineTo(Math.sin(phi) * 1.45 * r, hingeY - Math.cos(phi) * 1.45 * r);
  }
  return { outline: outline.build(), detail: ribs.build() };
}

function starPaths(r: number, seed: number) {
  const outline = Skia.PathBuilder.Make();
  const arms = 5;
  for (let i = 0; i < arms * 2; i++) {
    const a = (i / (arms * 2)) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 === 0 ? r * (0.95 + ((seed * (i + 1)) % 7) * 0.012) : r * 0.38;
    if (i === 0) outline.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else outline.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  outline.close();
  const dots = Skia.PathBuilder.Make();
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 - Math.PI / 2;
    for (let k = 1; k <= 3; k++) {
      const d = r * 0.22 * k;
      dots.addCircle(Math.cos(a) * d, Math.sin(a) * d, r * 0.045);
    }
  }
  return { outline: outline.build(), detail: dots.build() };
}

function glassPath(r: number, seed: number) {
  const p = Skia.PathBuilder.Make();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rr = r * (0.72 + 0.28 * (((seed * (i + 3) * 7919) % 100) / 100));
    if (i === 0) p.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else p.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  p.close();
  return { outline: p.build(), detail: null };
}

/** A hexagonal crystal point seen from above: an outline and the facet lines meeting at its tip. */
function crystalPaths(r: number) {
  const outline = Skia.PathBuilder.Make();
  const facets = Skia.PathBuilder.Make();
  const pts: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pts.push([Math.cos(a) * r * 1.15, Math.sin(a) * r * 0.62]);
  }
  pts.forEach(([x, y], i) => (i === 0 ? outline.moveTo(x, y) : outline.lineTo(x, y)));
  outline.close();
  const tip: [number, number] = [r * 0.25, -r * 0.08];
  pts.forEach(([x, y]) => {
    facets.moveTo(tip[0], tip[1]);
    facets.lineTo(x, y);
  });
  return { outline: outline.build(), detail: facets.build() };
}

function leafPaths(r: number) {
  const outline = Skia.PathBuilder.Make();
  outline.moveTo(0, -r * 1.25);
  outline.cubicTo(r * 0.85, -r * 0.6, r * 0.8, r * 0.55, 0, r * 1.05);
  outline.cubicTo(-r * 0.8, r * 0.55, -r * 0.85, -r * 0.6, 0, -r * 1.25);
  outline.close();
  const veins = Skia.PathBuilder.Make();
  veins.moveTo(0, -r * 1.1);
  veins.lineTo(0, r * 1.35); // midrib and stem
  for (let k = -2; k <= 2; k++) {
    const y = k * r * 0.32;
    veins.moveTo(0, y + r * 0.12);
    veins.lineTo(r * 0.5, y - r * 0.18);
    veins.moveTo(0, y + r * 0.12);
    veins.lineTo(-r * 0.5, y - r * 0.18);
  }
  return { outline: outline.build(), detail: veins.build() };
}

function useShapes(kind: ObjectKind, r: number, seed: number): { outline: SkPath | null; detail: SkPath | null } {
  return useMemo(() => {
    switch (kind) {
      case 'shell':
        return shellPaths(r);
      case 'starfish':
        return starPaths(r, seed);
      case 'glass':
        return glassPath(r, seed);
      case 'crystal':
        return crystalPaths(r);
      case 'leaf':
        return leafPaths(r);
      default:
        return { outline: null, detail: null };
    }
  }, [kind, r, seed]);
}

function Body({ s }: { s: ObjectSprite }) {
  const { r, kind, seed, aspect } = s;
  const lo = lightOffset(r, s.rot - s.turn);
  const { outline, detail } = useShapes(kind, r, seed);

  if (kind === 'pebble' || kind === 'stone') {
    const [light, mid, dark] = pick(kind === 'stone' ? STONES : PEBBLES, seed);
    return (
      <Group>
        <Oval rect={rect(-r, -r * aspect, r * 2, r * 2 * aspect)}>
          <RadialGradient c={lo} r={r * 1.7} colors={[light, mid, dark]} positions={[0, 0.55, 1]} />
        </Oval>
        {kind === 'stone' ? (
          // A faint mineral band across the stone.
          <Oval rect={rect(-r * 0.85, -r * aspect * 0.08, r * 1.7, r * aspect * 0.16)} color="rgba(255,255,255,0.10)">
            <BlurMask blur={r * 0.05} style="normal" />
          </Oval>
        ) : null}
      </Group>
    );
  }

  if (kind === 'marble') {
    const tint = pick(MARBLES, seed);
    return (
      <Group>
        <Circle cx={0} cy={0} r={r}>
          <RadialGradient
            c={lo}
            r={r * 1.8}
            colors={['rgba(255,255,255,0.93)', rgba(tint, 0.87), rgba(tint, 1), 'rgba(11,26,34,0.94)']}
            positions={[0, 0.25, 0.7, 1]}
          />
        </Circle>
        <Circle cx={-lo.x * 0.55} cy={-lo.y * 0.55} r={r * 0.32} color={rgba(tint, 0.4)}>
          <BlurMask blur={r * 0.2} style="normal" />
        </Circle>
        <Circle cx={lo.x * 0.85} cy={lo.y * 0.85} r={r * 0.17} color="rgba(255,255,255,0.9)">
          <BlurMask blur={r * 0.05} style="normal" />
        </Circle>
      </Group>
    );
  }

  if (!outline) return null;

  if (kind === 'glass' || kind === 'crystal') {
    const tint = pick(kind === 'glass' ? GLASS : CRYSTALS, seed);
    return (
      <Group>
        <Path path={outline} color={rgba(tint, kind === 'glass' ? 0.7 : 0.62)}>
          {kind === 'glass' ? <CornerPathEffect r={r * 0.45} /> : null}
        </Path>
        {detail ? <Path path={detail} style="stroke" strokeWidth={r * 0.05} color="rgba(255,255,255,0.45)" /> : null}
        <Path path={outline} style="stroke" strokeWidth={r * 0.1} color="rgba(255,255,255,0.3)">
          {kind === 'glass' ? <CornerPathEffect r={r * 0.45} /> : null}
        </Path>
        <Circle cx={lo.x * 0.6} cy={lo.y * 0.6} r={r * 0.3} color="rgba(255,255,255,0.4)">
          <BlurMask blur={r * 0.25} style="normal" />
        </Circle>
      </Group>
    );
  }

  if (kind === 'shell' && detail) {
    const [rim, hinge] = pick(SHELLS, seed);
    return (
      <Group>
        <Path path={outline}>
          <LinearGradient start={vec(0, 0.75 * r)} end={vec(0, -0.8 * r)} colors={[hinge, rim]} />
        </Path>
        <Path path={detail} style="stroke" strokeWidth={r * 0.07} strokeCap="round" color="rgba(110,74,58,0.22)" />
        <Path path={outline} style="stroke" strokeWidth={r * 0.05} color="rgba(110,74,58,0.19)" />
        <Circle cx={lo.x} cy={lo.y} r={r * 1.2} color="rgba(255,255,255,0.12)">
          <BlurMask blur={r * 0.6} style="normal" />
        </Circle>
      </Group>
    );
  }

  if (kind === 'starfish' && detail) {
    const [light, dark] = pick(STARFISH, seed);
    return (
      <Group>
        <Path path={outline}>
          <CornerPathEffect r={r * 0.25} />
          <RadialGradient c={lo} r={r * 1.6} colors={[light, dark]} />
        </Path>
        <Path path={detail} color="rgba(255,236,214,0.55)" />
      </Group>
    );
  }

  if (kind === 'leaf' && detail) {
    const [light, dark] = pick(LEAVES, seed);
    return (
      <Group>
        <Path path={outline}>
          <LinearGradient start={vec(-r, -r)} end={vec(r, r)} colors={[light, dark]} />
        </Path>
        <Path path={detail} style="stroke" strokeWidth={r * 0.05} strokeCap="round" color="rgba(40,30,10,0.28)" />
      </Group>
    );
  }
  return null;
}

function Sprite({ s }: { s: ObjectSprite }) {
  const { x, y, r, lift, aspect, squash } = s;
  const angle = s.rot - s.turn;
  const translucent = s.kind === 'marble' || s.kind === 'glass' || s.kind === 'crystal';
  const flat = s.kind === 'leaf';
  // Things in the air rise toward the viewer and cast a shadow away from the light.
  const bx = x - lift * 0.4;
  const by = y - lift * 1.1;
  const sx = x + r * (flat ? 0.08 : 0.22) + lift * 0.9;
  const sy = y + r * (flat ? 0.1 : 0.28) * squash + lift * 0.7;
  const shadowAlpha = translucent ? 0.22 : flat ? 0.2 : 0.38;
  const shadowAspect = s.kind === 'pebble' || s.kind === 'stone' ? aspect : 1;
  return (
    <Group opacity={s.opacity}>
      <Group transform={[{ translateX: sx }, { translateY: sy }, { scaleY: squash }, { rotate: angle }]}>
        <Oval rect={rect(-r, -r * shadowAspect, r * 2, r * 2 * shadowAspect)} color={`rgba(25,15,5,${shadowAlpha})`}>
          <BlurMask blur={r * 0.22 + lift * 0.25} style="normal" />
        </Oval>
      </Group>
      {translucent ? (
        // Light passing through glass makes a coloured glow on the sand.
        <Circle
          cx={x + r * 0.4}
          cy={y + r * 0.45 * squash}
          r={r * 0.5}
          color={rgba(pick(s.kind === 'marble' ? MARBLES : s.kind === 'glass' ? GLASS : CRYSTALS, s.seed), 0.33)}>
          <BlurMask blur={r * 0.35} style="normal" />
        </Circle>
      ) : null}
      <Group transform={[{ translateX: bx }, { translateY: by }, { scaleY: s.kind === 'marble' ? 1 : squash }, { rotate: angle }]}>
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
