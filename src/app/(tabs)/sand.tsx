import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText, Button, Screen, SegmentedControl } from '@/components';
import { keepCreation, loadCreation } from '@/features/garden';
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
  { value: 'hand', label: 'Dig' },
  { value: 'bucket', label: 'Bucket' },
  { value: 'water', label: 'Water' },
  { value: 'pour', label: 'Pour sand' },
  { value: 'objects', label: 'Objects' },
  { value: 'mould', label: 'Mould' },
  { value: 'palm', label: 'Smooth' },
];

const TOOL_TIPS: Record<SandTool, string> = {
  finger: 'Draw slowly. Feel the sand part around your finger.',
  rake: 'Rake long, even lines.',
  hand: 'Hold to dig. Sand is thrown aside and the hole gets deeper.',
  bucket: 'Hold to fill the bucket, then tap somewhere to tip it out.',
  palm: 'Sweep your palm to smooth the sand.',
  pour: 'Hold to pour. Watch it pile up and slide.',
  water: 'Hold to pour. Pail pours a lot at once. Water fills holes.',
  mould: 'Tap to turn out a mould. Wet sand holds its shape.',
  objects: 'Tap to drop. Drag to plough. Drop into water to splash.',
};

const SIZE_LABELS: Partial<Record<SandTool, [string, string, string]>> = {
  water: ['Drip', 'Cup', 'Pail'],
  pour: ['Trickle', 'Stream', 'Lots'],
  bucket: ['Small', 'Medium', 'Big'],
};
const SIZES: SandBrush[] = ['fine', 'medium', 'wide'];

const MOULDS: Option<MouldShape>[] = [
  { value: 'tower', label: 'Tower' },
  { value: 'star', label: 'Star' },
  { value: 'heart', label: 'Heart' },
  { value: 'shell', label: 'Shell' },
];

const OBJECTS: Option<ObjectKind>[] = [
  { value: 'stone', label: 'Zen stone' },
  { value: 'pebble', label: 'Pebble' },
  { value: 'shell', label: 'Shell' },
  { value: 'starfish', label: 'Starfish' },
  { value: 'marble', label: 'Marble' },
  { value: 'glass', label: 'Sea glass' },
  { value: 'crystal', label: 'Crystal' },
  { value: 'leaf', label: 'Leaf' },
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

function Pill({ label, on, onPress, hint }: { label: string; on: boolean; onPress: () => void; hint?: string }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: on }}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, on && styles.pillOn, pressed && styles.pressed]}>
      <AppText variant="caption" color={on ? colors.onAccent : colors.textMuted} style={styles.bold}>
        {label}
      </AppText>
    </Pressable>
  );
}

export default function SandScreen() {
  const tray = useRef<SandTrayHandle>(null);
  const startedAt = useRef<number | null>(null);
  const [tool, setTool] = useState<SandTool>('finger');
  const [brush, setBrush] = useState<SandBrush>('medium');
  const [sandType, setSandType] = useState<SandTypeId>('desert');
  const [mould, setMould] = useState<MouldShape>('tower');
  const [objectKind, setObjectKind] = useState<ObjectKind>('stone');
  const [view3d, setView3d] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [bucketFill, setBucketFill] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const hapticsEnabled = useCalmStore((s) => s.hapticsEnabled);
  const soundEnabled = useCalmStore((s) => s.soundEnabled);
  const setSoundEnabled = useCalmStore((s) => s.setSoundEnabled);
  const recordSession = useCalmStore((s) => s.recordSession);

  // Opened from the garden: load that creation into the tray.
  const { load } = useLocalSearchParams<{ load?: string }>();
  const openCreation = useEffectEvent((id: string) => {
    loadCreation(id).then((saved) => {
      if (!saved) {
        setNotice('That creation could not be opened.');
        return;
      }
      setSandType(saved.sandType);
      tray.current?.load(saved);
      setNotice('Opened from your garden. Carry on where you left off.');
    });
    router.setParams({ load: undefined });
  });
  useEffect(() => {
    if (load) openCreation(load);
  }, [load]);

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

  const keep = () => {
    const saved = tray.current?.capture();
    if (!saved) return;
    keepCreation(saved)
      .then(() => {
        setNotice('Kept in your garden.');
        if (hapticsEnabled) success();
      })
      .catch(() => setNotice('Could not keep this one. Your phone may be out of space.'));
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

  const tip =
    tool === 'bucket' && bucketFill > 0.01
      ? `Bucket ${Math.round(bucketFill * 100)}% full. Tap anywhere to tip it out.`
      : view3d && !notice
        ? `${TOOL_TIPS[tool]} Two fingers turn the tray.`
        : TOOL_TIPS[tool];
  const sizeLabels = SIZE_LABELS[tool] ?? ['Small', 'Medium', 'Large'];
  const sizeOptions = SIZES.map((value, i) => ({ value, label: sizeLabels[i] }));

  return (
    <Screen>
      <View style={styles.header}>
        <AppText variant="eyebrow" color={colors.teal} style={styles.flex}>
          Sand
        </AppText>
        <Pill label="3D" on={view3d} onPress={() => setView3d(!view3d)} hint="Tilt the tray to see it in 3D" />
        <Pill label="Sound" on={soundEnabled} onPress={() => setSoundEnabled(!soundEnabled)} />
        <Pill label="Keep" on={false} onPress={keep} hint="Save this tray to your garden" />
      </View>
      <AppText variant="caption" color={colors.textMuted} numberOfLines={2} style={styles.notice}>
        {notice ?? tip}
      </AppText>

      <View style={styles.trayWrap}>
        <SandTray
          ref={tray}
          tool={tool}
          brush={brush}
          sandType={sandType}
          mould={mould}
          objectKind={objectKind}
          haptics={hapticsEnabled}
          sound={soundEnabled}
          view3d={view3d}
          onStrokeStart={onStrokeStart}
          onHistoryChange={setCanUndo}
          onHint={setNotice}
          onBucketChange={setBucketFill}
        />
        {view3d ? (
          <View style={styles.turn} pointerEvents="box-none">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Turn left"
              onPress={() => tray.current?.turn(-Math.PI / 4)}
              style={({ pressed }) => [styles.turnButton, pressed && styles.pressed]}>
              <AppText variant="bodyStrong">↺</AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Turn right"
              onPress={() => tray.current?.turn(Math.PI / 4)}
              style={({ pressed }) => [styles.turnButton, pressed && styles.pressed]}>
              <AppText variant="bodyStrong">↻</AppText>
            </Pressable>
          </View>
        ) : null}
      </View>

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
              <SegmentedControl
                accessibilityLabel="Size"
                options={SIZES.map((value, i) => ({ value, label: ['S', 'M', 'L'][i] }))}
                value={brush}
                onChange={setBrush}
              />
            </View>
          </View>
        ) : (
          <SegmentedControl accessibilityLabel="Size" options={sizeOptions} value={brush} onChange={setBrush} />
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
  header: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  notice: { marginBottom: spacing.sm, marginTop: spacing.xs, minHeight: 36 },
  flex: { flex: 1 },
  bold: { fontWeight: '600' },
  pill: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  pillOn: { backgroundColor: colors.teal, borderColor: colors.teal },
  trayWrap: { flex: 1 },
  turn: { bottom: spacing.md, flexDirection: 'row', gap: spacing.sm, position: 'absolute', right: spacing.md },
  turnButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(10,22,32,0.6)',
    borderColor: colors.borderStrong,
    borderRadius: radii.pill,
    borderWidth: 1,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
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
