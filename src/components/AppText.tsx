import { Text, TextProps, TextStyle } from 'react-native';

import { colors, type, TypeVariant } from '@/theme';

type AppTextProps = TextProps & {
  variant?: TypeVariant;
  color?: string;
  align?: TextStyle['textAlign'];
};

/** The only Text component screens should use, so the type scale stays consistent. */
export function AppText({ variant = 'body', color = colors.text, align, style, ...props }: AppTextProps) {
  return (
    <Text
      {...props}
      style={[type[variant] as TextStyle, { color }, align && { textAlign: align }, style]}
    />
  );
}
