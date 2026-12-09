import Constants from 'expo-constants';
import { Alert, Platform, StyleSheet, Switch, View } from 'react-native';

import { AppText, Button, Card, Screen, ScreenHeader } from '@/components';
import { useCalmStore } from '@/store/useCalmStore';
import { colors, spacing } from '@/theme';

const RESET_MESSAGE = 'This clears your calm minutes, sessions, streak and garden. It cannot be undone.';

function confirmReset(onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`Reset progress?\n\n${RESET_MESSAGE}`)) onConfirm();
    return;
  }
  Alert.alert('Reset progress?', RESET_MESSAGE, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Reset', style: 'destructive', onPress: onConfirm },
  ]);
}

export default function SettingsScreen() {
  const hapticsEnabled = useCalmStore((s) => s.hapticsEnabled);
  const soundEnabled = useCalmStore((s) => s.soundEnabled);
  const setHapticsEnabled = useCalmStore((s) => s.setHapticsEnabled);
  const setSoundEnabled = useCalmStore((s) => s.setSoundEnabled);
  const resetProgress = useCalmStore((s) => s.resetProgress);

  return (
    <Screen scroll>
      <ScreenHeader eyebrow="Settings" title="Make it yours" />

      <SectionLabel>Feedback</SectionLabel>
      <Card style={styles.group}>
        <ToggleRow
          title="Sound"
          detail={
            Platform.OS === 'web'
              ? 'Sand sounds, and a soft bell at each breathing phase.'
              : 'The hiss and crunch of sand, pouring water and landing stones.'
          }
          value={soundEnabled}
          onChange={setSoundEnabled}
        />
        {/* Haptics only exist on devices. */}
        {Platform.OS !== 'web' ? (
          <ToggleRow
            title="Haptics"
            detail="Feel the grain of the sand, and a gentle tap at each breathing phase."
            value={hapticsEnabled}
            onChange={setHapticsEnabled}
          />
        ) : null}
      </Card>

      <SectionLabel>Progress</SectionLabel>
      <Card style={styles.group}>
        <AppText variant="caption" color={colors.textMuted}>
          {RESET_MESSAGE}
        </AppText>
        <Button label="Reset progress" variant="danger" onPress={() => confirmReset(resetProgress)} />
      </Card>

      <View style={styles.about}>
        <AppText variant="bodyStrong" align="center">
          Calm
        </AppText>
        <AppText variant="caption" color={colors.textFaint} align="center">
          Version {Constants.expoConfig?.version ?? '1.0.0'} · A gentle space for your mind
        </AppText>
      </View>
    </Screen>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <AppText variant="eyebrow" color={colors.textFaint} style={styles.sectionLabel}>
      {children}
    </AppText>
  );
}

type ToggleRowProps = {
  title: string;
  detail: string;
  value: boolean;
  onChange: (value: boolean) => void;
};

function ToggleRow({ title, detail, value, onChange }: ToggleRowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="caption" color={colors.textMuted}>
          {detail}
        </AppText>
      </View>
      <Switch
        accessibilityLabel={title}
        accessibilityHint={detail}
        value={value}
        onValueChange={onChange}
        thumbColor={colors.text}
        trackColor={{ false: colors.surfaceRaised, true: colors.teal }}
        ios_backgroundColor={colors.surfaceRaised}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionLabel: { marginBottom: spacing.sm, marginLeft: spacing.xs },
  group: { gap: spacing.lg, marginBottom: spacing.xl },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.lg, minHeight: 48 },
  rowText: { flex: 1, gap: 2 },
  about: { gap: spacing.xs, marginTop: spacing.lg },
});
