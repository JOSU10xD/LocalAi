import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { typeScale, useThemedStyles, type Palette } from '../theme';

/** Restrained editorial thinking indicator directly on the canvas. */
export function TypingDots() {
  const { styles } = useThemedStyles(makeStyles);
  return (
    <View style={styles.wrap} accessibilityLabel="Thinking locally">
      <Text style={styles.eyebrow}>Verdant</Text>
      <View style={styles.row}>
        <View style={styles.dots}>
          {[0, 1, 2].map(i => (
            <View key={i} style={[styles.dot, { opacity: 1 - i * 0.28 }]} />
          ))}
        </View>
        <Text style={styles.label}>Thinking on-device…</Text>
      </View>
    </View>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  wrap: { marginHorizontal: 22, paddingTop: 14, paddingBottom: 16 },
  eyebrow: { ...typeScale.eyebrow, color: palette.pine, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dots: { flexDirection: 'row', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.pine },
  label: { fontSize: 14, color: palette.muted },
});
