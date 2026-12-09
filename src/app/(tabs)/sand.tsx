import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText, Button, Screen, SegmentedControl } from '@/components';
import {
  MouldShape,
  ObjectKind,
  SAND_TYPE_LIST,
  SAND_TYPES,
  SandBrush,
  SandTool,
  SandTray,
  SandTrayHandle,
  SandTypeId,
} from '@/features/sand';
import { success } from '@/lib/haptics';
import { useCalmStore } from '@/store/useCalmStore';
import { colors, hitTarget, radii, spacing } from '@/theme';

type Option<T extends string> = { value: T; label: string };

const TOOLS: Option<SandTool>[] = [
  { value: 'finger', label: 'Draw' },
  { value: 'rake', label: 'Rake' },
  { value: 'dig', label: 'Dig' },
  { value: 'palm', label: 'Smooth' },
  { value: 'pour', label: 'Pour sand' },
  { value: 'water', label: 'Water' },
  { value: 'mould', label: 'Mould' },
  { value: 'objects', label: 'Stones' },
];

const TOOL_TIPS: Record<SandTool, string> = {
  finger: 'Draw slowly. Feel the sand part around your finger.',
  rake: 'Rake long, even lines.',
  dig: 'Press to scoop, move aside, lift to pour it out.',
  palm: 'Sweep your palm to smooth the sand.',
  pour: 'Hold to pour. Watch it pile up and slide.',
  water: 'Hold to pour water. Damp sand holds its shape.',
  mould: 'Tap to turn out a mould. Wet sand works best.',
  objects: 'Tap to drop. Drag to plough. Pour sand to bury.',
};

const BRUSH_OPTIONS = [
  { value: 'fine', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'wide', label: 'Large' },
] as const satisfies readonly Option<SandBrush>[];

const COMPACT_BRUSH_OPTIONS = [
  { value: 'fine', label: 'S' },
  { value: 'medium', label: 'M' },
  { value: 'wide', label: 'L' },
] as const satisfies readonly Option<SandBrush>[];

const MOULDS: Option<MouldShape>[] = [
  { value: 'tower', label: 'Tower' },
  { value: 'star', label: 'Star' },
  { value: 'heart', label: 'Heart' },
  { value: 'shell', label: 'Shell' },
];

const OBJECTS: Option<ObjectKind>[] = [
  { value: 'pebble', label: 'Pebble' },
  { value: 'shell', label: 'Shell' },
  { value: 'marble', label: 'Marble' },
  { value: 'glass', label: 'Sea glass' },
];

/** Time in the sand before smoothing counts as a calm session. */
const MIN_SECONDS_TO_RECORD = 30;

