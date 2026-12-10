import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText, Button, Screen } from '@/components';
import { deleteCreation, loadCreation } from '@/features/garden';
import { SAND_TYPES, SandPreview, SavedTray } from '@/features/sand';
import { formatShortDate } from '@/lib/dates';
import { useCalmStore } from '@/store/useCalmStore';
import { colors, spacing } from '@/theme';

const LET_GO = 'This tray will be smoothed away for good.';

function confirmLetGo(onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`Let it go?\n\n${LET_GO}`)) onConfirm();
    return;
  }
  Alert.alert('Let it go?', LET_GO, [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Let it go', style: 'destructive', onPress: onConfirm },
  ]);
}

/** A kept sand tray, slowly turning in 3D. */
export default function CreationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const meta = useCalmStore((s) => s.creations.find((c) => c.id === id));
  const [tray, setTray] = useState<SavedTray | null>(null);
  const [missing, setMissing] = useState(false);
  const { width, height } = useWindowDimensions();

  useEffect(() => {
    let live = true;
    loadCreation(id).then((t) => {
      if (!live) return;
      if (t) setTray(t);
      else setMissing(true);
    });
    return () => {
      live = false;
    };
  }, [id]);

  const sand = tray ? SAND_TYPES[tray.sandType] : null;
  // Fit the tray on screen, leaving room for the header and buttons.
  const previewWidth = tray
    ? Math.min(
        Math.min(width, 640) - spacing.xl * 2,
        ((height - 300) * (tray.field.cols - 1)) / (tray.field.rows - 1),
      )
    : 0;

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to garden" hitSlop={10} onPress={() => router.back()}>
          <AppText variant="bodyStrong" color={colors.teal}>
            ‹ Garden
          </AppText>
        </Pressable>
        {meta ? (
          <AppText variant="caption" color={colors.textFaint}>
            {sand?.label ?? ''} · kept {formatShortDate(meta.createdAt)}
          </AppText>
        ) : null}
      </View>

      <View style={styles.stage}>
        {tray ? (
          <SandPreview tray={tray} width={previewWidth} turning />
        ) : missing ? (
          <AppText color={colors.textMuted}>This tray could not be found.</AppText>
        ) : (
          <ActivityIndicator color={colors.sand} />
        )}
      </View>

      <AppText variant="caption" color={colors.textMuted} align="center" style={styles.caption}>
        Watch it turn. Breathe in as it turns one way, out as it turns back.
      </AppText>

      <View style={styles.actions}>
        <Button
          label="Let it go"
          variant="ghost"
          onPress={() =>
            confirmLetGo(() => {
              deleteCreation(id).finally(() => router.back());
            })
          }
          style={styles.action}
        />
        <Button
          label="Open in the sand"
          disabled={!tray}
          onPress={() => router.navigate({ pathname: '/sand', params: { load: id } })}
          style={styles.action}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.md },
  stage: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  caption: { marginVertical: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
});
