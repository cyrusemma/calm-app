import type { Grains } from './Grains';
import type { SandField } from './SandField';

/**
 * Things placed in the sand: stones, pebbles, shells, starfish, marbles, sea
 * glass, crystals and leaves.
 *
 * - Dropped objects fall and thump into the sand, leaving a little crater with
 *   a raised rim and kicking up a ring of grains. Heavier ones sink deeper,
 *   and dry sand gives way more than packed damp sand.
 * - Dropped into a puddle, they splash: a crown of droplets leaps out and the
 *   water is pushed aside, then sloshes back.
 * - Leaves flutter down, and float: on water they drift downhill with the flow.
 * - Dragging an object ploughs a furrow, pushing a bow wave of sand (and water).
 * - A finger or tool running into an object shoves it along.
 * - Pour sand over an object and it disappears under the surface; dig and it
 *   comes back.
 *
 * Positions and radii are in grid cells.
 */

export type ObjectKind = 'stone' | 'pebble' | 'shell' | 'starfish' | 'marble' | 'glass' | 'crystal' | 'leaf';

export type SandObject = {
  id: number;
  kind: ObjectKind;
  x: number;
  y: number;
  /** Height above the sand while falling. */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  /** Rotation in radians. */
  rot: number;
  /** Height/width of the outline (pebbles and stones are oval). */
  aspect: number;
  mass: number;
  /** Sand (or water) height under the object's bottom. */
  bottom: number;
  floating: boolean;
  seed: number;
};

type Spec = {
  /** Radius in points. */
  radius: number;
  mass: number;
  /** Light enough to float on water. */
  floats: boolean;
  /** Falls gently, swaying, instead of dropping straight down. */
  flutters: boolean;
  aspect: [number, number];
};

export const OBJECT_SPECS: Record<ObjectKind, Spec> = {
  stone: { radius: 20, mass: 1.6, floats: false, flutters: false, aspect: [0.6, 0.85] },
  pebble: { radius: 10, mass: 1, floats: false, flutters: false, aspect: [0.62, 0.92] },
  shell: { radius: 13, mass: 0.45, floats: false, flutters: false, aspect: [1, 1] },
  starfish: { radius: 15, mass: 0.35, floats: false, flutters: false, aspect: [1, 1] },
  marble: { radius: 8, mass: 0.8, floats: false, flutters: false, aspect: [1, 1] },
  glass: { radius: 10, mass: 0.5, floats: false, flutters: false, aspect: [1, 1] },
  crystal: { radius: 12, mass: 0.9, floats: false, flutters: false, aspect: [1, 1] },
  leaf: { radius: 14, mass: 0.08, floats: true, flutters: true, aspect: [1, 1] },
};

export const MAX_OBJECTS = 40;
const GRAVITY = 0.22;
/** Water deeper than this counts as a puddle. */
const PUDDLE = 0.006;

/** Height the object stands above its bottom, in height units. */
const thickness = (o: SandObject) => (o.kind === 'leaf' ? 0.015 : 0.05 + o.r * 0.012);
/** How far an object sinks into the sand it sits on. */
const sinkDepth = (o: SandObject, wetness: number) => (0.025 + o.mass * 0.045) * (1 - wetness * 0.5);

export type Landing = { object: SandObject; impact: number; inWater: boolean };

export class Objects {
  items: SandObject[] = [];
  private nextId = 1;

  /** True while anything is falling or drifting on water. */
  get moving() {
    return this.items.some((o) => o.z > 0 || (o.floating && Math.abs(o.vx) + Math.abs(o.vy) > 0.004));
  }

  get floating() {
    return this.items.some((o) => o.floating);
  }

  get isFull() {
    return this.items.length >= MAX_OBJECTS;
  }