function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chips}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}>
            <AppText variant="caption" color={selected ? colors.onAccent : colors.text} style={styles.bold}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export default function SandScreen() {
  const tray = useRef<SandTrayHandle>(null);
  const startedAt = useRef<number | null>(null);
  const [tool, setTool] = useState<SandTool>('finger');
  const [brush, setBrush] = useState<SandBrush>('medium');
  const [sandType, setSandType] = useState<SandTypeId>('desert');
  const [mould, setMould] = useState<MouldShape>('tower');
  const [objectKind, setObjectKind] = useState<ObjectKind>('pebble');
  const [canUndo, setCanUndo] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const hapticsEnabled = useCalmStore((s) => s.hapticsEnabled);
  const soundEnabled = useCalmStore((s) => s.soundEnabled);
  const setSoundEnabled = useCalmStore((s) => s.setSoundEnabled);
  const recordSession = useCalmStore((s) => s.recordSession);

  const onStrokeStart = useCallback(() => {
    startedAt.current ??= Date.now();
    setNotice(null);
  }, []);

  const chooseTool = (next: SandTool) => {
    setTool(next);
    setNotice(null);
  };

  const chooseSand = (next: SandTypeId) => {
    setSandType(next);
    setNotice(`${SAND_TYPES[next].label}: ${SAND_TYPES[next].grain.toLowerCase()}`);
  };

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
        <AppText variant="caption" color={colors.textMuted} numberOfLines={2} style={styles.flex}>
          {notice ?? TOOL_TIPS[tool]}
        </AppText>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Sound"
          accessibilityState={{ checked: soundEnabled }}
          hitSlop={8}
          onPress={() => setSoundEnabled(!soundEnabled)}
          style={[styles.soundToggle, soundEnabled && styles.soundOn]}>
          <AppText variant="caption" color={soundEnabled ? colors.onAccent : colors.textMuted} style={styles.bold}>
            {soundEnabled ? 'Sound on' : 'Sound off'}
          </AppText>
        </Pressable>
      </View>

      <SandTray
        ref={tray}
        tool={tool}
        brush={brush}
        sandType={sandType}
        mould={mould}
        objectKind={objectKind}
        haptics={hapticsEnabled}
        sound={soundEnabled}
        onStrokeStart={onStrokeStart}
        onHistoryChange={setCanUndo}
        onHint={setNotice}
      />

      <View style={styles.tools}>
        <Chips label="Tool" options={TOOLS} value={tool} onChange={chooseTool} />

        {tool === 'objects' ? (
          <Chips label="Object" options={OBJECTS} value={objectKind} onChange={setObjectKind} />
        ) : tool === 'mould' ? (
          <View style={styles.row}>
            <View style={styles.flex}>
              <Chips label="Mould" options={MOULDS} value={mould} onChange={setMould} />
            </View>
            <View style={styles.compactSize}>
              <SegmentedControl accessibilityLabel="Size" options={COMPACT_BRUSH_OPTIONS} value={brush} onChange={setBrush} />
            </View>
          </View>
        ) : (
          <SegmentedControl accessibilityLabel="Size" options={BRUSH_OPTIONS} value={brush} onChange={setBrush} />
        )}

        <View style={styles.row}>
          <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel="Sand">
            {SAND_TYPE_LIST.map((s) => {
              const selected = s.id === sandType;
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole="radio"
                  accessibilityLabel={`${s.label}, ${s.grain}`}
                  accessibilityState={{ selected }}
                  hitSlop={4}
                  onPress={() => chooseSand(s.id)}
                  style={[styles.swatchRing, selected && styles.swatchRingSelected]}>
                  <View style={[styles.swatch, { backgroundColor: s.sand, borderColor: s.shade }]} />
                </Pressable>
              );
            })}
          </View>
          <Button
            label="Undo"
            variant="secondary"
            onPress={() => tray.current?.undo()}
            disabled={!canUndo}
            style={styles.action}
          />
          <Button label="Fresh" onPress={smooth} style={styles.action} accessibilityHint="Sweep the tray smooth" />
        </View>
      </View>
    </Screen>
  );
}

const SWATCH = 22;

const styles = StyleSheet.create({
  header: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  flex: { flex: 1 },
  bold: { fontWeight: '600' },
  soundToggle: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
  },
  soundOn: { backgroundColor: colors.teal, borderColor: colors.teal },
  tools: { gap: spacing.md, marginTop: spacing.lg },
  chips: { gap: spacing.sm, paddingRight: spacing.sm },
  chip: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: spacing.lg,
  },
  chipSelected: { backgroundColor: colors.sand, borderColor: colors.sand },
  pressed: { opacity: 0.75 },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  compactSize: { width: 132 },
  swatches: { flexDirection: 'row' },
  swatchRing: {
    alignItems: 'center',
    borderColor: 'transparent',
    borderRadius: radii.pill,
    borderWidth: 2,
    height: hitTarget - 14,
    justifyContent: 'center',
    width: hitTarget - 14,
  },
  swatchRingSelected: { borderColor: colors.text },
  swatch: { borderRadius: SWATCH / 2, borderWidth: 1, height: SWATCH, width: SWATCH },
  action: { flex: 1, paddingHorizontal: spacing.sm },
});
