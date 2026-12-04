import React, { type ReactNode } from 'react';
import { Platform, StyleSheet, UIManager, View, requireNativeComponent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { useAppearance } from '../theme';

interface NativeGlassProps extends ViewProps {
  material: 'solid' | 'frosted' | 'glass';
  isDark: boolean;
  cornerRadius: number;
  fallbackColor: string;
}

const hasNativeGlass = Platform.OS === 'ios' && !!UIManager.getViewManagerConfig?.('VerdantGlassView');
const NativeGlass = hasNativeGlass ? requireNativeComponent<NativeGlassProps>('VerdantGlassView') : null;

function rgba(hex: string, alpha: number) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Adaptive material container supporting Solid, Frosted, and Liquid Glass
 * while avoiding stacked blurs and preserving readable contrast.
 */
export function FolioSurface({ children, style, borderRadius = 20, tone = 'card' }: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  borderRadius?: number;
  tone?: 'card' | 'paper';
}) {
  const { palette, dark, material, reduceTransparency } = useAppearance();
  const baseHex = tone === 'paper' ? palette.paper : palette.card;
  const effective = reduceTransparency ? 'solid' : material;

  const webGlassStyle = Platform.OS === 'web' && effective !== 'solid'
    ? ({
      backgroundColor: rgba(baseHex, effective === 'glass' ? (dark ? 0.74 : 0.76) : (dark ? 0.88 : 0.90)),
      backdropFilter: effective === 'glass' ? 'blur(20px) saturate(165%)' : 'blur(12px)',
      WebkitBackdropFilter: effective === 'glass' ? 'blur(20px) saturate(165%)' : 'blur(12px)',
      boxShadow: effective === 'glass'
        ? (dark ? 'inset 0 1px 0 rgba(255,255,255,0.09)' : 'inset 0 1px 0 rgba(255,255,255,0.72)')
        : undefined,
    } as unknown as ViewStyle)
    : undefined;

  const nativeFallbackColor = effective === 'solid'
    ? baseHex
    : rgba(baseHex, effective === 'glass' ? (dark ? 0.62 : 0.68) : (dark ? 0.84 : 0.86));

  return (
    <View
      style={[
        styles.clip,
        {
          borderRadius,
          backgroundColor: Platform.OS === 'web' && effective !== 'solid'
            ? undefined
            : NativeGlass && effective !== 'solid'
              ? 'transparent'
              : nativeFallbackColor,
        },
        webGlassStyle,
        style,
      ]}>
      {NativeGlass && effective !== 'solid' && (
        <NativeGlass
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          material={effective}
          isDark={dark}
          cornerRadius={borderRadius}
          fallbackColor={baseHex}
        />
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
});
