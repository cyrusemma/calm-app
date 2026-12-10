import { vec, SkPoint } from '@shopify/react-native-skia';

import { Camera, project } from './engine/camera';
import { ParticleKind, Grains } from './engine/Grains';
import { Objects } from './engine/Objects';
import type { SandField } from './engine/SandField';
import type { ObjectSprite } from './ObjectSprites';
import type { RippleSprite, SceneLayers } from './SandScene';

/** A ring spreading out on water, in grid cells. */
export type Ripple = { x: number; y: number; age: number; strength: number };
export const RIPPLE_LIFE = 1.6;
const RIPPLE_SPEED = 9;

/** Things that lie flat on the sand foreshorten fully when the tray tilts; rounded ones less. */
const FLAT = new Set(['leaf', 'shell', 'starfish', 'glass']);

/**
 * Turn the simulation's objects, particles and ripples into screen-space
 * drawing layers, for the flat view or projected through the 3D camera.
 */
export function buildLayers(
  field: SandField,
  objects: Objects,
  grains: Grains | null,
  ripples: Ripple[],
  cell: number,
  camera: Camera | null,
  pitch: number,
  yaw: number,
): SceneLayers {
  const c = cell;
  const grainsLight: SkPoint[] = [];
  const grainsDark: SkPoint[] = [];
  const shadows: SkPoint[] = [];
  const drops: SkPoint[] = [];

  grains?.forEach((x, y, z, tone, kind) => {
    let p: SkPoint;
    let shadow: SkPoint | null = null;
    if (camera) {
      const ground = field.heightAt(x, y) * camera.relief;
      const q = project(camera, x * c, y * c, ground + z * c);
      p = vec(q.x, q.y);
      if (z > 0.3) {
        const s = project(camera, x * c + z * c * 0.5, y * c + z * c * 0.4, ground);
        shadow = vec(s.x, s.y);
      }
    } else {
      // Particles rise toward the viewer; their shadows fall away from the light.
      p = vec(x * c - z * c * 0.4, y * c - z * c * 1.1);
      if (z > 0.3) shadow = vec(x * c + z * c * 0.9, y * c + z * c * 0.7);
    }
    if (kind === ParticleKind.Water) drops.push(p);
    else (tone > 0.5 ? grainsLight : grainsDark).push(p);
    if (shadow) shadows.push(shadow);
  });

  const cosPitch = Math.cos(pitch);
  const sprites: ObjectSprite[] = objects.items.map((o) => {
    const opacity = 1 - objects.buried(o, field) * 0.97;
    if (!camera) {
      return {
        id: o.id,
        kind: o.kind,
        x: o.x * c,
        y: o.y * c,
        r: o.r * c,
        rot: o.rot,
        aspect: o.aspect,
        lift: o.z * c,
        opacity,
        seed: o.seed,
        squash: 1,
        turn: 0,
      };
    }
    const q = project(camera, o.x * c, o.y * c, o.bottom * camera.relief);
    return {
      id: o.id,
      kind: o.kind,
      x: q.x,
      y: q.y,
      r: o.r * c * q.scale,
      rot: o.rot,
      aspect: o.aspect,
      lift: o.z * c * q.scale,
      opacity,
      seed: o.seed,
      squash: FLAT.has(o.kind) ? cosPitch : 0.4 + 0.6 * cosPitch,
      turn: yaw,
    };
  });
  // Draw far objects first so near ones overlap them.
  if (camera) sprites.sort((a, b) => a.y - b.y);

  const rippleSprites: RippleSprite[] = ripples.map((r) => {
    const radius = (1.5 + r.age * RIPPLE_SPEED) * c;
    const alpha = (1 - r.age / RIPPLE_LIFE) * 0.45 * r.strength;
    if (!camera) return { x: r.x * c, y: r.y * c, rx: radius, ry: radius, alpha };
    const water = (field.heightAt(r.x, r.y) + field.waterAt(r.x, r.y)) * camera.relief;
    const q = project(camera, r.x * c, r.y * c, water);
    return { x: q.x, y: q.y, rx: radius * q.scale, ry: radius * q.scale * cosPitch, alpha };
  });

  return { grainsLight, grainsDark, shadows, drops, sprites, ripples: rippleSprites };
}

/** Age ripples by one frame and drop finished ones. Returns true while any remain. */
export function stepRipples(ripples: Ripple[]): boolean {
  for (let i = ripples.length - 1; i >= 0; i--) {
    ripples[i].age += 1 / 60;
    if (ripples[i].age >= RIPPLE_LIFE) ripples.splice(i, 1);
  }
  return ripples.length > 0;
}
