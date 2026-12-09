import type { SandField } from './SandField';

/**
 * Loose grains flicked up by a moving finger. Each grain carries a little sand
 * taken from the tray and drops it back where it lands, so the total amount of
 * sand stays constant. Positions are in grid cells; `z` is height above the
 * surface, used for the arc and the shadow offset.
 */

const MAX_GRAINS = 220;
const GRAVITY = 0.11;
const AIR_DRAG = 0.9;
const GRAIN_MASS = 0.0025;

type Grain = { x: number; y: number; z: number; vx: number; vy: number; vz: number; mass: number; tone: number };

export class Grains {
  private grains: Grain[] = [];

  get active() {
    return this.grains.length > 0;
  }

  /** Spray grains off the leading edge of a moving fingertip. */
  spray(field: SandField, x: number, y: number, dirX: number, dirY: number, speed: number, radius: number) {
    // speed is in cells per frame; slow, careful strokes barely disturb the surface.
    const count = Math.min(5, Math.floor((speed - 0.6) * 1.6));
    for (let n = 0; n < count && this.grains.length < MAX_GRAINS; n++) {
      const spread = (Math.random() - 0.5) * 1.8;
      const sx = x + dirX * radius * 0.9 - dirY * spread * radius * 0.6;
      const sy = y + dirY * radius * 0.9 + dirX * spread * radius * 0.6;
      const mass = field.take(sx, sy, GRAIN_MASS);
      if (mass <= 0) continue;
      const kick = speed * (0.35 + Math.random() * 0.45);
      this.grains.push({
        x: sx,
        y: sy,
        z: 0,
        vx: dirX * kick - dirY * spread * 0.4,
        vy: dirY * kick + dirX * spread * 0.4,
        vz: 0.35 + Math.random() * 0.6,
        mass,
        tone: Math.random(),
      });
    }
  }

  /** Advance one frame; landed grains settle back into the sand. */
  step(field: SandField) {
    const next: Grain[] = [];
    for (const g of this.grains) {
      g.x += g.vx;
      g.y += g.vy;
      g.z += g.vz;
      g.vx *= AIR_DRAG;
      g.vy *= AIR_DRAG;
      g.vz -= GRAVITY;
      if (g.z <= 0) field.deposit(g.x, g.y, g.mass);
      else next.push(g);
    }
    this.grains = next;
  }

  clear() {
    this.grains = [];
  }

  /** Visit every airborne grain (for rendering). */
  forEach(fn: (x: number, y: number, z: number, tone: number) => void) {
    for (const g of this.grains) fn(g.x, g.y, g.z, g.tone);
  }
}
