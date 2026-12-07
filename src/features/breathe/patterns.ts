export type PhaseAction = 'in' | 'hold' | 'out' | 'rest';

export type BreathPhase = {
  label: string;
  seconds: number;
  action: PhaseAction;
};

export type BreathPattern = {
  id: PatternId;
  name: string;
  description: string;
  phases: readonly BreathPhase[];
};

export type PatternId = 'steady' | 'box' | 'unwind';

export const PATTERNS: Record<PatternId, BreathPattern> = {
  steady: {
    id: 'steady',
    name: 'Steady',
    description: 'Even 4-second breaths to settle in.',
    phases: [
      { label: 'Breathe in', seconds: 4, action: 'in' },
      { label: 'Breathe out', seconds: 4, action: 'out' },
    ],
  },
  box: {
    id: 'box',
    name: 'Box',
    description: 'In, hold, out, hold. Calm focus.',
    phases: [
      { label: 'Breathe in', seconds: 4, action: 'in' },
      { label: 'Hold', seconds: 4, action: 'hold' },
      { label: 'Breathe out', seconds: 4, action: 'out' },
      { label: 'Rest', seconds: 4, action: 'rest' },
    ],
  },
  unwind: {
    id: 'unwind',
    name: '4·7·8',
    description: 'Long exhales to slow down before sleep.',
    phases: [
      { label: 'Breathe in', seconds: 4, action: 'in' },
      { label: 'Hold', seconds: 7, action: 'hold' },
      { label: 'Breathe out', seconds: 8, action: 'out' },
    ],
  },
};

export const PATTERN_OPTIONS = Object.values(PATTERNS).map((p) => ({ value: p.id, label: p.name }));

export type DurationId = '1' | '3' | '5';
export const DURATION_OPTIONS: readonly { value: DurationId; label: string }[] = [
  { value: '1', label: '1 min' },
  { value: '3', label: '3 min' },
  { value: '5', label: '5 min' },
];
