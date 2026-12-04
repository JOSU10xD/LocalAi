import React, { type ReactNode } from 'react';
import { Platform, StyleSheet, UIManager, View, requireNativeComponent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import type { MaterialMode } from '../services/appearance';
import { useAppearance } from '../theme';

interface NativeGlassProps extends ViewProps {
  material: MaterialMode;
  isDark: boolean;
  cornerRadius: number;
  fallbackColor: string;
  glassTint?: string;
  interactive?: boolean;
  grouped?: boolean;
}

const hasNativeGlass = Platform.OS === 'ios' && !!UIManager.getViewManagerConfig?.('VerdantGlassView');
const NativeGlass = hasNativeGlass ? requireNativeComponent<NativeGlassProps>('VerdantGlassView') : null;

export function rgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export type SurfaceTone = 'card' | 'paper' | 'content';

export function resolveSurfaceOpacity(effective: MaterialMode, dark: boolean, tone: SurfaceTone): number {
  if (effective === 'solid') return 1;
  if (tone === 'content') return dark ? 0.94 : 0.96;
  if (effective === 'frosted') return dark ? 0.72 : 0.76;
  return dark ? 0.44 : 0.48;
}

/**
 * Adaptive material container supporting Solid, Frosted, and Liquid Glass
 * while avoiding stacked blurs, respecting Reduce Transparency, and keeping
 * content surfaces readable.
 */
export function FolioSurface({
  children,
  style,
  borderRadius = 20,
  tone = 'card',
  interactive = false,
  grouped = false,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  borderRadius?: number;
  tone?: SurfaceTone;
  interactive?: boolean;
  grouped?: boolean;
}) {
  const { palette, dark, material, reduceTransparency } = useAppearance();
  const baseHex = tone === 'content' || tone === 'card' ? palette.card : palette.paper;
  const effective: MaterialMode = reduceTransparency ? 'solid' : material;
  const alpha = resolveSurfaceOpacity(effective, dark, tone);

  const webGlassStyle: ViewStyle | undefined = Platform.OS === 'web'
    ? effective === 'solid'
      ? ({
        backgroundColor: baseHex,
        borderColor: palette.line,
        boxShadow: dark
          ? '0 2px 10px rgba(0,0,0,0.28)'
          : '0 2px 8px rgba(18,28,20,0.06)',
      } as unknown as ViewStyle)
      : effective === 'frosted'
        ? ({
          backgroundColor: rgba(baseHex, alpha),
          backdropFilter: 'blur(14px) saturate(125%)',
          WebkitBackdropFilter: 'blur(14px) saturate(125%)',
          borderColor: rgba(palette.line, 0.85),
          boxShadow: dark
            ? 'inset 0 1px 0 rgba(255,255,255,0.06), 0 6px 18px rgba(0,0,0,0.24)'
            : 'inset 0 1px 0 rgba(255,255,255,0.55), 0 6px 18px rgba(18,28,20,0.08)',
        } as unknown as ViewStyle)
        : ({
          backgroundColor: rgba(baseHex, alpha),
          backdropFilter: 'blur(24px) saturate(190%) brightness(1.06)',
          WebkitBackdropFilter: 'blur(24px) saturate(190%) brightness(1.06)',
          borderColor: dark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.72)',
          boxShadow: dark
            ? `inset 0 1px 0 rgba(255,255,255,0.24), inset 0 -1px 0 rgba(255,255,255,0.06), 0 10px 28px rgba(0,0,0,0.36), 0 0 0 0.5px ${rgba(palette.pine, 0.14)}`
            : `inset 0 1px 0 rgba(255,255,255,0.92), inset 0 -1px 0 rgba(255,255,255,0.28), 0 10px 26px rgba(18,28,20,0.12), 0 0 0 0.5px ${rgba(palette.pine, 0.10)}`,
        } as unknown as ViewStyle)
    : undefined;

  const nativeFallbackColor = effective === 'solid'
    ? baseHex
    : rgba(baseHex, alpha);

  const nativeGlassBorder = effective === 'glass'
    ? {
      borderTopColor: dark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.76)',
      borderColor: dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.48)',
    }
    : undefined;

  return (
    <View
      // @ts-expect-error web-only className for interactive specular hover highlight
      className={Platform.OS === 'web' && effective === 'glass' && interactive ? 'verdant-glass-interactive' : undefined}
      style={[
        styles.clip,
        {
          borderRadius,
          backgroundColor: Platform.OS === 'web'
            ? undefined
            : NativeGlass && effective !== 'solid'
              ? 'transparent'
              : nativeFallbackColor,
        },
        nativeGlassBorder,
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
          glassTint={palette.pine}
          interactive={interactive}
          grouped={grouped}
        />
      )}
      {effective === 'glass' && Platform.OS !== 'web' && (
        <View
          pointerEvents="none"
          style={[
            styles.specularRim,
            { backgroundColor: dark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.72)' },
          ]}
        />
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  specularRim: {
    position: 'absolute',
    top: 0,
    left: 12,
    right: 12,
    height: StyleSheet.hairlineWidth,
    zIndex: 1,
  },
});
