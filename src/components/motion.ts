import { useCallback, useEffect, useRef } from 'react';
import { Animated, Easing, NativeModules, Platform } from 'react-native';
import type { MotionLevel } from '../services/appearance';
import { useAppearance } from '../theme';

export const folioEase = Easing.bezier(0.22, 1, 0.36, 1);

function resolveMotion(reduceMotion: boolean, level: MotionLevel): MotionLevel {
  return reduceMotion ? 'off' : level;
}

/** Smooth native-driven settle transition respecting Motion preference (Off / Subtle / Full). */
export function useFolioSettle(reduceMotion: boolean, key: string, visible = true) {
  const { motion } = useAppearance();
  const effective = resolveMotion(reduceMotion, motion);
  const opacity = useRef(new Animated.Value(1)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (effective === 'off' || !visible) {
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }
    const duration = effective === 'full' ? 220 : 150;
    const offset = effective === 'full' ? 6 : 3;
    opacity.setValue(0.8);
    translateY.setValue(offset);
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        easing: folioEase,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration,
        easing: folioEase,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [effective, key, opacity, translateY, visible]);

  return { opacity, translateY };
}

/** Tactile scale feedback using native driver when Motion is Subtle or Full. */
export function usePressScale(reduceMotion: boolean) {
  const { motion } = useAppearance();
  const effective = resolveMotion(reduceMotion, motion);
  const scale = useRef(new Animated.Value(1)).current;

  const onPressIn = useCallback(() => {
    if (effective === 'off') return;
    Animated.timing(scale, {
      toValue: effective === 'full' ? 0.976 : 0.988,
      duration: 85,
      easing: folioEase,
      useNativeDriver: true,
    }).start();
  }, [effective, scale]);

  const onPressOut = useCallback(() => {
    if (effective === 'off') {
      scale.setValue(1);
      return;
    }
    Animated.spring(scale, {
      toValue: 1,
      speed: effective === 'full' ? 24 : 32,
      bounciness: effective === 'full' ? 5 : 2,
      useNativeDriver: true,
    }).start();
  }, [effective, scale]);

  return { scale, onPressIn, onPressOut };
}

/** Restrained tactile haptic on iOS and Android respecting user Haptics preference. */
export function triggerTactileSelection(enabled = true, kind: 'selection' | 'light' | 'medium' = 'selection') {
  if (!enabled || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;
  try {
    const media = (NativeModules as { VerdantMedia?: { triggerHaptic?: (mode: string) => void } }).VerdantMedia;
    media?.triggerHaptic?.(kind);
  } catch {
    // Optional native haptic bridge
  }
}

export function useTactile() {
  const { haptics } = useAppearance();
  return useCallback((kind: 'selection' | 'light' | 'medium' = 'selection') => {
    triggerTactileSelection(haptics, kind);
  }, [haptics]);
}