  /** Drop a new object from just above the tray. `cell` is the grid cell size in points. */
  drop(kind: ObjectKind, x: number, y: number, cell: number) {
    if (this.isFull) return;
    const spec = OBJECT_SPECS[kind];
    const size = 0.8 + Math.random() * 0.4;
    const [a0, a1] = spec.aspect;
    this.items.push({
      id: this.nextId++,
      kind,
      x,
      y,
      z: spec.flutters ? 14 : 9,
      vx: 0,
      vy: 0,
      vz: 0,
      r: (spec.radius / cell) * size,
      rot: Math.random() * Math.PI * 2,
      aspect: a0 + Math.random() * (a1 - a0),
      mass: spec.mass * size * size,
      bottom: 0,
      floating: false,
      seed: Math.floor(Math.random() * 1000),
    });
  }

  /** Topmost object under a point, if any. Generous, so it is easy to pick up with a finger. */
  hit(x: number, y: number, slop: number): SandObject | undefined {
    let best: SandObject | undefined;
    let bestD = Infinity;
    for (const o of this.items) {
      const d = Math.hypot(o.x - x, o.y - y) - o.r;
      if (d < slop && d < bestD) {
        best = o;
        bestD = d;
      }
    }
    return best;
  }

  /** Move a dragged object, ploughing a furrow through the sand (or a wake through water). */
  drag(o: SandObject, x: number, y: number, field: SandField) {
    const dx = x - o.x;
    const dy = y - o.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.2) return;
    o.z = 0;
    o.vx = 0;
    o.vy = 0;
    const steps = Math.ceil(dist / Math.max(0.5, o.r * 0.4));
    const sx = o.x;
    const sy = o.y;
    for (let s = 1; s <= steps; s++) {
      this.plough(o, sx + (dx * s) / steps - o.x, sy + (dy * s) / steps - o.y, field);
    }
  }

  /** Shove resting objects out of the way of a tool at (x, y). */
  push(x: number, y: number, radius: number, field: SandField) {
    for (const o of this.items) {
      if (o.z > 0) continue;
      const dx = o.x - x;
      const dy = o.y - y;
      const d = Math.hypot(dx, dy);
      const min = radius + o.r * 0.85;
      if (d >= min || d === 0) continue;
      const k = (min - d) / d;
      this.plough(o, dx * k, dy * k, field);
    }
  }

  /** Move an object by (mx, my), pushing sand and water in front of it. */
  private plough(o: SandObject, mx: number, my: number, field: SandField) {
    const len = Math.hypot(mx, my);
    o.x = Math.min(field.cols - 1, Math.max(0, o.x + mx));
    o.y = Math.min(field.rows - 1, Math.max(0, o.y + my));
    if (len === 0) return;
    if (o.floating) {
      field.displaceWater(o.x, o.y, o.r * 0.6);
      return;
    }
    field.displaceWater(o.x, o.y, o.r * 0.9);
    const sink = sinkDepth(o, field.wetAt(o.x, o.y));
    // Follow the ground down into hollows, but climb only slowly, so the object
    // pushes through its own bow wave instead of riding up over it.
    const ahead = field.heightAt(o.x + (mx / len) * o.r, o.y + (my / len) * o.r);
    const surface = Math.min(o.bottom + sink + 0.002, ahead);
    field.stamp({ x: o.x, y: o.y, radius: o.r * 0.95, depth: sink, dirX: mx / len, dirY: my / len, surface });
    o.bottom = surface - sink;
  }

  /**
   * Advance falling and floating objects. Returns the objects that landed this
   * frame, so the caller can play sounds and show ripples.
   */
  step(field: SandField, grains: Grains, grainMass: number): Landing[] {
    const landed: Landing[] = [];
    for (const o of this.items) {
      if (o.z > 0) {
        this.fall(o);
        if (o.z <= 0) landed.push(this.land(o, field, grains, grainMass));
      } else if (OBJECT_SPECS[o.kind].floats) {
        this.drift(o, field);
      }
    }
    return landed;
  }

  private fall(o: SandObject) {
    if (OBJECT_SPECS[o.kind].flutters) {
      // A leaf rocks from side to side as it drifts down.
      o.vz = Math.max(-0.35, o.vz - 0.04);
      const sway = Math.sin(o.z * 0.9 + o.seed) * 0.18;
      o.x += sway;
      o.rot += sway * 0.12;
    } else {
      o.vz -= GRAVITY;
    }
    o.z += o.vz;
  }

  private land(o: SandObject, field: SandField, grains: Grains, grainMass: number): Landing {
    o.z = 0;
    const spec = OBJECT_SPECS[o.kind];
    const impact = Math.min(1, -o.vz / 2.2) * o.mass;
    const depth = field.waterAt(o.x, o.y);
    const inWater = depth > PUDDLE;

    if (inWater && spec.floats) {
      o.floating = true;
      o.bottom = field.heightAt(o.x, o.y) + depth;
      return { object: o, impact: 0.05, inWater };
    }
    if (inWater) {
      const strength = 0.7 + Math.min(1, impact) * 0.8;
      field.displaceWater(o.x, o.y, o.r * 0.95);
      grains.splashWater(field, o.x, o.y, o.r * 1.4, Math.round(10 + impact * 26), strength);
    }

    const surface = field.heightAt(o.x, o.y);
    const sink = spec.flutters ? 0 : sinkDepth(o, field.wetAt(o.x, o.y));
    if (sink > 0) field.stamp({ x: o.x, y: o.y, radius: o.r * 1.1, depth: sink, dirX: 0, dirY: 0, surface });
    o.bottom = surface - sink;
    if (!inWater && sink > 0) grains.splash(field, o.x, o.y, o.r * 1.15, Math.round(6 + impact * 14), grainMass);
    return { object: o, impact, inWater };
  }

  /** Floating things drift downhill on the water surface, and run aground when it drains. */
  private drift(o: SandObject, field: SandField) {
    const depth = field.waterAt(o.x, o.y);
    if (depth <= PUDDLE) {
      if (o.floating) {
        o.floating = false;
        o.vx = 0;
        o.vy = 0;
        o.bottom = field.heightAt(o.x, o.y);
      }
      return;
    }
    o.floating = true;
    const surf = (x: number, y: number) => field.heightAt(x, y) + field.waterAt(x, y);
    const gx = surf(o.x + 1, o.y) - surf(o.x - 1, o.y);
    const gy = surf(o.x, o.y + 1) - surf(o.x, o.y - 1);
    o.vx = (o.vx - gx * 0.5) * 0.9;
    o.vy = (o.vy - gy * 0.5) * 0.9;
    o.x = Math.min(field.cols - 1, Math.max(0, o.x + o.vx));
    o.y = Math.min(field.rows - 1, Math.max(0, o.y + o.vy));
    o.rot += (o.vx - o.vy) * 0.04;
    o.bottom = field.heightAt(o.x, o.y) + depth;
  }

  /** 0 = fully visible, 1 = completely buried under sand. */
  buried(o: SandObject, field: SandField) {
    if (o.z > 0 || o.floating) return 0;
    const k = o.r * 0.55;
    const avg =
      (field.heightAt(o.x, o.y) * 2 +
        field.heightAt(o.x - k, o.y) +
        field.heightAt(o.x + k, o.y) +
        field.heightAt(o.x, o.y - k) +
        field.heightAt(o.x, o.y + k)) /
      6;
    const t = thickness(o);
    return Math.min(1, Math.max(0, (avg - o.bottom - t * 0.9) / (t * 0.9)));
  }

  remove(o: SandObject) {
    this.items = this.items.filter((it) => it !== o);
  }

  clear() {
    this.items = [];
  }

  snapshot(): SandObject[] {
    return this.items.map((o) => ({ ...o }));
  }

  restore(items: SandObject[]) {
    this.items = items.map((o) => ({ ...o, z: 0, vz: 0, vx: 0, vy: 0 }));
    this.nextId = Math.max(this.nextId, ...this.items.map((o) => o.id + 1));
  }
}
