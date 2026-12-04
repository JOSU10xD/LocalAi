import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PERSONAS, type PersonaMode } from '../agent/personas';
import { useThemedStyles, type Palette } from '../theme';
import { FolioIcon } from './FolioIcon';
import { useTactile } from './motion';

const modes: PersonaMode[] = ['general', 'study', 'code', 'write'];

export function PersonaChips({ active, onPick }: { active: PersonaMode; onPick: (mode: PersonaMode) => void }) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const tactile = useTactile();
  return (
    <View style={styles.list}>
      {modes.map(mode => {
        const selected = mode === active;
        return (
          <Pressable
            key={mode}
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
        );
      })}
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
