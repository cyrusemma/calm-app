import { NativeTabs } from 'expo-router/native-tabs';

import { colors } from '@/theme';

/**
 * Native tab bar: SF Symbols on iOS, Material Symbols on Android
 * (Android icons come from expo-symbols).
 */
export default function TabLayout() {
  const screen = { backgroundColor: colors.bgTop };
  return (
    <NativeTabs
      tintColor={colors.teal}
      backgroundColor={colors.bgTop}
      labelStyle={{ color: colors.textMuted }}>
      <NativeTabs.Trigger name="index" contentStyle={screen}>
        <NativeTabs.Trigger.Icon sf="wind" md="air" />
        <NativeTabs.Trigger.Label>Breathe</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="sand" contentStyle={screen}>
        <NativeTabs.Trigger.Icon sf="scribble.variable" md="gesture" />
        <NativeTabs.Trigger.Label>Sand</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="garden" contentStyle={screen}>
        <NativeTabs.Trigger.Icon sf={{ default: 'leaf', selected: 'leaf.fill' }} md="eco" />
        <NativeTabs.Trigger.Label>Garden</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings" contentStyle={screen}>
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
