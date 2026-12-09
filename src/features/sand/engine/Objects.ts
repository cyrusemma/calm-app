import type { Grains } from './Grains';
import type { SandField } from './SandField';

/**
 * Things placed in the sand: pebbles, shells, marbles and sea glass.
 *
 * - Dropped objects fall, thump into the sand leaving a little crater with a
 *   raised rim, and kick up a ring of grains. Heavier ones sink deeper, and
 *   dry sand gives way more than packed damp sand.
 * - Dragging an object ploughs a furrow, pushing a bow wave of sand.
 * - A finger running into an object shoves it along.
 * - Pour sand over an object and it disappears under the surface; dig and it
 *   comes back.
 *
 * Positions and radii are in grid cells.
 */

export type ObjectKind = 'pebble' | 'shell' | 'marble' | 'glass';

export type SandObject = {
  id: number;
  kind: ObjectKind;
  x: number;
  y: number;
  /** Height above the sand while falling. */
  z: number;
  vz: number;
  r: number;
  /** Rotation in radians. */
  rot: number;
  /** Height/width of the outline (pebbles are oval). */
  aspect: number;
  mass: number;
  /** Sand height under the object's bottom. */
  bottom: number;
  seed: number;
};

/** Size in points and relative weight of each kind. */
export const OBJECT_SPECS: Record<ObjectKind, { radius: number; mass: number }> = {
  pebble: { radius: 11, mass: 1 },
  shell: { radius: 13, mass: 0.45 },
  marble: { radius: 8, mass: 0.8 },
  glass: { radius: 10, mass: 0.5 },
};

export const MAX_OBJECTS = 40;
const GRAVITY = 0.22;

/** Height the object stands above its bottom, in height units. */
const thickness = (o: SandObject) => 0.05 + o.r * 0.012;
/** How far an object sinks into the sand it sits on. */
const sinkDepth = (o: SandObject, wetness: number) => (0.025 + o.mass * 0.045) * (1 - wetness * 0.5);

export type Landing = { object: SandObject; impact: number };

export class Objects {
  items: SandObject[] = [];
  private nextId = 1;

  get falling() {
    return this.items.some((o) => o.z > 0);
  }

  get isFull() {
    return this.items.length >= MAX_OBJECTS;
  }

  /** Drop a new object from just above the tray. `cell` is the grid cell size in points. */
  drop(kind: ObjectKind, x: number, y: number, cell: number) {
    if (this.isFull) return;
    const spec = OBJECT_SPECS[kind];
    const size = 0.8 + Math.random() * 0.4;
    this.items.push({
      id: this.nextId++,
      kind,
      x,
      y,
      z: 9,
      vz: 0,
      r: (spec.radius / cell) * size,
      rot: Math.random() * Math.PI * 2,
      aspect: kind === 'pebble' ? 0.62 + Math.random() * 0.3 : 1,
      mass: spec.mass * size * size,
      bottom: 0,
      seed: Math.floor(Math.random() * 1000),
    });
  }

  /** Topmost resting object under a point, if any. */
  hit(x: number, y: number): SandObject | undefined {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const o = this.items[i];
      if (Math.hypot(o.x - x, o.y - y) < o.r * 1.2 + 1) return o;
    }
    return undefined;
  }

  /** Move a dragged object, ploughing a furrow through the sand. */
  drag(o: SandObject, x: number, y: number, field: SandField) {
    const dx = x - o.x;
    const dy = y - o.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.2) return;
    const steps = Math.ceil(dist / Math.max(0.5, o.r * 0.4));
    const sx = o.x;
    const sy = o.y;
    for (let s = 1; s <= steps; s++) {
      this.plough(o, sx + (dx * s) / steps - o.x, sy + (dy * s) / steps - o.y, field);
    }
  }

  /** Shove resting objects out of the way of a tool at (x, y). Returns true if one moved. */
  push(x: number, y: number, radius: number, field: SandField) {
    let moved = false;
    for (const o of this.items) {
      if (o.z > 0) continue;
      const dx = o.x - x;
      const dy = o.y - y;
      const d = Math.hypot(dx, dy);
      const min = radius + o.r * 0.85;
      if (d >= min || d === 0) continue;
      const k = (min - d) / d;
      this.plough(o, dx * k, dy * k, field);
      moved = true;
    }
    return moved;
  }

  /** Move an object by (mx, my), pushing sand in front of it. */
  private plough(o: SandObject, mx: number, my: number, field: SandField) {
    const len = Math.hypot(mx, my);
    o.x = Math.min(field.cols - 1, Math.max(0, o.x + mx));
    o.y = Math.min(field.rows - 1, Math.max(0, o.y + my));
    if (len === 0) return;
    const sink = sinkDepth(o, field.wetAt(o.x, o.y));
    // Follow the ground down into hollows, but climb only slowly, so the object
    // pushes through its own bow wave instead of riding up over it.
    const ahead = field.heightAt(o.x + (mx / len) * o.r, o.y + (my / len) * o.r);
    const surface = Math.min(o.bottom + sink + 0.002, ahead);
    field.stamp({ x: o.x, y: o.y, radius: o.r * 0.95, depth: sink, dirX: mx / len, dirY: my / len, surface });
    o.bottom = surface - sink;
  }

  /** Advance falling objects. Returns the objects that landed this frame. */
  step(field: SandField, grains: Grains, grainMass: number): Landing[] {
    const landed: Landing[] = [];
    for (const o of this.items) {
      if (o.z <= 0) continue;
      o.vz -= GRAVITY;
      o.z += o.vz;
      if (o.z > 0) continue;
      o.z = 0;
      const impact = Math.min(1, -o.vz / 2.2) * o.mass;
      const surface = field.heightAt(o.x, o.y);
      const sink = sinkDepth(o, field.wetAt(o.x, o.y));
      field.stamp({ x: o.x, y: o.y, radius: o.r * 1.1, depth: sink, dirX: 0, dirY: 0, surface });
      o.bottom = surface - sink;
      grains.splash(field, o.x, o.y, o.r * 1.15, Math.round(6 + impact * 14), grainMass);
      landed.push({ object: o, impact });
    }
    return landed;
  }

  /** 0 = fully visible, 1 = completely buried under sand. */
  buried(o: SandObject, field: SandField) {
    if (o.z > 0) return 0;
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
    this.items = items.map((o) => ({ ...o, z: 0, vz: 0 }));
  }
}
