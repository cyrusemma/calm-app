import { Pressable, PressableProps, StyleSheet, ViewStyle } from 'react-native';

import { colors, hitTarget, radii, spacing } from '@/theme';
import { AppText } from './AppText';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  variant?: ButtonVariant;
  style?: ViewStyle;
};

const variantStyles: Record<ButtonVariant, { container: ViewStyle; text: string }> = {
  primary: { container: { backgroundColor: colors.sand }, text: colors.onAccent },
  secondary: {
    container: { backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1 },
    text: colors.text,
  },
  ghost: { container: { backgroundColor: 'transparent' }, text: colors.textMuted },
  danger: {
    container: { backgroundColor: colors.dangerSoft, borderColor: colors.danger, borderWidth: 1 },
    text: colors.danger,
  },
};

export function Button({ label, variant = 'primary', disabled, style, ...props }: ButtonProps) {
  const v = variantStyles[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      {...props}
      style={({ pressed }) => [
        styles.base,
        v.container,
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}>
      <AppText variant="bodyStrong" color={v.text}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    borderRadius: radii.pill,
    justifyContent: 'center',
    minHeight: hitTarget + 4,
    paddingHorizontal: spacing.xl,
  },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.4 },
});
