import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { AppText, Button, Screen, ScreenHeader, SegmentedControl } from '@/components';
import { SandCanvas, Stroke } from '@/features/sand';
import { softTap, success } from '@/lib/haptics';
import { useCalmStore } from '@/store/useCalmStore';
import { colors, hitTarget, radii, spacing } from '@/theme';

const SWATCHES = [
  { label: 'Sand', value: colors.sand },
  { label: 'Teal', value: colors.teal },
  { label: 'Lavender', value: colors.lavender },
  { label: 'Coral', value: colors.coral },
  { label: 'Cream', value: colors.text },
] as const;

type WidthId = 'fine' | 'soft' | 'bold';
const WIDTHS: Record<WidthId, number> = { fine: 3, soft: 6, bold: 12 };
const WIDTH_OPTIONS = [
  { value: 'fine', label: 'Fine' },
  { value: 'soft', label: 'Soft' },
  { value: 'bold', label: 'Bold' },
] as const satisfies readonly { value: WidthId; label: string }[];

/** Drawing for at least this long before smoothing counts as a calm session. */
const MIN_SECONDS_TO_RECORD = 30;
const FADE_MS = 450;

export default function SandScreen() {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState<string>(SWATCHES[0].value);
  const [widthId, setWidthId] = useState<WidthId>('soft');
  const [notice, setNotice] = useState<string | null>(null);
  const startedAt = useRef<number | null>(null);

  const hapticsEnabled = useCalmStore((s) => s.hapticsEnabled);
  const recordSession = useCalmStore((s) => s.recordSession);

  const opacity = useSharedValue(1);
  const canvasStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  const onStrokeStart = useCallback(() => {
    startedAt.current ??= Date.now();
    setNotice(null);
  }, []);

  const onStrokeEnd = useCallback((stroke: Stroke) => {
    setStrokes((prev) => [...prev, stroke]);
  }, []);

  const undo = () => {
    setStrokes((prev) => prev.slice(0, -1));
    if (hapticsEnabled) softTap();
  };

  const smooth = () => {
    if (strokes.length === 0) return;
    const seconds = startedAt.current ? (Date.now() - startedAt.current) / 1000 : 0;
    if (seconds >= MIN_SECONDS_TO_RECORD) {
      const minutes = Math.max(1, Math.round(seconds / 60));
      recordSession(minutes);
      setNotice(`Session saved · +${minutes} calm ${minutes === 1 ? 'minute' : 'minutes'}`);
      if (hapticsEnabled) success();
    } else {
      setNotice('Smoothed. Stay a little longer next time to grow your garden.');
      if (hapticsEnabled) softTap();
    }
    startedAt.current = null;
    opacity.set(withTiming(0, { duration: FADE_MS }));
    setTimeout(() => {
      setStrokes([]);
      opacity.set(withTiming(1, { duration: FADE_MS }));
    }, FADE_MS);
  };

  return (
    <Screen>
      <ScreenHeader eyebrow="Sand" title="Draw slowly" subtitle={notice ?? 'Trace quiet patterns, then smooth the sand.'} />

      <Animated.View style={[styles.canvasWrap, canvasStyle]}>
        <SandCanvas
          strokes={strokes}
          color={color}
          width={WIDTHS[widthId]}
          onStrokeStart={onStrokeStart}
          onStrokeEnd={onStrokeEnd}
        />
      </Animated.View>

      <View style={styles.tools}>
        <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel="Stroke color">
          {SWATCHES.map((s) => {
            const selected = s.value === color;
            return (
              <Pressable
                key={s.label}
                accessibilityRole="radio"
                accessibilityLabel={s.label}
                accessibilityState={{ selected }}
                hitSlop={6}
                onPress={() => setColor(s.value)}
                style={[styles.swatchRing, selected && styles.swatchRingSelected]}>
                <View style={[styles.swatch, { backgroundColor: s.value }]} />
              </Pressable>
            );
          })}
        </View>

        <SegmentedControl accessibilityLabel="Stroke width" options={WIDTH_OPTIONS} value={widthId} onChange={setWidthId} />

        <View style={styles.actions}>
          <Button label="Undo" variant="secondary" onPress={undo} disabled={strokes.length === 0} style={styles.undo} />
          <Button label="Smooth sand" onPress={smooth} disabled={strokes.length === 0} style={styles.smooth} />
        </View>
        {strokes.length === 0 && !notice ? (
          <AppText variant="caption" color={colors.textFaint} align="center">
            Draw for 30 seconds or more to earn calm minutes.
          </AppText>
        ) : null}
      </View>
    </Screen>
  );
}

const SWATCH = 30;

const styles = StyleSheet.create({
  canvasWrap: { flex: 1 },
  tools: { gap: spacing.md, marginTop: spacing.lg },
  swatches: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.sm },
  swatchRing: {
    alignItems: 'center',
    borderColor: 'transparent',
    borderRadius: radii.pill,
    borderWidth: 2,
    height: hitTarget - 4,
    justifyContent: 'center',
    width: hitTarget - 4,
  },
  swatchRingSelected: { borderColor: colors.text },
  swatch: { borderRadius: SWATCH / 2, height: SWATCH, width: SWATCH },
  actions: { flexDirection: 'row', gap: spacing.md },
  undo: { flex: 1 },
  smooth: { flex: 2 },
});
