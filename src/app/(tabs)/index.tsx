import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';

import { AppText, Button, Card, ProgressBar, Screen, ScreenHeader, SegmentedControl } from '@/components';
import {
  BreathingOrb,
  DURATION_OPTIONS,
  DurationId,
  PATTERN_OPTIONS,
  PatternId,
  PATTERNS,
  useBreathingSession,
} from '@/features/breathe';
import { formatClock } from '@/lib/dates';
import { softTap, success } from '@/lib/haptics';
import { playCalmChime } from '@/lib/sound';
import { useCalmStore } from '@/store/useCalmStore';
import { colors, spacing } from '@/theme';

const minutesEarned = (seconds: number) => Math.max(1, Math.round(seconds / 60));

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

export default function BreatheScreen() {
  const [patternId, setPatternId] = useState<PatternId>('steady');
  const [durationId, setDurationId] = useState<DurationId>('3');
  const pattern = PATTERNS[patternId];
  const reducedMotion = useReducedMotion();

  const hapticsEnabled = useCalmStore((s) => s.hapticsEnabled);
  const soundEnabled = useCalmStore((s) => s.soundEnabled);
  const recordSession = useCalmStore((s) => s.recordSession);

  const onPhaseChange = useCallback(() => {
    if (hapticsEnabled) softTap();
    if (soundEnabled) playCalmChime();
  }, [hapticsEnabled, soundEnabled]);

  const onFinish = useCallback(
    ({ seconds, recorded }: { seconds: number; recorded: boolean }) => {
      if (!recorded) return;
      recordSession(minutesEarned(seconds));
      if (hapticsEnabled) success();
    },
    [recordSession, hapticsEnabled],
  );

  const session = useBreathingSession({
    pattern,
    targetSeconds: Number(durationId) * 60,
    onPhaseChange,
    onFinish,
  });

  const running = session.status === 'running';
  const complete = session.status === 'complete';
  const earned = session.lastResult ? minutesEarned(session.lastResult.seconds) : 0;

  const subtitle = useMemo(() => {
    if (running) return `${formatClock(session.elapsed)} of ${durationId}:00`;
    if (complete) return 'Nicely done. Take that calm with you.';
    return pattern.description;
  }, [running, complete, session.elapsed, durationId, pattern.description]);

  return (
    <Screen>
      <ScreenHeader eyebrow="Breathe" title={running ? pattern.name : 'Find your pace'} subtitle={subtitle} />

      <View style={styles.stage}>
        <BreathingOrb
          running={running}
          action={session.phase.action}
          phaseSeconds={session.phase.seconds}
          step={session.step}
          label={running ? session.phase.label : complete ? 'Complete' : 'Ready'}
          countdown={running ? session.phaseRemaining : undefined}
          reducedMotion={reducedMotion}
        />
        {running ? (
          <View style={styles.progress}>
            <ProgressBar progress={session.progress} />
          </View>
        ) : null}
      </View>

      {complete && session.lastResult ? (
        <Card raised style={styles.summary}>
          <AppText variant="eyebrow" color={colors.teal}>
            Session saved
          </AppText>
          <AppText variant="title">{`+${earned} calm ${earned === 1 ? 'minute' : 'minutes'}`}</AppText>
          <AppText variant="caption" color={colors.textMuted}>
            Your garden has grown a little.
          </AppText>
          <Button label="Done" variant="secondary" onPress={session.dismiss} style={styles.summaryButton} />
        </Card>
      ) : (
        <View style={styles.controls}>
          {!running ? (
            <>
              <SegmentedControl
                accessibilityLabel="Breathing pattern"
                options={PATTERN_OPTIONS}
                value={patternId}
                onChange={setPatternId}
              />
              <SegmentedControl
                accessibilityLabel="Session length"
                options={DURATION_OPTIONS}
                value={durationId}
                onChange={setDurationId}
              />
              <Button label="Begin" onPress={session.start} />
            </>
          ) : (
            <>
              <AppText variant="caption" color={colors.textFaint} align="center">
                {session.elapsed < 30 ? 'Sessions under 30 seconds are not saved.' : 'Ending now still saves your session.'}
              </AppText>
              <Button label="End session" variant="secondary" onPress={session.stop} />
            </>
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  progress: { marginTop: spacing.lg, width: '60%' },
  controls: { gap: spacing.md },
  summary: { gap: spacing.sm },
  summaryButton: { marginTop: spacing.md },
});
