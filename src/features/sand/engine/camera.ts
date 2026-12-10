/**
 * The 3D view's camera, shared by the ray-marching shader (which draws the
 * tray), touch handling (screen point -> spot in the sand) and the overlays
 * (objects and grains projected onto the screen), so all three agree.
 *
 * World space is in points: x right and y down across the tray, as in 2D, and
 * z up out of the sand. A sand height h sits at z = h * relief. At pitch 0 the
 * camera looks straight down and the image matches the flat 2D view exactly,
 * so the switch between views is seamless.
 */

/** The normal scale the shader uses for lighting. */
export const RELIEF_SCALE = 12;
/** Heights are exaggerated in 3D so mounds and holes read clearly. */
const RELIEF_3D = 2.4;
export const MAX_PITCH = 1.12;

export type CameraAngles = { pitch: number; yaw: number };

export type Camera = {
  pos: [number, number, number];
  forward: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  focal: number;
  /** Screen centre. */
  cx: number;
  cy: number;
  /** z per unit of sand height. */
  relief: number;
};

export function makeCamera({ pitch, yaw }: CameraAngles, width: number, height: number, cell: number): Camera {
  const relief = RELIEF_SCALE * cell * RELIEF_3D;
  const cx = width / 2;
  const cy = height / 2;
  const focal = Math.max(width, height) * 1.8;
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  const sy = Math.sin(yaw);
  const cyaw = Math.cos(yaw);
  // Pull back as the tray tilts and turns, so its rotated corners stay on screen.
  const ac = Math.abs(cyaw);
  const as = Math.abs(sy);
  const fit = Math.max((width * ac + height * as) / width, ((width * as + height * ac) / height) * (0.55 + 0.45 * cp));
  const distance = focal * (1 + pitch * 0.1) * Math.max(1, fit);
  // Direction from the tray centre to the camera: tilted toward the viewer, then turned by yaw.
  const c: [number, number, number] = [-sy * sp, cyaw * sp, cp];
  const forward: [number, number, number] = [-c[0], -c[1], -c[2]];
  const right: [number, number, number] = [cyaw, sy, 0];
  const up: [number, number, number] = [
    forward[1] * right[2] - forward[2] * right[1],
    forward[2] * right[0] - forward[0] * right[2],
    forward[0] * right[1] - forward[1] * right[0],
  ];
  const tz = 0.5 * relief;
  return {
    pos: [cx + c[0] * distance, cy + c[1] * distance, tz + c[2] * distance],
    forward,
    right,
    up,
    focal,
    cx,
    cy,
    relief,
  };
}

/** Project a world point to the screen. `scale` is how many screen points one world point covers there. */
export function project(cam: Camera, x: number, y: number, z: number) {
  const vx = x - cam.pos[0];
  const vy = y - cam.pos[1];
  const vz = z - cam.pos[2];
  const depth = vx * cam.forward[0] + vy * cam.forward[1] + vz * cam.forward[2];
  const k = cam.focal / Math.max(1, depth);
  return {
    x: cam.cx + (vx * cam.right[0] + vy * cam.right[1] + vz * cam.right[2]) * k,
    y: cam.cy - (vx * cam.up[0] + vy * cam.up[1] + vz * cam.up[2]) * k,
    scale: k,
  };
}

/**
 * Find the spot in the sand under a screen point: cast a ray from the camera
 * and intersect it with the sand surface (iterating, since the surface isn't
 * flat). Returns world x, y in points.
 */
export function unproject(cam: Camera, sx: number, sy: number, heightAt: (x: number, y: number) => number) {
  const dx = cam.forward[0] * cam.focal + cam.right[0] * (sx - cam.cx) - cam.up[0] * (sy - cam.cy);
  const dy = cam.forward[1] * cam.focal + cam.right[1] * (sx - cam.cx) - cam.up[1] * (sy - cam.cy);
  const dz = cam.forward[2] * cam.focal + cam.right[2] * (sx - cam.cx) - cam.up[2] * (sy - cam.cy);
  let z = 0.5 * cam.relief;
  let x = cam.pos[0];
  let y = cam.pos[1];
  for (let i = 0; i < 4; i++) {
    const t = (z - cam.pos[2]) / dz;
    x = cam.pos[0] + dx * t;
    y = cam.pos[1] + dy * t;
    z = heightAt(x, y) * cam.relief;
  }
  return { x, y };
}
