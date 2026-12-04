import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fontDisplay, typeScale, useThemedStyles, type Palette } from '../theme';
import { VerdantMark } from './VerdantMark';

export function EmptyState() {
  const { styles } = useThemedStyles(makeStyles);
  return (
    <View style={styles.block}>
      <View style={styles.markWrap}>
        <VerdantMark size={26} badge />
      </View>
      <Text style={styles.eyebrow}>Private · Offline</Text>
      <Text accessibilityRole="header" style={styles.title}>Start a conversation</Text>
      <Text style={styles.detail}>
        Ask a question, work through notes, or plan your day—everything runs locally on this device.
      </Text>
    </View>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  block: { paddingHorizontal: 24, paddingTop: 44, paddingBottom: 24, maxWidth: 480 },
  markWrap: { marginBottom: 16, alignSelf: 'flex-start' },
  eyebrow: { ...typeScale.eyebrow, color: color.muted, marginBottom: 6 },
  title: { color: color.ink, fontSize: 27, lineHeight: 33, fontFamily: fontDisplay, letterSpacing: -0.5 },
  detail: { color: color.muted, fontSize: 15.5, lineHeight: 23, marginTop: 10 },
});
