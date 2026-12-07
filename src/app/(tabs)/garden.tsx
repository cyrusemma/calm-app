import { StyleSheet, View } from 'react-native';

import { AppText, Card, ProgressBar, Screen, ScreenHeader } from '@/components';
import { gardenProgress, Plant, PLANTS } from '@/features/garden';
import { selectCurrentStreak, useCalmStore } from '@/store/useCalmStore';
import { colors, radii, spacing } from '@/theme';

export default function GardenScreen() {
  const calmMinutes = useCalmStore((s) => s.calmMinutes);
  const totalSessions = useCalmStore((s) => s.totalSessions);
  const streak = useCalmStore(selectCurrentStreak);
  const { unlockedCount, next, progress, minutesToNext } = gardenProgress(calmMinutes);

  return (
    <Screen scroll>
      <ScreenHeader
        eyebrow="Garden"
        title="Your calm, growing"
        subtitle={`${unlockedCount} of ${PLANTS.length} plants in bloom`}
      />

      <View style={styles.stats}>
        <Stat value={calmMinutes} label="Calm min" />
        <Stat value={totalSessions} label="Sessions" />
        <Stat value={streak} label="Day streak" />
      </View>

      <Card raised style={styles.next}>
        {next ? (
          <>
            <View style={styles.nextRow}>
              <AppText style={styles.nextSymbol}>{next.symbol}</AppText>
              <View style={styles.nextText}>
                <AppText variant="eyebrow" color={colors.teal}>
                  Next bloom
                </AppText>
                <AppText variant="bodyStrong">{next.name}</AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  {minutesToNext} more calm {minutesToNext === 1 ? 'minute' : 'minutes'}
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
      style={[styles.tile, !unlocked && styles.tileLocked]}
      accessible
      accessibilityLabel={unlocked ? `${plant.name}, in bloom` : `${plant.name}, unlocks at ${plant.needed} calm minutes`}>
      <AppText style={[styles.tileSymbol, !unlocked && styles.tileSymbolLocked]}>{unlocked ? plant.symbol : '🌑'}</AppText>
      <AppText variant="caption" align="center" numberOfLines={1} color={unlocked ? colors.text : colors.textFaint}>
        {plant.name}
      </AppText>
      {!unlocked ? (
        <AppText variant="caption" color={colors.textFaint}>
          {plant.needed} min
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  stat: { alignItems: 'flex-start', flex: 1, gap: 2, padding: spacing.lg },
  next: { gap: spacing.lg, marginBottom: spacing.xl },
  nextRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.lg },
  nextSymbol: { fontSize: 40, lineHeight: 48 },
  nextText: { flex: 1, gap: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  tile: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    flexBasis: '30%',
    flexGrow: 1,
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.lg,
  },
  tileLocked: { backgroundColor: 'transparent', borderStyle: 'dashed' },
  tileSymbol: { fontSize: 34, lineHeight: 42 },
  tileSymbolLocked: { opacity: 0.35 },
});
