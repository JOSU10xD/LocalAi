import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type GestureResponderEvent } from 'react-native';
import type { CommandRegistry, CommandResult } from '../services/commands';
import {
  builtInAccents, resolvedAppearance, type AppearanceMode, type AppearancePreference,
  type MaterialMode, type MotionLevel, type ThemeTransitionMode,
} from '../services/appearance';
import { mediaModule } from '../services/nativeDocuments';
import { radius, themePalette, typeScale, useAppearance, useThemedStyles, type Palette, type WaveOrigin } from '../theme';
import { useTactile } from './motion';
import { ModelSheet } from './ModelSheet';

const manual = { kind: 'manual' } as const;
const modes: Array<[AppearanceMode, string]> = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
const materials: Array<[MaterialMode, string]> = [['solid', 'Solid'], ['frosted', 'Frosted'], ['glass', 'Glass']];
const transitions: Array<[ThemeTransitionMode, string]> = [['instant', 'Instant'], ['fade', 'Fade'], ['wave', 'Wave']];
const motions: Array<[MotionLevel, string]> = [['off', 'Off'], ['subtle', 'Subtle'], ['full', 'Full']];
const palettes = Object.keys(builtInAccents) as Array<keyof typeof builtInAccents>;

function eventOrigin(event?: GestureResponderEvent): WaveOrigin | undefined {
  const ne = event?.nativeEvent as { pageX?: number; pageY?: number } | undefined;
  return typeof ne?.pageX === 'number' && typeof ne?.pageY === 'number' ? { x: ne.pageX, y: ne.pageY } : undefined;
}

