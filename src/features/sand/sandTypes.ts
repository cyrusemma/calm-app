/**
 * Sand materials. Each one looks, behaves, sounds and feels different:
 * fine sand is silky and slumps easily; coarse grains are chunky, crunchy and
 * stand at a steeper angle, exactly like real sand of different grain sizes.
 */

export type SandTypeId = 'silk' | 'desert' | 'beach' | 'rose' | 'volcanic';

/** Which recorded friction texture plays while moving through the sand. */
export type SandTexture = 'fine' | 'medium' | 'coarse';

type Rgb = number[];

export type SandType = {
  id: SandTypeId;
  label: string;
  /** Short description of the grain, shown when the sand is chosen. */
  grain: string;
  /** Lit, level sand. */
  sand: string;
  /** Colour sand tends toward in shadow. */
  shade: string;
  /** Highlight on ridges and sparkling grains. */
  glint: string;
  /** Occasional differently-coloured grains (shell, mineral, glass). */
  fleck: string;

  // Look
  /** Grain diameter in device pixels. */
  grainSize: number;
  /** How strongly individual grains show (0 = smooth, 0.3 = very gritty). */
  grainContrast: number;
  /** Fraction of grains that are flecks. */
  fleckAmount: number;
  /** Fraction of grains that sparkle when lit. */
  sparkle: number;

  // Physics
  /** Angle of repose as max height step per cell when dry. Coarse grains interlock and stand steeper. */
  talus: number;
  /** How readily grains are flicked into the air. */
  spray: number;
  /** Mass carried by each loose grain; coarse grains are heavier. */
  grainMass: number;
  /** Size of flying grains on screen, in points. */
  particleSize: number;

  // Feel
  texture: SandTexture;
  /** Milliseconds between haptic grain ticks at a normal stroke speed. */
  hapticInterval: number;
};

export const SAND_TYPES: Record<SandTypeId, SandType> = {
  silk: {
    id: 'silk',
    label: 'Silk',
    grain: 'Ultra-fine white sand',
    sand: '#E6E1D6',
    shade: '#857E71',
    glint: '#FFFFFF',
    fleck: '#CFC6B4',
    grainSize: 1.1,
    grainContrast: 0.06,
    fleckAmount: 0.03,
    sparkle: 0.004,
    talus: 0.07,
    spray: 0.6,
    grainMass: 0.0018,
    particleSize: 1.1,
    texture: 'fine',
    hapticInterval: 75,
  },
  desert: {
    id: 'desert',
    label: 'Desert',
    grain: 'Fine golden dune sand',
    sand: '#D8B98C',
    shade: '#6E4F32',
    glint: '#FFF3DC',
    fleck: '#A97D4E',
    grainSize: 1.5,
    grainContrast: 0.11,
    fleckAmount: 0.08,
    sparkle: 0.006,
    talus: 0.085,
    spray: 1,
    grainMass: 0.0025,
    particleSize: 1.4,
    texture: 'fine',
    hapticInterval: 60,
  },
  beach: {
    id: 'beach',
    label: 'Beach',
    grain: 'Medium sand with shell fragments',
    sand: '#D6C6A6',
    shade: '#6B5E4B',
    glint: '#FFF8EA',
    fleck: '#F7F1E6',
    grainSize: 2.2,
    grainContrast: 0.16,
    fleckAmount: 0.16,
    sparkle: 0.008,
    talus: 0.1,
    spray: 1.15,
    grainMass: 0.003,
    particleSize: 1.8,
    texture: 'medium',
    hapticInterval: 48,
  },
  rose: {
    id: 'rose',
    label: 'Rose quartz',
    grain: 'Coarse pink quartz',
    sand: '#DDB3A2',
    shade: '#7E5047',
    glint: '#FFEDE6',
    fleck: '#F4D6CB',
    grainSize: 2.8,
    grainContrast: 0.18,
    fleckAmount: 0.12,
    sparkle: 0.03,
    talus: 0.11,
    spray: 1.3,
    grainMass: 0.0035,
    particleSize: 2.1,
    texture: 'medium',
    hapticInterval: 42,
  },
  volcanic: {
    id: 'volcanic',
    label: 'Volcanic',
    grain: 'Coarse black basalt grit',
    sand: '#4A4542',
    shade: '#110F0E',
    glint: '#C2B8AE',
    fleck: '#7A6F66',
    grainSize: 3.6,
    grainContrast: 0.28,
    fleckAmount: 0.14,
    sparkle: 0.02,
    talus: 0.13,
    spray: 1.5,
    grainMass: 0.0045,
    particleSize: 2.5,
    texture: 'coarse',
    hapticInterval: 32,
  },
};

export const SAND_TYPE_LIST = Object.values(SAND_TYPES);

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
