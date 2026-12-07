import { StyleSheet, View, ViewProps } from 'react-native';

import { colors, radii, spacing } from '@/theme';

type CardProps = ViewProps & { raised?: boolean };

/** Soft translucent surface used to group content. */
export function Card({ raised = false, style, ...props }: CardProps) {
  return <View {...props} style={[styles.card, raised && styles.raised, style]} />;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.xl,
  },
  raised: { backgroundColor: colors.surfaceRaised },
});
