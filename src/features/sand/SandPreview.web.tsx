import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme';
import type { SandPreviewProps } from './SandPreviewImpl';

export type { SandPreviewProps } from './SandPreviewImpl';

/** On web, Skia runs on CanvasKit (WebAssembly), which must load first. See SandTray.web.tsx. */
export function SandPreview(props: SandPreviewProps) {
  const { cols, rows } = props.tray.field;
  const height = (props.width * (rows - 1)) / (cols - 1);
  return (
    <WithSkiaWeb
      opts={{ locateFile: (file: string) => `/${file}` }}
      getComponent={() => import('./SandPreviewImpl')}
      componentProps={props}
      fallback={
        <View style={[styles.loading, { width: props.width, height }]}>
          <ActivityIndicator color={colors.sand} />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: radii.md, justifyContent: 'center' },
});
