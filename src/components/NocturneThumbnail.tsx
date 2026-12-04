import React, { createElement } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { radius, useAppearance } from '../theme';

/**
 * Lightweight deterministic organic thumbnail for Library materials and Chat citations,
 * matching Nocturne Studio's botanical & topographic material previews without heavy assets.
 */
export function NocturneThumbnail({ seed, size = 44 }: { seed: string; size?: number }) {
  const { palette, dark } = useAppearance();
  const variant = Math.abs(seed.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7)) % 3;
  const bg = dark ? palette.cardTint : palette.mintSoft;
  const stroke = dark ? palette.pine : palette.moss;
  const accent = palette.sage;

  if (Platform.OS === 'web') {
    const content = variant === 0
      ? [
        createElement('path', { key: 'a', d: 'M8 38 C16 24, 28 16, 40 8', stroke, strokeWidth: 2, fill: 'none' }),
        createElement('path', { key: 'b', d: 'M14 40 C20 26, 26 20, 42 18', stroke: accent, strokeWidth: 1.5, fill: 'none' }),
        createElement('circle', { key: 'c', cx: 28, cy: 18, r: 2.2, fill: stroke }),
      ]
      : variant === 1
        ? [
          createElement('path', { key: 'a', d: 'M4 34 Q16 20 28 28 T44 22 L44 44 L4 44 Z', fill: accent, opacity: 0.35 }),
          createElement('path', { key: 'b', d: 'M4 38 Q18 28 30 33 T44 29', stroke, strokeWidth: 1.8, fill: 'none' }),
        ]
        : [
          createElement('path', { key: 'a', d: 'M6 16 Q22 8 38 18', stroke: accent, strokeWidth: 1.4, fill: 'none' }),
          createElement('path', { key: 'b', d: 'M6 25 Q22 17 38 27', stroke, strokeWidth: 1.6, fill: 'none' }),
          createElement('path', { key: 'c', d: 'M6 34 Q22 26 38 36', stroke: accent, strokeWidth: 1.4, fill: 'none' }),
        ];

    return (
      <View style={[styles.box, { width: size, height: size, backgroundColor: bg, borderColor: palette.line }]} accessible={false}>
        {createElement('svg', { width: size, height: size, viewBox: '0 0 44 44', style: { display: 'block' } }, ...content)}
      </View>
    );
  }

  return (
    <View style={[styles.box, { width: size, height: size, backgroundColor: bg, borderColor: palette.line }]} accessible={false}>
      <View style={[styles.ridge, { backgroundColor: accent, opacity: 0.38 }]} />
      <View style={[styles.leafLine, { backgroundColor: stroke }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ridge: {
    position: 'absolute',
    bottom: -6,
    left: -4,
    right: -4,
    height: 20,
    borderRadius: 12,
  },
  leafLine: {
    width: 24,
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: '-32deg' }],
  },
});
