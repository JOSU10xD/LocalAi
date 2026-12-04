import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useAppearance } from '../theme';
import darkTexture from '../assets/nocturne-atmo-dark.png';
import lightTexture from '../assets/nocturne-atmo-light.png';

/**
 * Static, theme-reactive atmospheric backdrop with reusable lightweight
 * botanical textures. Automatically hides when Atmosphere is disabled.
 */
export function AtmosphericBackground() {
  const { palette, dark, atmosphere } = useAppearance();
  if (!atmosphere) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
      <View
        style={[
          styles.topWash,
          { backgroundColor: palette.moss },
          dark ? styles.topWashDark : styles.topWashLight,
        ]}
      />
      <Image
        source={dark ? darkTexture : lightTexture}
        resizeMode="cover"
        style={[
          StyleSheet.absoluteFill,
          styles.texture,
          { tintColor: dark ? palette.pine : palette.moss },
        ]}
      />
      <View
        style={[
          styles.bottomGlow,
          { backgroundColor: palette.pine },
          dark ? styles.bottomGlowDark : styles.bottomGlowLight,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topWash: {
    position: 'absolute',
    top: -120,
    right: -80,
    width: 320,
    height: 320,
    borderRadius: 160,
  },
  topWashDark: { opacity: 0.14 },
  topWashLight: { opacity: 0.08 },
  texture: {
    width: '100%',
    height: '100%',
  },
  bottomGlow: {
    position: 'absolute',
    bottom: -90,
    left: -40,
    right: -40,
    height: 220,
    borderRadius: 140,
  },
  bottomGlowDark: { opacity: 0.09 },
  bottomGlowLight: { opacity: 0.05 },
});
