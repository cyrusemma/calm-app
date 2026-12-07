import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { AppText } from '@/components';
import { colors } from '@/theme';
import { PhaseAction } from './patterns';

const ORB = 200;
const SCALE: Record<PhaseAction, number> = { in: 1.25, hold: 1.25, out: 0.85, rest: 0.85 };

type BreathingOrbProps = {
  running: boolean;
  action: PhaseAction;
  /** Length of the current phase, used for the animation duration. */
  phaseSeconds: number;
  /** Changes whenever a new phase starts (even if the action repeats). */
  step: number;
  label: string;
  countdown?: number;
  reducedMotion: boolean;
};

export function BreathingOrb({
  running,
  action,
  phaseSeconds,
  step,
  label,
  countdown,
  reducedMotion,
}: BreathingOrbProps) {
  const scale = useSharedValue(1);
  const glow = useSharedValue(0.25);

  useEffect(() => {
    if (!running) {
      scale.set(withTiming(1, { duration: 800 }));
      glow.set(withTiming(0.25, { duration: 800 }));
      return;
    }
    const target = SCALE[action];
    const easing = Easing.inOut(Easing.sin);
    const duration = phaseSeconds * 1000;
    // Reduced motion: no size change, only a gentle brightness shift.
    scale.set(reducedMotion ? 1 : withTiming(target, { duration, easing }));
    glow.set(withTiming(action === 'in' || action === 'hold' ? 0.55 : 0.2, { duration, easing }));
  }, [running, action, phaseSeconds, step, reducedMotion, scale, glow]);

  const orbStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: glow.value,
    transform: [{ scale: scale.value * 1.18 }],
  }));

  return (
    <View
      style={styles.container}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={countdown != null ? `${label}, ${countdown}` : label}>
      <Animated.View style={[styles.halo, haloStyle]} />
      <Animated.View style={[styles.ring, orbStyle]} />
      <Animated.View style={[styles.orb, orbStyle]} />
      <View style={styles.labels} pointerEvents="none">
        <AppText variant="title" color={colors.onAccent} align="center">
          {label}
        </AppText>
        {countdown != null ? (
          <AppText variant="number" color={colors.onAccent} align="center" style={styles.count}>
            {countdown}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    height: ORB * 1.6,
    justifyContent: 'center',
    width: '100%',
  },
  halo: {
    backgroundColor: colors.teal,
    borderRadius: ORB,
    height: ORB,
    position: 'absolute',
    width: ORB,
  },
  ring: {
    borderColor: colors.borderStrong,
    borderRadius: ORB,
    borderWidth: 1,
    height: ORB + 28,
    position: 'absolute',
    width: ORB + 28,
  },
  orb: {
    backgroundColor: colors.teal,
    borderRadius: ORB,
    height: ORB,
    position: 'absolute',
    width: ORB,
  },
  labels: { alignItems: 'center', paddingHorizontal: 24 },
  count: { marginTop: 2, opacity: 0.8 },
});
