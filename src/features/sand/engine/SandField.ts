/**
 * A tray of sand stored as a height field.
 *
 * - Pressing into the sand digs a bowl-shaped groove. The sand removed is not
 *   deleted: it is pushed to the sides (and a little ahead), forming ridges.
 *   Total sand is conserved.
 * - Sand can't stand steeper than its angle of repose, so `relax()` lets
 *   over-steep slopes slide down until they settle, which softens ridges and
 *   groove walls the way real sand does.
 *
 * Coordinates are in grid cells. Heights are around BASE (0.5) and stay in 0..1.
 */

export const BASE = 0.5;

/** Max stable height difference between neighbouring cells (angle of repose). */
const TALUS = 0.085;
const TALUS_DIAG = TALUS * Math.SQRT2;
/** Fraction of over-steep excess moved per relaxation pass. */
const SLIDE_RATE = 0.5;
/** Below this the sand counts as settled and relaxation stops. */
const SETTLED = 0.0004;

export type Stamp = {
  x: number;
  y: number;
  radius: number;
  depth: number;
  /** Unit direction of motion, or 0,0 for a press without movement. */
  dirX: number;
  dirY: number;
};

export class SandField {
  readonly cols: number;
  readonly rows: number;
  heights: Float32Array;
  readonly pixels: Uint8Array;

  // Region that may still be sliding.
  private dirty = { x0: 0, y0: 0, x1: -1, y1: -1 };
  private sweepRow = -1;
  private sweepCarry: Float32Array;

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.heights = new Float32Array(cols * rows);
    this.pixels = new Uint8Array(cols * rows * 4);
    this.sweepCarry = new Float32Array(cols);
    this.fillFresh();
  }

  /** Level sand with faint wind ripples, like a freshly poured tray. */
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
    this.clearDirty();
  }

  snapshot(): Float32Array {
    return this.heights.slice();
  }

  restore(snapshot: Float32Array) {
    this.heights.set(snapshot);
    this.clearDirty();
  }

  get isSettling() {
    return this.dirty.x1 >= this.dirty.x0 || this.sweepRow >= 0;
  }

  /** Press the tip of a finger/tine into the sand, pushing sand aside. */
  stamp({ x: cx, y: cy, radius, depth, dirX, dirY }: Stamp) {
    const { cols, rows, heights } = this;
    const moving = dirX !== 0 || dirY !== 0;
    // Perpendicular to the direction of motion: where displaced sand goes.
    const px = -dirY;
    const py = dirX;
    const reach = Math.ceil(radius);
    const x0 = Math.max(0, Math.floor(cx - reach));
    const x1 = Math.min(cols - 1, Math.ceil(cx + reach));
    const y0 = Math.max(0, Math.floor(cy - reach));
    const y1 = Math.min(rows - 1, Math.ceil(cy + reach));

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d2 = dx * dx + dy * dy;
        const r2 = radius * radius;
        if (d2 >= r2) continue;

        // Rounded fingertip profile: deepest in the middle.
        const floor = BASE - depth * (1 - d2 / r2);
        const i = y * cols + x;
        const excess = heights[i] - floor;
        if (excess <= 0) continue;
        heights[i] = floor;

        if (moving) {
          // Most sand rolls off to the side it is on; some is bulldozed ahead.
          const along = dx * dirX + dy * dirY;
          let side = dx * px + dy * py;
          if (Math.abs(side) < 0.25) side = (x + y) & 1 ? 1 : -1;
          const s = side > 0 ? 1 : -1;
          const out = radius + 0.9;
          this.deposit(cx + dirX * along + px * s * out, cy + dirY * along + py * s * out, excess * 0.78);
          this.deposit(cx + dirX * (radius + 0.6) + px * side * 0.5, cy + dirY * (radius + 0.6) + py * side * 0.5, excess * 0.22);
        } else {
          // A still press pushes sand outward in a ring.
          const d = Math.sqrt(d2) || 1;
          const ux = d2 === 0 ? 1 : dx / d;
          const uy = d2 === 0 ? 0 : dy / d;
          this.deposit(cx + ux * (radius + 0.9), cy + uy * (radius + 0.9), excess);
        }
      }
    }
    this.markDirty(cx - radius - 3, cy - radius - 3, cx + radius + 3, cy + radius + 3);
  }

  /** Remove a little sand at a point (a grain being flicked away). Returns the amount taken. */
  take(x: number, y: number, amount: number): number {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.cols || yi >= this.rows) return 0;
    const i = yi * this.cols + xi;
    const taken = Math.min(amount, Math.max(0, this.heights[i] - 0.05));
    this.heights[i] -= taken;
    return taken;
  }

  /** Add sand at a fractional position, split bilinearly over 4 cells. */
  deposit(x: number, y: number, amount: number) {
    const { cols, rows, heights } = this;
    const fx = Math.min(Math.max(x, 0), cols - 1.001);
    const fy = Math.min(Math.max(y, 0), rows - 1.001);
    const xi = Math.floor(fx);
    const yi = Math.floor(fy);
    const tx = fx - xi;
    const ty = fy - yi;
    const i = yi * cols + xi;
    heights[i] += amount * (1 - tx) * (1 - ty);
    heights[i + 1] += amount * tx * (1 - ty);
    heights[i + cols] += amount * (1 - tx) * ty;
    heights[i + cols + 1] += amount * tx * ty;
    this.markDirty(xi - 2, yi - 2, xi + 3, yi + 3);
  }

  /**
   * Let over-steep sand slide downhill (angle of repose). Only the region that
   * was disturbed is processed, and it stops once everything has settled.
   */
  relax(passes = 2) {
    if (this.dirty.x1 < this.dirty.x0) return;
    const { cols } = this;
    const x0 = Math.max(1, this.dirty.x0);
    const y0 = Math.max(0, this.dirty.y0);
    const x1 = Math.min(cols - 2, this.dirty.x1);
    const y1 = Math.min(this.rows - 2, this.dirty.y1);
    let moved = 0;

    for (let p = 0; p < passes; p++) {
      // Alternate scan direction so sliding has no directional bias.
      const flip = p % 2 === 1;
      for (let yy = y0; yy <= y1; yy++) {
        const y = flip ? y1 - (yy - y0) : yy;
        for (let xx = x0; xx <= x1; xx++) {
          const x = flip ? x1 - (xx - x0) : xx;
          const i = y * cols + x;
          moved += this.slide(i, i + 1, TALUS);
          moved += this.slide(i, i + cols, TALUS);
          moved += this.slide(i, i + cols + 1, TALUS_DIAG);
          moved += this.slide(i, i + cols - 1, TALUS_DIAG);
        }
      }
    }

    if (moved < SETTLED) this.clearDirty();
  }

  private slide(a: number, b: number, talus: number): number {
    const h = this.heights;
    const diff = h[a] - h[b];
    if (diff > talus) {
      const t = (diff - talus) * 0.5 * SLIDE_RATE;
      h[a] -= t;
      h[b] += t;
      return t;
    }
    if (diff < -talus) {
      const t = (-diff - talus) * 0.5 * SLIDE_RATE;
      h[b] -= t;
      h[a] += t;
      return t;
    }
    return 0;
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
      }
    }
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
