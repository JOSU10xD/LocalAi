import React from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { PERSONAS, type PersonaMode } from '../agent/personas';
import { useThemedStyles, type Palette } from '../theme';
import { FolioIcon } from './FolioIcon';
import { usePressScale, useTactile } from './motion';
import { useReduceMotion } from './useReduceMotion';

const modes: PersonaMode[] = ['general', 'study', 'code', 'write'];

function PersonaOption({ mode, selected, reduceMotion, onPick }: {
  mode: PersonaMode;
  selected: boolean;
  reduceMotion: boolean;
  onPick: (mode: PersonaMode) => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const tactile = useTactile();
  const { scale, onPressIn, onPressOut } = usePressScale(reduceMotion);
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onPress={() => {
          if (!selected) tactile('selection');
          onPick(mode);
        }}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <View style={styles.description}>
          <Text style={[styles.label, selected && styles.labelActive]}>{PERSONAS[mode].label}</Text>
          <Text style={styles.detail}>{PERSONAS[mode].tagline}</Text>
        </View>
        <View style={styles.indicator} accessible={false}>
          {selected && <FolioIcon name="check" size={16} color={palette.pine} weight="semibold" />}
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function PersonaChips({ active, onPick }: { active: PersonaMode; onPick: (mode: PersonaMode) => void }) {
  const { styles } = useThemedStyles(makeStyles);
  const reduceMotion = useReduceMotion();
  return (
    <View style={styles.list}>
      {modes.map(mode => (
        <PersonaOption key={mode} mode={mode} selected={mode === active} reduceMotion={reduceMotion} onPick={onPick} />
      ))}
    </View>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  list: { marginTop: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: color.lineSoft,
    paddingVertical: 10,
  },
  pressed: { backgroundColor: color.cardTint },
  description: { flex: 1 },
  label: { color: color.ink, fontSize: 16, fontWeight: '600' },
  labelActive: { color: color.pine },
  detail: { color: color.muted, fontSize: 13.5, marginTop: 2 },
  indicator: { width: 28, alignItems: 'flex-end', justifyContent: 'center' },
});
