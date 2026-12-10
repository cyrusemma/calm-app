/**
 * Sand mould shapes, as height profiles. Each takes a position (u, v) in
 * -1..1 across the mould (v grows downward on screen) and returns how full of
 * sand the mould is there, 0..1. Edges are slightly soft so lighting reads
 * them as packed sand rather than a cut-out.
 */

export type MouldShape = 'tower' | 'star' | 'heart' | 'shell';

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** A round bucket tower with crenellations around the rim. */
function tower(u: number, v: number) {
  const r = Math.hypot(u, v);
  const inside = smoothstep(0.9, 0.78, r);
  if (inside <= 0) return 0;
  const notch = r > 0.56 && Math.cos(Math.atan2(v, u) * 8) > 0.35 ? 0.8 : 1;
  const well = r < 0.3 ? 0.93 : 1;
  return inside * notch * well;
}

function star(u: number, v: number) {
  const r = Math.hypot(u, v);
  const theta = Math.atan2(v, u) + Math.PI / 2; // first point straight up
  const rb = 0.4 + 0.52 * Math.pow(Math.abs(Math.cos(2.5 * theta)), 3);
  const inside = smoothstep(rb + 0.06, rb - 0.05, r);
  return inside * (0.72 + 0.28 * Math.max(0, 1 - r / rb));
}

function heart(u: number, v: number) {
  const x = u * 1.25;
  const y = -v * 1.25 + 0.22;
  const a = x * x + y * y - 1;
  const f = a * a * a - x * x * y * y * y;
  const inside = smoothstep(0.05, -0.06, f);
  return inside * (0.78 + 0.22 * Math.max(0, 1 - Math.hypot(u, v)));
}

/** A scallop shell: ribbed fan opening upward from a hinge. */
function shell(u: number, v: number) {
  const x = u;
  const y = 0.8 - v; // distance above the hinge
  const rho = Math.hypot(x, y);
  const phi = Math.atan2(x, y);
  const rim = 1.55 * (1 + 0.035 * Math.cos(phi * 16));
  let inside = smoothstep(rim + 0.05, rim - 0.06, rho) * smoothstep(1.2, 1.08, Math.abs(phi));
  // Little "ears" either side of the hinge.
  if (Math.abs(x) < 0.42 && y > -0.02 && y < 0.3) inside = Math.max(inside, 0.75);
  const ribs = 0.86 + 0.14 * Math.cos(phi * 16);
  return inside * (0.6 + 0.4 * Math.max(0, 1 - rho / 1.6)) * ribs;
}

const PROFILES: Record<MouldShape, (u: number, v: number) => number> = { tower, star, heart, shell };

export function mouldProfile(shape: MouldShape, u: number, v: number): number {
  return PROFILES[shape](u, v);
}
