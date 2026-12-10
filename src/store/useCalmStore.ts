import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { localDayKey, yesterdayKey } from '@/lib/dates';

/** A sand creation kept in the garden. Its sand is stored separately (see features/garden/creations). */
export type CreationMeta = { id: string; createdAt: number; sandType: string; objectCount: number };

type Preferences = {
  hapticsEnabled: boolean;
  soundEnabled: boolean;
};

type Progress = {
  calmMinutes: number;
  totalSessions: number;
  /** Streak as of `lastSessionDate`. Use `selectCurrentStreak` for display. */
  streakDays: number;
  lastSessionDate: string | null;
};

type Collection = {
  /** Newest first. */
  creations: CreationMeta[];
};

type Actions = {
  addCreation: (meta: CreationMeta) => void;
  removeCreation: (id: string) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setSoundEnabled: (enabled: boolean) => void;
  /** Record a finished session (breathing or sand) worth `minutes` calm minutes. */
  recordSession: (minutes: number) => void;
  resetProgress: () => void;
};

export type CalmState = Preferences & Progress & Collection & Actions;

const initialProgress: Progress = {
  calmMinutes: 0,
  totalSessions: 0,
  streakDays: 0,
  lastSessionDate: null,
};

export const useCalmStore = create<CalmState>()(
  persist(
    (set) => ({
      hapticsEnabled: true,
      soundEnabled: true,
      ...initialProgress,
      creations: [],

      addCreation: (meta) => set((state) => ({ creations: [meta, ...state.creations] })),
      removeCreation: (id) => set((state) => ({ creations: state.creations.filter((c) => c.id !== id) })),

      setHapticsEnabled: (hapticsEnabled) => set({ hapticsEnabled }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),

      recordSession: (minutes) =>
        set((state) => {
          const today = localDayKey();
          const streakDays =
            state.lastSessionDate === today
              ? state.streakDays
              : state.lastSessionDate === yesterdayKey()
                ? state.streakDays + 1
                : 1;
          return {
            calmMinutes: state.calmMinutes + Math.max(0, Math.round(minutes)),
            totalSessions: state.totalSessions + 1,
            streakDays,
            lastSessionDate: today,
          };
        }),

      resetProgress: () => set(initialProgress),
    }),
    {
      name: 'calm-storage',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      // Persist data only, never functions.
      partialize: ({ hapticsEnabled, soundEnabled, calmMinutes, totalSessions, streakDays, lastSessionDate, creations }) => ({
        creations,
        hapticsEnabled,
        soundEnabled,
        calmMinutes,
        totalSessions,
        streakDays,
        lastSessionDate,
      }),
      // v0 stored an unused `darkMode` flag; drop it and keep everything else.
      migrate: (persisted) => {
        const { darkMode: _unused, ...rest } = (persisted ?? {}) as Record<string, unknown>;
        return rest as unknown as CalmState;
      },
    },
  ),
);

/** A streak only counts if the last session was today or yesterday. */
export function selectCurrentStreak(state: Pick<CalmState, 'streakDays' | 'lastSessionDate'>): number {
  const { lastSessionDate, streakDays } = state;
  if (lastSessionDate === localDayKey() || lastSessionDate === yesterdayKey()) return streakDays;
  return 0;
}
