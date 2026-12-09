import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Button, Screen, SegmentedControl } from '@/components';
import { SAND_TYPE_LIST, SandBrush, SandTool, SandTray, SandTrayHandle, SandTypeId } from '@/features/sand';
import { success } from '@/lib/haptics';
import { useCalmStore } from '@/store/useCalmStore';
import { colors, hitTarget, radii, spacing } from '@/theme';

const TOOL_OPTIONS = [
  { value: 'finger', label: 'Finger' },
  { value: 'rake', label: 'Rake' },
] as const satisfies readonly { value: SandTool; label: string }[];

const BRUSH_OPTIONS = [
  { value: 'fine', label: 'Fine' },
  { value: 'medium', label: 'Medium' },
  { value: 'wide', label: 'Wide' },
] as const satisfies readonly { value: SandBrush; label: string }[];

/** Time in the sand before smoothing counts as a calm session. */
const MIN_SECONDS_TO_RECORD = 30;

export default function SandScreen() {
  const tray = useRef<SandTrayHandle>(null);
  const startedAt = useRef<number | null>(null);
  const [tool, setTool] = useState<SandTool>('finger');
  const [brush, setBrush] = useState<SandBrush>('medium');
  const [sandType, setSandType] = useState<SandTypeId>('desert');
  const [canUndo, setCanUndo] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const hapticsEnabled = useCalmStore((s) => s.hapticsEnabled);
  const recordSession = useCalmStore((s) => s.recordSession);

  const onStrokeStart = useCallback(() => {
    startedAt.current ??= Date.now();
    setNotice(null);
  }, []);

  const smooth = () => {
    const seconds = startedAt.current ? (Date.now() - startedAt.current) / 1000 : 0;
    if (seconds >= MIN_SECONDS_TO_RECORD) {
      const minutes = Math.max(1, Math.round(seconds / 60));
      recordSession(minutes);
      setNotice(`Session saved · +${minutes} calm ${minutes === 1 ? 'minute' : 'minutes'}`);
      if (hapticsEnabled) success();
    } else if (startedAt.current) {
      setNotice('Stay a little longer next time to grow your garden.');
    }
    startedAt.current = null;
    tray.current?.smooth();
  };

  return (
    <Screen>
      <View style={styles.header}>
        <AppText variant="eyebrow" color={colors.teal}>
          Sand
        </AppText>
        <AppText variant="caption" color={colors.textMuted} numberOfLines={1} style={styles.notice}>
          {notice ?? 'Move slowly. Let the sand settle.'}
        </AppText>
      </View>

      <SandTray
        ref={tray}
        tool={tool}
        brush={brush}
        sandType={sandType}
        haptics={hapticsEnabled}
        onStrokeStart={onStrokeStart}
        onHistoryChange={setCanUndo}
      />

      <View style={styles.tools}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <SegmentedControl accessibilityLabel="Tool" options={TOOL_OPTIONS} value={tool} onChange={setTool} />
          </View>
          <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel="Sand">
            {SAND_TYPE_LIST.map((s) => {
              const selected = s.id === sandType;
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole="radio"
                  accessibilityLabel={`${s.label} sand`}
                  accessibilityState={{ selected }}
                  hitSlop={4}
                  onPress={() => setSandType(s.id)}
                  style={[styles.swatchRing, selected && styles.swatchRingSelected]}>
                  <View style={[styles.swatch, { backgroundColor: s.sand }]} />
                </Pressable>
              );
            })}
          </View>
        </View>

        <SegmentedControl accessibilityLabel="Size" options={BRUSH_OPTIONS} value={brush} onChange={setBrush} />

        <View style={styles.row}>
          <Button
            label="Undo"
            variant="secondary"
            onPress={() => tray.current?.undo()}
            disabled={!canUndo}
            style={styles.undo}
          />
          <Button label="Smooth sand" onPress={smooth} style={styles.smooth} />
        </View>
      </View>
    </Screen>
  );
}

const SWATCH = 22;

const styles = StyleSheet.create({
  header: { alignItems: 'baseline', flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  notice: { flex: 1 },
  tools: { gap: spacing.md, marginTop: spacing.lg },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1 },
  swatches: { flexDirection: 'row', gap: 2 },
  swatchRing: {
    alignItems: 'center',
    borderColor: 'transparent',
    borderRadius: radii.pill,
    borderWidth: 2,
    height: hitTarget - 10,
    justifyContent: 'center',
    width: hitTarget - 10,
  },
  swatchRingSelected: { borderColor: colors.text },
  swatch: { borderRadius: SWATCH / 2, height: SWATCH, width: SWATCH },
  undo: { flex: 1 },
  smooth: { flex: 2 },
});
