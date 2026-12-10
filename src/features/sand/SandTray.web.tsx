import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme';
import type { SandTrayProps } from './SandTrayImpl';

export type { SandBrush, SandTool, SandTrayHandle, SandTrayProps } from './SandTrayImpl';

/**
 * On web, Skia runs on CanvasKit (WebAssembly), which must load before any Skia
 * code runs. `canvaskit.wasm` is copied into /public by the `postinstall` script.
 */
export function SandTray(props: SandTrayProps) {
  return (
    <WithSkiaWeb
      opts={{ locateFile: (file: string) => `/${file}` }}
      getComponent={() => import('./SandTrayImpl')}
      componentProps={props}
      fallback={
        <View style={styles.loading}>
          <ActivityIndicator color={colors.sand} />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  loading: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    flex: 1,
    justifyContent: 'center',
  },
});
