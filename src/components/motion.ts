import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, NativeModules, Platform } from 'react-native';
import type { MotionLevel } from '../services/appearance';
import { useAppearance } from '../theme';

export const folioEase = Easing.bezier(0.22, 1, 0.36, 1);

export const MOTION_TIMING = {
  pressMs: 95,
  menuEnterMs: 200,
  menuExitMs: 165,
  navMs: 240,
  navFullMs: 280,
  staggerStepMs: 22,
} as const;

export function resolveMotion(reduceMotion: boolean, level: MotionLevel): MotionLevel {
  return reduceMotion ? 'off' : level;
}

export function useEffectiveMotion(reduceMotion: boolean): MotionLevel {
  const { motion } = useAppearance();
  return resolveMotion(reduceMotion, motion);
}

/** Smooth native-driven settle transition respecting Motion preference (Off / Subtle / Full). */
export function useFolioSettle(reduceMotion: boolean, key: string, visible = true) {
  const effective = useEffectiveMotion(reduceMotion);
  const opacity = useRef(new Animated.Value(1)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (effective === 'off' || !visible) {
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }
    const duration = effective === 'full' ? MOTION_TIMING.navFullMs : MOTION_TIMING.navMs;
    const offset = effective === 'full' ? 8 : 4;
    opacity.setValue(0.76);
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

/** Interruptible popover enter/exit animation (scale + translateY + opacity) with clean unmount. */
export function usePopoverTransition(open: boolean, reduceMotion: boolean) {
  const effective = useEffectiveMotion(reduceMotion);
  const [mounted, setMounted] = useState(open);
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current;

  useEffect(() => {
    if (open) {
      setMounted(true);
      if (effective === 'off') {
        progress.setValue(1);
        return;
      }
      const anim = Animated.spring(progress, {
        toValue: 1,
        speed: effective === 'full' ? 24 : 30,
        bounciness: effective === 'full' ? 5 : 2,
        useNativeDriver: true,
      });
      anim.start();
      return () => anim.stop();
    }
    if (!mounted) return;
    if (effective === 'off') {
      progress.setValue(0);
      setMounted(false);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: MOTION_TIMING.menuExitMs,
      easing: folioEase,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setMounted(false);
    });
    return () => anim.stop();
  }, [effective, mounted, open, progress]);

  const opacity = progress;
  const scale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [effective === 'full' ? 0.92 : 0.95, 1],
  });
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [effective === 'full' ? 12 : 8, 0],
  });

  return { mounted, progress, opacity, scale, translateY };
}

/** Restrained item stagger inside contextual menus using native-driven opacity + translateY. */
export function useStaggeredItem(visible: boolean, index: number, reduceMotion: boolean) {
  const effective = useEffectiveMotion(reduceMotion);
  const opacity = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const translateY = useRef(new Animated.Value(visible ? 0 : 6)).current;

  useEffect(() => {
    if (effective === 'off') {
      opacity.setValue(visible ? 1 : 0);
      translateY.setValue(0);
      return;
    }
    if (!visible) {
      opacity.setValue(0);
      translateY.setValue(4);
      return;
    }
    const delay = Math.min(index, 6) * (effective === 'full' ? MOTION_TIMING.staggerStepMs : 14);
    const duration = effective === 'full' ? MOTION_TIMING.menuEnterMs : 160;
    opacity.setValue(0);
    translateY.setValue(effective === 'full' ? 7 : 4);
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        delay,
        easing: folioEase,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration,
        delay,
        easing: folioEase,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [effective, index, opacity, translateY, visible]);

  return { opacity, translateY };
}

/** Tactile scale feedback using native driver when Motion is Subtle or Full. */
export function usePressScale(reduceMotion: boolean) {
  const effective = useEffectiveMotion(reduceMotion);
  const scale = useRef(new Animated.Value(1)).current;

  const onPressIn = useCallback(() => {
    if (effective === 'off') return;
    Animated.timing(scale, {
      toValue: effective === 'full' ? 0.968 : 0.984,
      duration: MOTION_TIMING.pressMs,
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
