import type { SandObject } from './engine/Objects';
import type { SavedField } from './engine/SandField';
import type { SandTypeId } from './sandTypes';

/** A sand creation kept in the garden. */
export type SavedTray = {
  sandType: SandTypeId;
  field: SavedField;
  objects: SandObject[];
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Uint8Array(128);
for (let i = 0; i < B64.length; i++) LOOKUP[B64.charCodeAt(i)] = i;

function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    chunk +=
      B64[(n >> 18) & 63] +
      B64[(n >> 12) & 63] +
      (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') +
      (i + 2 < bytes.length ? B64[n & 63] : '=');
    if (chunk.length > 8192) {
      parts.push(chunk);
      chunk = '';
    }
  }
  parts.push(chunk);
  return parts.join('');
}

function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (LOOKUP[clean.charCodeAt(i)] << 18) |
      (LOOKUP[clean.charCodeAt(i + 1)] << 12) |
      ((i + 2 < clean.length ? LOOKUP[clean.charCodeAt(i + 2)] : 0) << 6) |
      (i + 3 < clean.length ? LOOKUP[clean.charCodeAt(i + 3)] : 0);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

type Serialized = {
  v: 1;
  sandType: SandTypeId;
  cols: number;
  rows: number;
  heights: string;
  wet: string;
  water: string;
  objects: SandObject[];
};

export function serializeTray(tray: SavedTray): string {
  const { field } = tray;
  const data: Serialized = {
    v: 1,
    sandType: tray.sandType,
    cols: field.cols,
    rows: field.rows,
    heights: toBase64(new Uint8Array(field.heights.buffer, field.heights.byteOffset, field.heights.byteLength)),
    wet: toBase64(field.wet),
    water: toBase64(field.water),
    objects: tray.objects.map((o) => ({ ...o, z: 0, vz: 0, vx: 0, vy: 0 })),
  };
  return JSON.stringify(data);
}

export function deserializeTray(text: string): SavedTray | null {
  try {
    const data = JSON.parse(text) as Serialized;
    if (data.v !== 1) return null;
    const heightBytes = fromBase64(data.heights);
    return {
      sandType: data.sandType,
      field: {
        cols: data.cols,
        rows: data.rows,
        heights: new Uint16Array(heightBytes.buffer, heightBytes.byteOffset, Math.floor(heightBytes.byteLength / 2)),
        wet: fromBase64(data.wet),
        water: fromBase64(data.water),
      },
      objects: data.objects ?? [],
    };
  } catch {
    return null;
  }
}
