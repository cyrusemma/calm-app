/**
 * Design tokens for Calm. Every color, size and spacing value in the app
 * comes from here so screens stay visually consistent.
 */

export const colors = {
  // Night-sky gradient, top to bottom.
  bgTop: '#0A1620',
  bgMid: '#0F2533',
  bgBottom: '#1B2442',

  surface: 'rgba(255, 255, 255, 0.06)',
  surfaceRaised: 'rgba(255, 255, 255, 0.10)',
  border: 'rgba(255, 255, 255, 0.10)',
  borderStrong: 'rgba(255, 255, 255, 0.22)',

  text: '#F2EFE8',
  textMuted: 'rgba(242, 239, 232, 0.68)',
  textFaint: 'rgba(242, 239, 232, 0.42)',
  /** Text placed on top of an accent fill. */
  onAccent: '#0A1620',

  teal: '#7FC4BE',
  tealSoft: 'rgba(127, 196, 190, 0.16)',
  sand: '#E3C99A',
  lavender: '#A9A3D6',
  coral: '#EBA98A',
  danger: '#E58A8A',
  dangerSoft: 'rgba(229, 138, 138, 0.12)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  huge: 48,
} as const;

export const radii = {
  sm: 12,
  md: 18,
  lg: 28,
  pill: 999,
} as const;

export const type = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -0.6 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  bodyStrong: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase' },
  number: { fontSize: 28, lineHeight: 32, fontWeight: '700', fontVariant: ['tabular-nums'] },
} as const;

export type TypeVariant = keyof typeof type;

/** Minimum comfortable touch target (Apple HIG / Material). */
export const hitTarget = 48;
