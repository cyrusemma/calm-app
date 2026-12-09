import type { SandField } from './SandField';

/**
 * Airborne particles: grains flicked up by a moving finger, streams of poured
 * sand, water drops, and the splash when something lands. Every sand grain
 * carries real sand mass and puts it down where it lands; water drops add
 * water. Positions are in grid cells; `z` is height above the surface, used
 * for the falling arc and the shadow offset.
 */

const MAX_PARTICLES = 900;
const GRAVITY = 0.11;
const AIR_DRAG = 0.9;

export const ParticleKind = { Sand: 0, Water: 1 } as const;
type Kind = (typeof ParticleKind)[keyof typeof ParticleKind];

type Particle = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  mass: number;
  tone: number;
  kind: Kind;
};

/** Roughly normal random number, for natural-looking spread. */
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

export class Grains {
  private particles: Particle[] = [];

  get active() {
    return this.particles.length > 0;
  }

  /** Spray grains off the leading edge of a moving fingertip. */
  spray(
    field: SandField,
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    speed: number,
    radius: number,
    looseness: number,
    grainMass: number,
  ) {
    // speed is in cells per frame; slow, careful strokes barely disturb the surface.
    const count = Math.min(6, Math.floor((speed - 0.6) * 1.6 * looseness));
    for (let n = 0; n < count && this.particles.length < MAX_PARTICLES; n++) {
      const spread = (Math.random() - 0.5) * 1.8;
      const sx = x + dirX * radius * 0.9 - dirY * spread * radius * 0.6;
      const sy = y + dirY * radius * 0.9 + dirX * spread * radius * 0.6;
      const mass = field.take(sx, sy, grainMass);
      if (mass <= 0) continue;
      const kick = speed * (0.35 + Math.random() * 0.45);
      this.push(sx, sy, 0, dirX * kick - dirY * spread * 0.4, dirY * kick + dirX * spread * 0.4, 0.35 + Math.random() * 0.6, mass, ParticleKind.Sand);
    }
  }

  /** A falling stream (sand or water) from a hand held above the tray. */
  pour(x: number, y: number, spread: number, count: number, massEach: number, kind: Kind) {
    for (let n = 0; n < count && this.particles.length < MAX_PARTICLES; n++) {
      this.push(
        x + gauss() * spread,
        y + gauss() * spread,
        7 + Math.random() * 2.5,
        gauss() * 0.04,
        gauss() * 0.04,
        -0.2 - Math.random() * 0.15,
        massEach,
        kind,
      );
    }
  }

  /** Something heavy landed: sand jumps up in a ring around it. */
  splash(field: SandField, x: number, y: number, radius: number, count: number, grainMass: number) {
    for (let n = 0; n < count && this.particles.length < MAX_PARTICLES; n++) {
      const a = Math.random() * Math.PI * 2;
      const sx = x + Math.cos(a) * radius;
      const sy = y + Math.sin(a) * radius;
      const mass = field.take(sx, sy, grainMass);
      if (mass <= 0) continue;
      const v = 0.25 + Math.random() * 0.45;
      this.push(sx, sy, 0, Math.cos(a) * v, Math.sin(a) * v, 0.5 + Math.random() * 0.7, mass, ParticleKind.Sand);
    }
  }

  private push(x: number, y: number, z: number, vx: number, vy: number, vz: number, mass: number, kind: Kind) {
    this.particles.push({ x, y, z, vx, vy, vz, mass, kind, tone: Math.random() });
  }

  /** Advance one frame; landed particles settle into the tray. */
  step(field: SandField) {
    const next: Particle[] = [];
    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.z += p.vz;
      p.vx *= AIR_DRAG;
      p.vy *= AIR_DRAG;
      p.vz -= GRAVITY;
      if (p.z > 0) {
        next.push(p);
      } else if (p.kind === ParticleKind.Water) {
        field.addWater(p.x, p.y, p.mass);
      } else {
        field.deposit(p.x, p.y, p.mass);
      }
    }
    this.particles = next;
  }

  clear() {
    this.particles = [];
  }

  /** Visit every airborne particle (for rendering). */
  forEach(fn: (x: number, y: number, z: number, tone: number, kind: Kind) => void) {
    for (const p of this.particles) fn(p.x, p.y, p.z, p.tone, p.kind);
  }
}
