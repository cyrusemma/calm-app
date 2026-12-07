import { PropsWithChildren } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { spacing } from '@/theme';
import { Background } from './Background';

type ScreenProps = PropsWithChildren<{
  /** Scrollable screens (Garden, Settings) vs. fixed layouts (Breathe, Sand). */
  scroll?: boolean;
}>;

/**
 * Standard screen shell: background, safe areas (including the native tab
 * bar inset on iOS) and consistent horizontal padding.
 */
export function Screen({ children, scroll = false }: ScreenProps) {
  return (
    <Background>
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right', 'bottom']}>
        {scroll ? (
          <ScrollView
            style={styles.fill}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.fill, styles.content]}>{children}</View>
        )}
      </SafeAreaView>
    </Background>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.huge,
  },
});
