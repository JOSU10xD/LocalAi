import React, { createElement } from 'react';
import { Platform, StyleSheet, UIManager, View, requireNativeComponent, type ViewProps } from 'react-native';
import { useAppearance, useThemedStyles, type Palette } from '../theme';

interface NativeMarkProps extends ViewProps {
  primaryColor: string;
  secondaryColor: string;
}

const hasNativeMark =
  (Platform.OS === 'ios' || Platform.OS === 'android') &&
  !!UIManager.getViewManagerConfig?.('VerdantMarkView');
const NativeMark = hasNativeMark ? requireNativeComponent<NativeMarkProps>('VerdantMarkView') : null;

const LEFT_PATH = 'M21 30 C31 41 41 56 49 73 C48.5 57 42 41 29 25 C24 27 22 28.5 21 30 Z';
const RIGHT_PATH = 'M51.5 65 C56 48 67 34 80 26 C76 43 67 57 53.5 70 C52 68 51.6 66.5 51.5 65 Z';

/**
 * Nocturne Botanical V-Mark — poised twin botanical blades forming an open folio V.
 */
export function VerdantMark({ size = 28, badge = false }: { size?: number; badge?: boolean }) {
  const { dark } = useAppearance();
  const { palette, styles } = useThemedStyles(makeStyles);

  const primary = badge ? '#F4F1EA' : palette.ink;
  const secondary = badge ? '#B8D4A8' : dark ? palette.pine : palette.moss;

  const mark = Platform.OS === 'web' ? (
    createElement(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 100 100',
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block', flexShrink: 0 },
      },
      createElement('path', { d: LEFT_PATH, fill: primary }),
      createElement('path', { d: RIGHT_PATH, fill: secondary }),
    )
  ) : NativeMark ? (
    <NativeMark style={{ width: size, height: size }} primaryColor={primary} secondaryColor={secondary} />
  ) : (
    <View style={[styles.fallback, { width: size, height: size }]} accessible={false}>
      <View style={[styles.wingLeft, { backgroundColor: primary, width: size * 0.22, height: size * 0.54 }]} />
      <View style={[styles.wingRight, { backgroundColor: secondary, width: size * 0.2, height: size * 0.48 }]} />
    </View>
  );

  if (!badge) return mark;

  const boxSize = Math.round(size * 1.48);
  return (
    <View
      style={[
        styles.badge,
        {
          width: boxSize,
          height: boxSize,
          borderRadius: Math.round(boxSize * 0.26),
        },
      ]}
      accessible={false}>
      {mark}
    </View>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  badge: {
    backgroundColor: '#0D140E',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallback: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  wingLeft: {
    borderRadius: 99,
    transform: [{ rotate: '-22deg' }],
  },
  wingRight: {
    borderRadius: 99,
    transform: [{ rotate: '22deg' }],
  },
});
