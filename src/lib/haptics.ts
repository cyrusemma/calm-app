import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** Fire-and-forget haptics; no-ops on web and never throws. */
export function softTap() {
  if (Platform.OS === 'web') return;
  Haptics.selectionAsync().catch(() => {});
}

export function success() {
  if (Platform.OS === 'web') return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** How sand feels under the finger. */
export type GrainFeel = 'fine' | 'medium' | 'coarse' | 'wet';

const ANDROID_GRAIN: Record<GrainFeel, Haptics.AndroidHaptics> = {
  fine: Haptics.AndroidHaptics.Segment_Frequent_Tick,
  medium: Haptics.AndroidHaptics.Segment_Tick,
  coarse: Haptics.AndroidHaptics.Clock_Tick,
  wet: Haptics.AndroidHaptics.Text_Handle_Move,
};

/**
 * One tick of grain texture. Fired repeatedly while a finger moves through
 * sand: fine sand is a faint whisper, coarse grit a crisp crunch.
 */
export function grainTick(feel: GrainFeel) {
  if (Platform.OS === 'web') return;
  if (Platform.OS === 'android') {
    Haptics.performAndroidHapticsAsync(ANDROID_GRAIN[feel]).catch(() => {});
    return;
  }
  const done = () => {};
  if (feel === 'fine') Haptics.selectionAsync().catch(done);
  else if (feel === 'coarse') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid).catch(done);
  else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft).catch(done);
}

/** Something landing in or pressing into the sand. */
export function thump(strength: 'light' | 'medium' | 'heavy') {
  if (Platform.OS === 'web') return;
  const style =
    strength === 'heavy'
      ? Haptics.ImpactFeedbackStyle.Heavy
      : strength === 'medium'
        ? Haptics.ImpactFeedbackStyle.Medium
        : Haptics.ImpactFeedbackStyle.Light;
  Haptics.impactAsync(style).catch(() => {});
}
