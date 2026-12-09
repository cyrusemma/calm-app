export type SandTypeId = 'desert' | 'zen' | 'rose' | 'midnight';

type Rgb = number[];

export type SandType = {
  id: SandTypeId;
  label: string;
  /** Lit, level sand. */
  sand: string;
  /** Colour sand tends toward in shadow. */
  shade: string;
  /** Highlight on ridges and sparkling grains. */
  glint: string;
};

export const SAND_TYPES: Record<SandTypeId, SandType> = {
  desert: { id: 'desert', label: 'Desert', sand: '#D8B98C', shade: '#6E4F32', glint: '#FFF3DC' },
  zen: { id: 'zen', label: 'Zen white', sand: '#E4DED1', shade: '#7F796D', glint: '#FFFFFF' },
  rose: { id: 'rose', label: 'Rose', sand: '#DDB3A2', shade: '#7E5047', glint: '#FFEDE6' },
  midnight: { id: 'midnight', label: 'Volcanic', sand: '#4A4542', shade: '#110F0E', glint: '#C2B8AE' },
};

export const SAND_TYPE_LIST = Object.values(SAND_TYPES);

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
