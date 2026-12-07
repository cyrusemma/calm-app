import { StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme';

type ProgressBarProps = { progress: number; color?: string; height?: number };

export function ProgressBar({ progress, color = colors.teal, height = 6 }: ProgressBarProps) {
  const clamped = Math.min(1, Math.max(0, progress));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={[styles.track, { height }]}>
      <View style={[styles.fill, { width: `${clamped * 100}%`, backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.pill,
    overflow: 'hidden',
    width: '100%',
  },
  fill: { borderRadius: radii.pill, height: '100%' },
});
