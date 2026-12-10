import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText, Button, Card, ProgressBar, Screen, ScreenHeader } from '@/components';
import { gardenProgress, loadCreation, Plant, PLANTS } from '@/features/garden';
import { SAND_TYPES, SandPreview, SavedTray, SandTypeId } from '@/features/sand';
import { formatShortDate } from '@/lib/dates';
import { CreationMeta, selectCurrentStreak, useCalmStore } from '@/store/useCalmStore';
import { colors, radii, spacing } from '@/theme';

const COLUMNS = 2;

export default function GardenScreen() {
  const calmMinutes = useCalmStore((s) => s.calmMinutes);
  const totalSessions = useCalmStore((s) => s.totalSessions);
  const creations = useCalmStore((s) => s.creations);
  const streak = useCalmStore(selectCurrentStreak);
  const { unlockedCount, next, progress, minutesToNext } = gardenProgress(calmMinutes);

  const { width } = useWindowDimensions();
  const tileWidth = Math.floor((Math.min(width, 640) - spacing.xl * 2 - spacing.md * (COLUMNS - 1)) / COLUMNS);

  return (
    <Screen scroll>
      <ScreenHeader eyebrow="Garden" title="Your calm, kept" subtitle="The trays you made, and what your calm has grown." />

      <View style={styles.stats}>
        <Stat value={calmMinutes} label="Calm min" />
        <Stat value={totalSessions} label="Sessions" />
        <Stat value={streak} label="Day streak" />
      </View>

      <SectionLabel>Sand you&apos;ve kept</SectionLabel>
      {creations.length === 0 ? (
        <Card style={styles.empty}>
          <AppText variant="bodyStrong">Nothing kept yet</AppText>
          <AppText variant="caption" color={colors.textMuted}>
            Make something in the sand, then tap Keep. It lands here, where you can watch it in 3D or pick up where
            you left off.
          </AppText>
          <Button label="Go to the sand" variant="secondary" onPress={() => router.navigate('/sand')} />
        </Card>
      ) : (
        <View style={styles.gallery}>
          {creations.map((c) => (
            <CreationTile key={c.id} meta={c} width={tileWidth} />
          ))}
        </View>
      )}

      <SectionLabel>Growing with you</SectionLabel>
      <Card raised style={styles.next}>
        {next ? (
          <>
            <View style={styles.nextRow}>
              <AppText style={styles.nextSymbol}>{next.symbol}</AppText>
              <View style={styles.flex}>
                <AppText variant="eyebrow" color={colors.teal}>
                  Next bloom
                </AppText>
                <AppText variant="bodyStrong">{next.name}</AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  {minutesToNext} more calm {minutesToNext === 1 ? 'minute' : 'minutes'} · {unlockedCount} of{' '}
                  {PLANTS.length} in bloom
                </AppText>
              </View>
            </View>
            <ProgressBar progress={progress} />
          </>
        ) : (
          <AppText variant="bodyStrong" align="center">
            Every plant is in bloom. Your garden is complete. 🌙
          </AppText>
        )}
      </Card>

      <View style={styles.grid}>
        {PLANTS.map((plant) => (
          <PlantTile key={plant.name} plant={plant} unlocked={calmMinutes >= plant.needed} />
        ))}
      </View>
    </Screen>
  );
}

function CreationTile({ meta, width }: { meta: CreationMeta; width: number }) {
  const [tray, setTray] = useState<SavedTray | null>(null);
  useEffect(() => {
    let live = true;
    loadCreation(meta.id).then((t) => {
      if (live) setTray(t);
    });
    return () => {
      live = false;
    };
  }, [meta.id]);

  const sand = SAND_TYPES[meta.sandType as SandTypeId] ?? SAND_TYPES.desert;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${sand.label} sand tray, kept ${formatShortDate(meta.createdAt)}`}
      onPress={() => router.push({ pathname: '/creation/[id]', params: { id: meta.id } })}
      style={({ pressed }) => [styles.tile, { width }, pressed && styles.pressed]}>
      {tray ? (
        <SandPreview tray={tray} width={width} />
      ) : (
        <View style={[styles.placeholder, { width, height: width * 1.4 }]} />
      )}
      <View style={styles.tileText}>
        <AppText variant="caption" style={styles.bold}>
          {sand.label}
        </AppText>
        <AppText variant="caption" color={colors.textFaint}>
          {formatShortDate(meta.createdAt)}
        </AppText>
      </View>
    </Pressable>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <AppText variant="eyebrow" color={colors.textFaint} style={styles.section}>
      {children}
    </AppText>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <Card style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
      <AppText variant="number">{value}</AppText>
      <AppText variant="caption" color={colors.textMuted}>
        {label}
      </AppText>
    </Card>
  );
}

function PlantTile({ plant, unlocked }: { plant: Plant; unlocked: boolean }) {
  return (
    <View
      style={[styles.plant, !unlocked && styles.plantLocked]}
      accessible
      accessibilityLabel={unlocked ? `${plant.name}, in bloom` : `${plant.name}, unlocks at ${plant.needed} calm minutes`}>
      <AppText style={[styles.plantSymbol, !unlocked && styles.plantSymbolLocked]}>{unlocked ? plant.symbol : '🌑'}</AppText>
      <AppText variant="caption" align="center" numberOfLines={1} color={unlocked ? colors.text : colors.textFaint}>
        {plant.name}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  bold: { fontWeight: '600' },
  pressed: { opacity: 0.8 },
  section: { marginBottom: spacing.md, marginTop: spacing.lg },
  stats: { flexDirection: 'row', gap: spacing.md },
  stat: { alignItems: 'flex-start', flex: 1, gap: 2, padding: spacing.lg },
  empty: { gap: spacing.md },
  gallery: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  tile: { gap: spacing.xs },
  placeholder: { backgroundColor: colors.surface, borderRadius: radii.md },
  tileText: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 2 },
  next: { gap: spacing.lg, marginBottom: spacing.md },
  nextRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.lg },
  nextSymbol: { fontSize: 40, lineHeight: 48 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  plant: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    flexBasis: '22%',
    flexGrow: 1,
    gap: 2,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.md,
  },
  plantLocked: { backgroundColor: 'transparent', borderStyle: 'dashed' },
  plantSymbol: { fontSize: 26, lineHeight: 32 },
  plantSymbolLocked: { opacity: 0.35 },
});