export function AppearanceSheet({ commands, onClose, inline }: { commands: CommandRegistry; onClose: () => void; inline?: boolean }) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const { preference, apply, reduceTransparency } = useAppearance();
  const resolved = resolvedAppearance(preference);
  const tactile = useTactile();
  const [sample, setSample] = useState<{ accent: string; secondary?: string }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const commit = (result: CommandResult<AppearancePreference>, origin?: WaveOrigin) => {
    if (result.status === 'result') {
      apply(result.value, origin);
      setMessage('');
      return true;
    }
    setMessage(result.status === 'needs confirmation' ? 'Review the accent before applying it.' : result.message);
    return false;
  };

  const set = (value: AppearancePreference, event?: GestureResponderEvent) => {
    tactile('selection');
    return commit(commands.execute({ command: 'theme.set', value }, manual), eventOrigin(event));
  };

  const selectPhoto = async () => {
    setBusy(true);
    setMessage('');
    try {
      const picked = await mediaModule().samplePhoto();
      const next = typeof picked === 'string' ? { accent: picked } : picked;
      if (next && /^#[a-f0-9]{6}$/i.test(next.accent)) setSample(next);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not sample this photo.');
    } finally { setBusy(false); }
  };

  const segmented = <T extends string>(
    title: string,
    items: Array<[T, string]>,
    current: T,
    onPick: (val: T, event: GestureResponderEvent) => void,
  ) => (
    <>
      <Text accessibilityRole="header" style={styles.eyebrow}>{title}</Text>
      <View style={styles.segmented}>
        {items.map(([val, label]) => {
          const selected = current === val;
          return (
            <Pressable
              key={val}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={event => onPick(val, event)}
              style={({ pressed }) => [styles.segment, selected && styles.segmentActive, pressed && styles.pressed]}>
              <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );

  const action = (label: string, onPress: (e: GestureResponderEvent) => void) => (
    <Pressable key={label} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.textAction, pressed && styles.pressed]}>
      <Text style={styles.textActionLabel}>{label}</Text>
    </Pressable>
  );

  const content = (
    <>
      {segmented('Display', modes, preference.mode, (mode, e) => set({ ...preference, mode }, e))}

      <Text accessibilityRole="header" style={styles.eyebrow}>Palette</Text>
      <View style={styles.swatchRow}>
        {palettes.map(name => {
          const selected = preference.palette === name;
          const label = name[0].toUpperCase() + name.slice(1);
          return (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={e => set({ ...preference, palette: name, accent: undefined, secondary: undefined }, e)}
              style={styles.swatchItem}>
              <View style={[styles.swatchRing, selected && { borderColor: builtInAccents[name] }]}>
                <View style={[styles.swatchDot, { backgroundColor: builtInAccents[name] }]} />
              </View>
              <Text style={[styles.swatchLabel, selected && styles.swatchLabelActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {segmented('Material', materials, resolved.material, (material, e) => set({ ...preference, material }, e))}
      {reduceTransparency && (
        <Text style={styles.hint}>System Reduce Transparency is active; surfaces remain Solid.</Text>
      )}

      {segmented('Theme Transition', transitions, resolved.transition, (transition, e) => set({ ...preference, transition }, e))}
      {segmented('Motion', motions, resolved.motion, (motion, e) => set({ ...preference, motion }, e))}

      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Atmospheric background"
        accessibilityState={{ checked: resolved.atmosphere }}
        onPress={e => set({ ...preference, atmosphere: !resolved.atmosphere }, e)}
        style={styles.switchRow}>
        <Text style={styles.switchLabel}>Atmospheric background</Text>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Switch value={resolved.atmosphere} trackColor={{ true: palette.pine }} />
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Haptic feedback"
        accessibilityState={{ checked: resolved.haptics }}
        onPress={e => set({ ...preference, haptics: !resolved.haptics }, e)}
        style={styles.switchRow}>
        <Text style={styles.switchLabel}>Haptic feedback</Text>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Switch value={resolved.haptics} trackColor={{ true: palette.pine }} />
        </View>
      </Pressable>

      <View style={styles.actionsBlock}>
        {action(busy ? 'Reading photo…' : 'Sample a photo', () => { if (!busy) selectPhoto(); })}
        {sample && (
          <View style={styles.sampleWrap}>
            <View style={styles.sampleGrid}>
              {modes.slice(1).map(([mode, label]) => {
                const colors = themePalette({ mode, palette: 'custom', ...sample }, mode === 'dark');
                return (
                  <View key={mode} style={[styles.sampleCard, { backgroundColor: colors.paper, borderColor: colors.line }]}>
                    <Text style={[styles.sampleLabel, { color: colors.ink }]}>{label}</Text>
                    <Text style={[styles.sampleBadge, { color: colors.onAccent, backgroundColor: colors.pine }]}>Primary</Text>
                    {!!sample.secondary && <Text style={[styles.sampleSecondary, { color: colors.moss }]}>Secondary</Text>}
                  </View>
                );
              })}
            </View>
            <View style={styles.sampleActions}>
              {action('Apply photo palette', e => {
                if (set({ ...preference, palette: 'custom', ...sample }, e)) setSample(undefined);
              })}
              {action('Discard preview', () => setSample(undefined))}
            </View>
          </View>
        )}
        {action('Undo appearance change', e => commit(commands.execute({ command: 'theme.undo' }, manual), eventOrigin(e)))}
        {action('Reset to System and Verdant', e => commit(commands.execute({ command: 'theme.reset' }, manual), eventOrigin(e)))}
      </View>

      {!!message && <Text accessibilityLiveRegion="polite" style={styles.error}>{message}</Text>}
    </>
  );

  return inline ? content : <ModelSheet open title="Appearance" onClose={onClose}>{content}</ModelSheet>;
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  eyebrow: { ...typeScale.eyebrow, color: palette.muted, marginTop: 14, marginBottom: 8 },
  segmented: {
    flexDirection: 'row',
    backgroundColor: palette.paperDeep,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: 8,
  },
  segment: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
  },
  segmentText: { color: palette.muted, fontSize: 14, fontWeight: '500' },
  segmentTextActive: { color: palette.ink, fontWeight: '600' },

  hint: { color: palette.muted, fontSize: 12.5, marginBottom: 6 },

  swatchRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  swatchItem: { flex: 1, alignItems: 'center', minHeight: 66, justifyContent: 'center', gap: 6 },
  swatchRing: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: { width: 32, height: 32, borderRadius: 16 },
  swatchLabel: { color: palette.muted, fontSize: 12.5, fontWeight: '500' },
  swatchLabelActive: { color: palette.ink, fontWeight: '700' },

  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 50,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
  },
  switchLabel: { color: palette.ink, fontSize: 15.5, fontWeight: '500' },

  actionsBlock: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.lineSoft, marginTop: 4 },
  textAction: {
    minHeight: 46,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
  },
  textActionLabel: { color: palette.pine, fontSize: 15, fontWeight: '600' },
  pressed: { backgroundColor: palette.cardTint },

  sampleWrap: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.lineSoft },
  sampleGrid: { flexDirection: 'row', gap: 10 },
  sampleCard: { flex: 1, padding: 12, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  sampleLabel: { fontSize: 14, fontWeight: '600' },
  sampleBadge: { paddingHorizontal: 10, paddingVertical: 6, fontSize: 13, fontWeight: '600', borderRadius: radius.xs, marginTop: 8, overflow: 'hidden' },
  sampleSecondary: { fontSize: 13, fontWeight: '600', marginTop: 6 },
  sampleActions: { marginTop: 6 },
  error: { color: palette.danger, marginTop: 10, fontSize: 14 },
});
