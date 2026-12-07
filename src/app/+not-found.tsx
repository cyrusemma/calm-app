import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText, Screen } from '@/components';
import { colors, spacing } from '@/theme';

export default function NotFoundScreen() {
  return (
    <Screen>
      <View style={styles.center}>
        <AppText variant="title" align="center">
          This path leads nowhere.
        </AppText>
        <Link href="/" style={styles.link}>
          <AppText variant="bodyStrong" color={colors.teal}>
            Back to breathing
          </AppText>
        </Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', flex: 1, gap: spacing.lg, justifyContent: 'center' },
  link: { padding: spacing.md },
});
