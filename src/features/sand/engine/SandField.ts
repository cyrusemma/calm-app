import { mouldProfile, type MouldShape } from './moulds';

/**
 * A tray of sand stored as three fields per grid cell:
 *
 * - `heights`: the sand surface. Pressing, raking and digging move sand around
 *   (never delete it), and `relax()` lets over-steep slopes slide down to the
 *   sand's angle of repose.
 * - `wet`: how damp the sand is (0..1). Damp sand is cohesive and holds steep
 *   walls (so moulds and castles stand up); soaked sand turns to slurry and
 *   slumps; dry sand trickles. Wet sand slowly dries out again.
 * - `water`: standing water depth. It flows downhill into hollows, pools,
 *   carries a little sand with it when it runs fast, and soaks into the sand.
 *
 * Coordinates are in grid cells. Heights are around BASE (0.5) and stay in 0..1.
 */

export const BASE = 0.5;
/** Water depth that maps to full brightness in the GPU texture. */
export const WATER_SCALE = 0.12;

/** Fraction of over-steep excess moved per relaxation pass. */
const SLIDE_RATE = 0.5;
/** Below this the sand counts as settled and relaxation stops. */
const SETTLED = 0.0004;
/** The tray floor: digging can't go below this. */
const FLOOR = 0.03;
/** The tallest sand can pile. */
const MAX_HEIGHT = 0.96;

// Water
const FLOW = 0.2;
const MAX_SHARE = 0.24;
const SOAK = 0.0003;
const SOAK_TO_WET = 30;
const EVAPORATE = 0.000015;
const CAPILLARY = 0.025;
const ERODE_THRESHOLD = 0.0015;
const ERODE = 0.12;
/** Wetness lost per frame while drying (a minute or two for a damp patch). */
const DRY = 0.00005;

/**
 * How much steeper than dry sand a slope can stand at this wetness. Damp sand
 * is held together by water bridges between grains; soaked sand flows.
 */
function cohesion(w: number) {
  if (w < 0.05) return 1;
  if (w < 0.35) return 1 + 3.2 * ((w - 0.05) / 0.3);
  if (w < 0.85) return 4.2;
  return 4.2 - 3.6 * ((w - 0.85) / 0.15);
}

export type Stamp = {
  x: number;
  y: number;
  radius: number;
  depth: number;
  /** Unit direction of motion, or 0,0 for a press without movement. */
  dirX: number;
  dirY: number;
  /** Height the tool presses down from; defaults to the level tray surface. */
  surface?: number;
};

export type FieldSnapshot = { heights: Float32Array; wet: Float32Array; water: Float32Array };

/** A tray saved for the garden. */
export type SavedField = { cols: number; rows: number; heights: Uint16Array; wet: Uint8Array; water: Uint8Array };

export class SandField {
  readonly cols: number;
  readonly rows: number;
  readonly heights: Float32Array;
  readonly wet: Float32Array;
  readonly water: Float32Array;
  readonly pixels: Uint8Array;
  readonly wetPixels: Uint8Array;
  /** Increments whenever wetness or water change, so the GPU copy can be refreshed lazily. */
  wetVersion = 0;
  /** Dry angle of repose for the current sand (max height step per cell). */
  private talus = 0.085;

