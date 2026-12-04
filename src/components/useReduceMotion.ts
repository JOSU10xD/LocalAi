import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

interface MediaQueryListLike {
  matches: boolean;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
}

function webMatchMedia(): MediaQueryListLike | undefined {
  const host = globalThis as { matchMedia?: (query: string) => MediaQueryListLike };
  return typeof host.matchMedia === 'function' ? host.matchMedia('(prefers-reduced-motion: reduce)') : undefined;
}

export function useReduceMotion() {
  const [reduceMotion, setReduceMotion] = useState(() => {
    if (Platform.OS === 'ios') return true;
    if (Platform.OS === 'web') return webMatchMedia()?.matches ?? false;
    return false;
  });

  useEffect(() => {
    if (Platform.OS === 'web') {
      const media = webMatchMedia();
      if (!media) return;
      const update = () => setReduceMotion(media.matches);
      update();
      media.addEventListener?.('change', update);
      return () => media.removeEventListener?.('change', update);
    }
    if (Platform.OS !== 'ios') return;
    let active = true;
    const update = (enabled: boolean) => {
      if (active) setReduceMotion(enabled);
    };
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', update);
    AccessibilityInfo.isReduceMotionEnabled?.()?.then(update).catch(() => {});
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  return reduceMotion;
}
