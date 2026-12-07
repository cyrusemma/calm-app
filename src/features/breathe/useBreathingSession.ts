import { useCallback, useEffect, useRef, useState } from 'react';

import { BreathPattern } from './patterns';

/** Sessions shorter than this are not saved, so mis-taps don't count. */
const MIN_SECONDS_TO_RECORD = 30;

type Status = 'idle' | 'running' | 'complete';
type Result = { seconds: number; recorded: boolean };

type Clock = {
  elapsed: number;
  phaseIndex: number;
  phaseRemaining: number;
  /** Increments every time a new phase starts; drives the orb animation. */
  step: number;
};

type Options = {
  pattern: BreathPattern;
  targetSeconds: number;
  onPhaseChange?: () => void;
  onFinish: (result: Result) => void;
};

function freshClock(pattern: BreathPattern): Clock {
  return { elapsed: 0, phaseIndex: 0, phaseRemaining: pattern.phases[0].seconds, step: 0 };
}

function tick(c: Clock, pattern: BreathPattern): Clock {
  const elapsed = c.elapsed + 1;
  if (c.phaseRemaining > 1) return { ...c, elapsed, phaseRemaining: c.phaseRemaining - 1 };
  const phaseIndex = (c.phaseIndex + 1) % pattern.phases.length;
  return { elapsed, phaseIndex, phaseRemaining: pattern.phases[phaseIndex].seconds, step: c.step + 1 };
}

/**
 * One 1-second clock drives the phase, the countdown and the session timer, so they
 * can't drift apart. Side effects (cues, saving stats) run in the interval callback,
 * never inside state updaters, so React StrictMode can't fire them twice.
 */
export function useBreathingSession({ pattern, targetSeconds, onPhaseChange, onFinish }: Options) {
  const [status, setStatus] = useState<Status>('idle');
  const [clock, setClock] = useState<Clock>(() => freshClock(pattern));
  const [lastResult, setLastResult] = useState<Result | null>(null);

  // Picking a new pattern resets the clock (the UI only allows this while not running).
  const [clockPattern, setClockPattern] = useState(pattern);
  if (clockPattern !== pattern) {
    setClockPattern(pattern);
    setClock(freshClock(pattern));
  }

  // Latest callbacks and target, readable from the interval without restarting it.
  const latest = useRef({ onPhaseChange, onFinish, targetSeconds });
  useEffect(() => {
    latest.current = { onPhaseChange, onFinish, targetSeconds };
  });

  const finish = useCallback((seconds: number) => {
    const result = { seconds, recorded: seconds >= MIN_SECONDS_TO_RECORD };
    setStatus(result.recorded ? 'complete' : 'idle');
    setLastResult(result);
    latest.current.onFinish(result);
  }, []);

  useEffect(() => {
    if (status !== 'running') return;
    // start() always begins from a fresh clock, so the interval can own its own copy.
    let c = freshClock(pattern);
    const id = setInterval(() => {
      const next = tick(c, pattern);
      const phaseChanged = next.step !== c.step;
      c = next;
      setClock(next);
      if (next.elapsed >= latest.current.targetSeconds) {
        clearInterval(id);
        finish(next.elapsed);
      } else if (phaseChanged) {
        latest.current.onPhaseChange?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [status, pattern, finish]);

  const start = useCallback(() => {
    setClock(freshClock(pattern));
    setLastResult(null);
    setStatus('running');
    latest.current.onPhaseChange?.();
  }, [pattern]);

  const stop = useCallback(() => {
    if (status === 'running') finish(clock.elapsed);
  }, [status, clock.elapsed, finish]);

  const dismiss = useCallback(() => {
    setStatus('idle');
    setClock(freshClock(pattern));
  }, [pattern]);

  return {
    status,
    phase: pattern.phases[clock.phaseIndex],
    phaseRemaining: clock.phaseRemaining,
    step: clock.step,
    elapsed: clock.elapsed,
    progress: Math.min(1, clock.elapsed / targetSeconds),
    lastResult,
    start,
    stop,
    dismiss,
  };
}