  private dirty = { x0: 0, y0: 0, x1: -1, y1: -1 };
  private sweepRow = -1;
  private sweepCarry: Float32Array;
  private waterActive = false;
  private anyWet = false;
  /**
   * Per-cell variation in how steeply sand can stand. Real grains pack
   * irregularly; without this, piles settle into a grid-aligned diamond.
   */
  private grip: Float32Array;

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    const n = cols * rows;
    this.heights = new Float32Array(n);
    this.wet = new Float32Array(n);
    this.water = new Float32Array(n);
    this.pixels = new Uint8Array(n * 4);
    this.wetPixels = new Uint8Array(n * 4);
    this.sweepCarry = new Float32Array(cols);
    this.grip = new Float32Array(n);
    for (let i = 0; i < n; i++) this.grip[i] = 0.7 + Math.random() * 0.6;
    this.fillFresh();
  }

  /** Level, dry sand with faint wind ripples, like a freshly poured tray. */
  fillFresh() {
    const { cols, rows, heights } = this;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const ripple =
          Math.sin(x * 0.21 + Math.sin(y * 0.05) * 2.2) * 0.006 +
          Math.sin((x + y) * 0.09) * 0.004 +
          Math.sin(y * 0.031 - x * 0.017) * 0.006;
        heights[y * cols + x] = BASE + ripple;
      }
    }
    this.wet.fill(0);
    this.water.fill(0);
    this.waterActive = false;
    this.anyWet = false;
    this.wetVersion++;
    this.clearDirty();
  }

  /** Change the sand's dry angle of repose; slopes re-settle to suit. */
  setTalus(talus: number) {
    if (talus === this.talus) return;
    this.talus = talus;
    this.markAll();
  }

  snapshot(): FieldSnapshot {
    return { heights: this.heights.slice(), wet: this.wet.slice(), water: this.water.slice() };
  }

  restore(s: FieldSnapshot) {
    this.heights.set(s.heights);
    this.wet.set(s.wet);
    this.water.set(s.water);
    this.waterActive = s.water.some((w) => w > 0);
    this.anyWet = this.waterActive || s.wet.some((w) => w > 0);
    this.wetVersion++;
    this.markAll();
  }

  /** A compact copy of the tray for saving: 16-bit heights, 8-bit wetness and water. */
  export(): SavedField {
    const n = this.heights.length;
    const heights = new Uint16Array(n);
    const wet = new Uint8Array(n);
    const water = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      heights[i] = Math.round(Math.min(1, Math.max(0, this.heights[i])) * 65535);
      wet[i] = Math.round(Math.min(1, this.wet[i]) * 255);
      water[i] = Math.round(Math.min(1, this.water[i] / (WATER_SCALE * 2)) * 255);
    }
    return { cols: this.cols, rows: this.rows, heights, wet, water };
  }

  /**
   * Load a saved tray, resampling it if it was made on a tray of a different
   * size (another phone, or a different screen layout).
   */
  import(saved: SavedField) {
    const { cols, rows } = this;
    const sx = (saved.cols - 1) / Math.max(1, cols - 1);
    const sy = (saved.rows - 1) / Math.max(1, rows - 1);
    const sample = (src: ArrayLike<number>, x: number, y: number) => {
      const fx = Math.min(saved.cols - 1.001, x * sx);
      const fy = Math.min(saved.rows - 1.001, y * sy);
      const xi = Math.floor(fx);
      const yi = Math.floor(fy);
      const tx = fx - xi;
      const ty = fy - yi;
      const i = yi * saved.cols + xi;
      return (
        src[i] * (1 - tx) * (1 - ty) +
        src[i + 1] * tx * (1 - ty) +
        src[i + saved.cols] * (1 - tx) * ty +
        src[i + saved.cols + 1] * tx * ty
      );
    };
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        this.heights[i] = sample(saved.heights, x, y) / 65535;
        this.wet[i] = sample(saved.wet, x, y) / 255;
        this.water[i] = (sample(saved.water, x, y) / 255) * WATER_SCALE * 2;
      }
    }
    this.waterActive = this.water.some((w) => w > 0);
    this.anyWet = this.waterActive || this.wet.some((w) => w > 0);
    this.wetVersion++;
    this.markAll();
  }

  get isSettling() {
    return this.dirty.x1 >= this.dirty.x0 || this.sweepRow >= 0;
  }

  get hasWater() {
    return this.waterActive;
  }

  get isWet() {
    return this.anyWet;
  }

  private index(x: number, y: number) {
    const xi = Math.min(this.cols - 1, Math.max(0, Math.round(x)));
    const yi = Math.min(this.rows - 1, Math.max(0, Math.round(y)));
    return yi * this.cols + xi;
  }

  heightAt(x: number, y: number) {
    return this.heights[this.index(x, y)];
  }

  wetAt(x: number, y: number) {
    return this.wet[this.index(x, y)];
  }

  waterAt(x: number, y: number) {
    return this.water[this.index(x, y)];
  }

  /** Lift a little water out of a puddle (a splash droplet). Returns the amount taken. */
  takeWater(x: number, y: number, amount: number): number {
    const i = this.index(x, y);
    const taken = Math.min(amount, this.water[i]);
    this.water[i] -= taken;
    return taken;
  }

  /**
   * Something solid pushed into a puddle: the water under it is shoved out to
   * a ring around it, which then sloshes back. Returns how much water moved.
   */
  displaceWater(cx: number, cy: number, radius: number): number {
    let moved = 0;
    this.forDisc(cx, cy, radius, (i, _d2, dx, dy) => {
      const w = this.water[i];
      if (w <= 0) return;
      this.water[i] = 0;
      moved += w;
      const d = Math.hypot(dx, dy) || 1;
      this.splat(this.water, cx + (dx / d) * (radius + 1.2), cy + (dy / d) * (radius + 1.2), w);
    });
    if (moved > 0) this.wetVersion++;
    return moved;
  }

  /** Average wetness over a disc. */
  wetAround(cx: number, cy: number, radius: number) {
    let sum = 0;
    let n = 0;
    this.forDisc(cx, cy, radius, (i) => {
      sum += this.wet[i];
      n++;
    });
    return n ? sum / n : 0;
  }

  private forDisc(cx: number, cy: number, radius: number, fn: (i: number, d2: number, dx: number, dy: number) => void) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(this.cols - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(this.rows - 1, Math.ceil(cy + radius));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2) fn(y * this.cols + x, d2, dx, dy);
      }
    }
  }

  /** Press the tip of a finger/tine into the sand, pushing sand aside. */
  stamp({ x: cx, y: cy, radius, depth, dirX, dirY, surface = BASE }: Stamp) {
    const { heights } = this;
    const moving = dirX !== 0 || dirY !== 0;
    // Perpendicular to the direction of motion: where displaced sand goes.
    const px = -dirY;
    const py = dirX;
    const r2 = radius * radius;

    this.forDisc(cx, cy, radius, (i, d2, dx, dy) => {
      // Rounded fingertip profile: deepest in the middle.
      const floor = Math.max(FLOOR, surface - depth * (1 - d2 / r2));
      const excess = heights[i] - floor;
      if (excess <= 0) return;
      heights[i] = floor;

      if (moving) {
        // Most sand rolls off to the side it is on; some is bulldozed ahead.
        const along = dx * dirX + dy * dirY;
        let side = dx * px + dy * py;
        if (Math.abs(side) < 0.25) side = i & 1 ? 1 : -1;
        const s = side > 0 ? 1 : -1;
        const out = radius + 0.9;
        this.deposit(cx + dirX * along + px * s * out, cy + dirY * along + py * s * out, excess * 0.78);
        this.deposit(cx + dirX * (radius + 0.6) + px * side * 0.5, cy + dirY * (radius + 0.6) + py * side * 0.5, excess * 0.22);
      } else {
        // A still press pushes sand outward in a ring.
        const d = Math.sqrt(d2);
        const ux = d === 0 ? 1 : dx / d;
        const uy = d === 0 ? 0 : dy / d;
        this.deposit(cx + ux * (radius + 0.9), cy + uy * (radius + 0.9), excess);
      }
    });
    this.markDirty(cx - radius - 3, cy - radius - 3, cx + radius + 3, cy + radius + 3);
  }

  /**
   * Scoop sand up out of a bowl-shaped area, like cupped fingers. Returns how
   * much sand was lifted (it is the caller's to put down somewhere).
   */
  scoop(cx: number, cy: number, radius: number, want: number): number {
    if (want <= 0) return 0;
    const { heights } = this;
    const r2 = radius * radius;
    let weights = 0;
    this.forDisc(cx, cy, radius, (_, d2) => {
      weights += 1 - d2 / r2;
    });
    if (weights === 0) return 0;
    const rate = want / weights;
    let taken = 0;
    this.forDisc(cx, cy, radius, (i, d2) => {
      const t = Math.min(rate * (1 - d2 / r2), heights[i] - FLOOR);
      if (t > 0) {
        heights[i] -= t;
        taken += t;
      }
    });
    this.markDirty(cx - radius - 3, cy - radius - 3, cx + radius + 3, cy + radius + 3);
    return taken;
  }

  /** Remove a little sand at a point (a grain being flicked away). Returns the amount taken. */
  take(x: number, y: number, amount: number): number {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.cols || yi >= this.rows) return 0;
    const i = yi * this.cols + xi;
    const taken = Math.min(amount, Math.max(0, this.heights[i] - FLOOR));
    this.heights[i] -= taken;
    return taken;
  }

  /** Add sand at a fractional position, split bilinearly over 4 cells. */
  deposit(x: number, y: number, amount: number) {
    this.splat(this.heights, x, y, amount);
    this.spill(x, y);
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    this.markDirty(xi - 2, yi - 2, xi + 3, yi + 3);
  }

  /**
   * Sand can't pile higher than the tray allows: anything over the top
   * tumbles off to a random spot nearby.
   */
  private spill(x: number, y: number) {
    const { cols, rows, heights } = this;
    const xi = Math.min(Math.max(Math.floor(x), 0), cols - 2);
    const yi = Math.min(Math.max(Math.floor(y), 0), rows - 2);
    for (const i of [yi * cols + xi, yi * cols + xi + 1, (yi + 1) * cols + xi, (yi + 1) * cols + xi + 1]) {
      const excess = heights[i] - MAX_HEIGHT;
      if (excess <= 0) continue;
      heights[i] = MAX_HEIGHT;
      const a = Math.random() * Math.PI * 2;
      const tx = Math.min(cols - 1, Math.max(0, (i % cols) + Math.cos(a) * 2.5));
      const ty = Math.min(rows - 1, Math.max(0, Math.floor(i / cols) + Math.sin(a) * 2.5));
      const j = Math.round(ty) * cols + Math.round(tx);
      heights[j] = Math.min(MAX_HEIGHT, heights[j] + excess);
    }
  }

  /** Pour water at a fractional position. */
  addWater(x: number, y: number, amount: number) {
    this.splat(this.water, x, y, amount);
    this.waterActive = true;
    this.anyWet = true;
    this.wetVersion++;
  }

  private splat(target: Float32Array, x: number, y: number, amount: number) {
    const { cols, rows } = this;
    const fx = Math.min(Math.max(x, 0), cols - 1.001);
    const fy = Math.min(Math.max(y, 0), rows - 1.001);
    const xi = Math.floor(fx);
    const yi = Math.floor(fy);
    const tx = fx - xi;
    const ty = fy - yi;
    const i = yi * cols + xi;
    target[i] += amount * (1 - tx) * (1 - ty);
    target[i + 1] += amount * tx * (1 - ty);
    target[i + cols] += amount * (1 - tx) * ty;
    target[i + cols + 1] += amount * tx * ty;
  }

  /**
   * Smooth the sand under a flat palm: neighbouring cells trade sand toward
   * an even surface. Total sand is unchanged.
   */
  palm(cx: number, cy: number, radius: number, strength: number) {
    const { cols, heights } = this;
    const r2 = radius * radius;
    for (let pass = 0; pass < 2; pass++) {
      this.forDisc(cx, cy, radius, (i, d2) => {
        const k = strength * (1 - d2 / r2) * 0.5;
        const x = i % cols;
        if (x < cols - 1) {
          const t = (heights[i] - heights[i + 1]) * k;
          heights[i] -= t;
          heights[i + 1] += t;
        }
        if (i + cols < heights.length) {
          const t = (heights[i] - heights[i + cols]) * k;
          heights[i] -= t;
          heights[i + cols] += t;
        }
      });
    }
    this.markDirty(cx - radius - 2, cy - radius - 2, cx + radius + 2, cy + radius + 2);
  }

  /**
   * Turn a mould of sand out onto the tray. The moulded sand has the same
   * dampness as the sand around it, so dry sand slumps into a heap while damp
   * sand keeps its shape. Returns that dampness.
   */
  mould(cx: number, cy: number, radius: number, shape: MouldShape, height: number): number {
    const wetness = this.wetAround(cx, cy, radius);
    this.forDisc(cx, cy, radius * 1.05, (i, _d2, dx, dy) => {
      const f = mouldProfile(shape, dx / radius, dy / radius);
      if (f <= 0) return;
      this.heights[i] = Math.min(0.98, this.heights[i] + f * height);
      this.wet[i] = Math.max(this.wet[i], wetness);
    });
    this.wetVersion++;
    this.markDirty(cx - radius - 3, cy - radius - 3, cx + radius + 3, cy + radius + 3);
    return wetness;
  }

  /**
   * Turn out a bucket holding `mass` of sand at `wetness` as a moulded shape.
   * The shape's height is set so it uses exactly the sand in the bucket (up to
   * a sensible maximum). Returns the sand used; the rest stays in the bucket.
   */
  turnOut(cx: number, cy: number, radius: number, shape: MouldShape, mass: number, wetness: number): number {
    let fill = 0;
    this.forDisc(cx, cy, radius * 1.05, (_i, _d2, dx, dy) => {
      fill += Math.max(0, mouldProfile(shape, dx / radius, dy / radius));
    });
    if (fill <= 0) return 0;
    const height = Math.min(0.42, mass / fill);
    let used = 0;
    this.forDisc(cx, cy, radius * 1.05, (i, _d2, dx, dy) => {
      const f = mouldProfile(shape, dx / radius, dy / radius);
      if (f <= 0) return;
      const add = Math.min(f * height, 0.98 - this.heights[i]);
      if (add <= 0) return;
      this.heights[i] += add;
      used += add;
      this.wet[i] = Math.max(this.wet[i], wetness);
    });
    this.wetVersion++;
    this.markDirty(cx - radius - 3, cy - radius - 3, cx + radius + 3, cy + radius + 3);
    return used;
  }

  /**
   * Let over-steep sand slide downhill (angle of repose). Only the region that
   * was disturbed is processed, and it stops once everything has settled.
   */
  relax(passes = 2) {
    if (this.dirty.x1 < this.dirty.x0) return;
    const { cols, heights: h, wet, water, grip } = this;
    const base = this.talus;
    const x0 = Math.max(1, this.dirty.x0);
    const y0 = Math.max(0, this.dirty.y0);
    const x1 = Math.min(cols - 2, this.dirty.x1);
    const y1 = Math.min(this.rows - 2, this.dirty.y1);
    let moved = 0;

    const slide = (a: number, b: number, diag: boolean) => {
      const diff = h[a] - h[b];
      let talus = base * cohesion((wet[a] + wet[b]) * 0.5) * (grip[a] + grip[b]) * 0.5;
      // Sand under standing water is loose and flows.
      if (water[a] + water[b] > 0.004) talus *= 0.6;
      if (diag) talus *= Math.SQRT2;
      if (diff > talus) {
        const t = (diff - talus) * 0.5 * SLIDE_RATE;
        h[a] -= t;
        h[b] += t;
        moved += t;
      } else if (diff < -talus) {
        const t = (-diff - talus) * 0.5 * SLIDE_RATE;
        h[b] -= t;
        h[a] += t;
        moved += t;
      }
    };

    for (let p = 0; p < passes; p++) {
      // Alternate scan direction so sliding has no directional bias.
      const flip = p % 2 === 1;
      for (let yy = y0; yy <= y1; yy++) {
        const y = flip ? y1 - (yy - y0) : yy;
        for (let xx = x0; xx <= x1; xx++) {
          const x = flip ? x1 - (xx - x0) : xx;
          const i = y * cols + x;
          slide(i, i + 1, false);
          slide(i, i + cols, false);
          slide(i, i + cols + 1, true);
          slide(i, i + cols - 1, true);
        }
      }
    }

    if (moved < SETTLED) this.clearDirty();
  }

  /**
   * Advance standing water by one frame: it flows toward lower water surfaces,
   * drags a little sand along where it runs fast, soaks into the sand and
   * spreads through it by capillary action. Returns false once all the water
   * has soaked in.
   */
  stepWater(): boolean {
    if (!this.waterActive) return false;
    const { cols, rows, heights: h, water: w, wet } = this;
    let eroded = false;

    const flow = (a: number, b: number) => {
      let f = (h[a] + w[a] - h[b] - w[b]) * FLOW;
      if (f > 0) f = Math.min(f, w[a] * MAX_SHARE);
      else f = Math.max(f, -w[b] * MAX_SHARE);
      if (f === 0) return;
      w[a] -= f;
      w[b] += f;
      const af = Math.abs(f);
      if (af > ERODE_THRESHOLD) {
        const from = f > 0 ? a : b;
        const to = f > 0 ? b : a;
        const e = Math.min(af * ERODE, 0.004);
        if (h[from] - e > h[to] && h[from] - e > FLOOR) {
          h[from] -= e;
          h[to] += e;
          eroded = true;
        }
      }
    };

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (x < cols - 1) flow(i, i + 1);
        if (y < rows - 1) flow(i, i + cols);
      }
    }

    let total = 0;
    for (let i = 0; i < w.length; i++) {
      if (w[i] <= 0) continue;
      const soak = Math.min(w[i], SOAK * (1 - wet[i]));
      w[i] = Math.max(0, w[i] - soak - EVAPORATE);
      wet[i] = Math.min(1, wet[i] + soak * SOAK_TO_WET);
      total += w[i];
    }
    this.capillary(CAPILLARY);

    if (total < 0.0002) {
      w.fill(0);
      this.waterActive = false;
    }
    if (eroded) this.markAll();
    this.wetVersion++;
    return this.waterActive;
  }

  /** Damp sand wicks moisture into drier neighbours. */
  private capillary(rate: number) {
    const { cols, wet } = this;
    for (let i = 0; i < wet.length; i++) {
      const x = i % cols;
      if (x < cols - 1) {
        const a = wet[i];
        const b = wet[i + 1];
        if (a > 0.01 || b > 0.01) {
          const d = (a - b) * rate;
          wet[i] -= d;
          wet[i + 1] += d;
        }
      }
      if (i + cols < wet.length) {
        const a = wet[i];
        const b = wet[i + cols];
        if (a > 0.01 || b > 0.01) {
          const d = (a - b) * rate;
          wet[i] -= d;
          wet[i + cols] += d;
        }
      }
    }
  }

  /**
   * Let the sand dry out by `frames` frames' worth. Drying sand loses its
   * cohesion, so steep damp shapes slowly crumble as they dry, as they do on a
   * real beach. Returns true while any sand is still damp.
   */
  dry(frames: number): boolean {
    if (!this.anyWet || this.waterActive) return this.anyWet;
    const { wet } = this;
    const amount = DRY * frames;
    let any = false;
    for (let i = 0; i < wet.length; i++) {
      if (wet[i] > 0) {
        wet[i] = Math.max(0, wet[i] - amount);
        if (wet[i] > 0) any = true;
      }
    }
    this.capillary(Math.min(0.2, CAPILLARY * frames));
    this.anyWet = any;
    this.wetVersion++;
    this.markAll();
    return any;
  }

  /** Start levelling the tray with a board swept from top to bottom. */
  beginSweep() {
    this.sweepRow = 0;
    this.sweepCarry.fill(0);
  }

  /**
   * Advance the levelling board by `rowsPerStep` rows. The board scrapes
   * ridges flat, fills grooves, and carries the surplus forward as a small
   * travelling heap, like a real sand tray being smoothed. Returns true when done.
   */
  stepSweep(rowsPerStep: number): boolean {
    if (this.sweepRow < 0) return true;
    const { cols, rows, heights, sweepCarry } = this;
    const end = Math.min(rows, this.sweepRow + rowsPerStep);
    for (let y = this.sweepRow; y < end; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const total = heights[i] + sweepCarry[x];
        heights[i] = BASE;
        sweepCarry[x] = total - BASE;
        this.wet[i] = 0;
        this.water[i] = 0;
      }
    }
    this.wetVersion++;
    this.sweepRow = end;
    if (end >= rows) {
      // The board has crossed the whole tray: fresh, level sand.
      this.sweepRow = -1;
      this.fillFresh();
      return true;
    }
    // Show the heap riding in front of the board.
    for (let x = 0; x < cols; x++) {
      const i = end * cols + x;
      const show = Math.max(0, sweepCarry[x]) * 0.5;
      heights[i] += show;
      sweepCarry[x] -= show;
    }
    return false;
  }

  /**
   * Encode heights into RGBA bytes for the GPU. 16-bit precision is split over
   * R (coarse) and G (fine) so lighting has no banding; linear texture filtering
   * still works because the decode (r + g/255) is linear.
   */
  encode(): Uint8Array {
    const { heights, pixels } = this;
    for (let i = 0, p = 0; i < heights.length; i++, p += 4) {
      const v = Math.min(Math.max(heights[i], 0), 0.9999) * 255;
      const hi = Math.floor(v);
      pixels[p] = hi;
      pixels[p + 1] = Math.floor((v - hi) * 255);
      pixels[p + 2] = 0;
      pixels[p + 3] = 255;
    }
    return pixels;
  }

  /** Encode wetness (R) and standing water depth (G) for the GPU. */
  encodeWet(): Uint8Array {
    const { wet, water, wetPixels } = this;
    for (let i = 0, p = 0; i < wet.length; i++, p += 4) {
      wetPixels[p] = Math.round(Math.min(1, wet[i]) * 255);
      wetPixels[p + 1] = Math.round(Math.min(1, water[i] / WATER_SCALE) * 255);
      wetPixels[p + 2] = 0;
      wetPixels[p + 3] = 255;
    }
    return wetPixels;
  }

  private markAll() {
    this.dirty = { x0: 0, y0: 0, x1: this.cols - 1, y1: this.rows - 1 };
  }

  private markDirty(x0: number, y0: number, x1: number, y1: number) {
    const d = this.dirty;
    if (d.x1 < d.x0) {
      d.x0 = Math.floor(x0);
      d.y0 = Math.floor(y0);
      d.x1 = Math.ceil(x1);
      d.y1 = Math.ceil(y1);
      return;
    }
    d.x0 = Math.min(d.x0, Math.floor(x0));
    d.y0 = Math.min(d.y0, Math.floor(y0));
    d.x1 = Math.max(d.x1, Math.ceil(x1));
    d.y1 = Math.max(d.y1, Math.ceil(y1));
  }

  private clearDirty() {
    this.dirty = { x0: 0, y0: 0, x1: -1, y1: -1 };
  }
}
