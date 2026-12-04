import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, NativeModules, Platform, useColorScheme } from 'react-native';
import {
  accessibleAccent, builtInAccents, contrast, defaultAppearance, resolvedAppearance,
  type AppearancePreference, type MaterialMode, type MotionLevel, type ThemeTransitionMode,
} from './services/appearance';
import { useReduceMotion } from './components/useReduceMotion';

/**
 * Nocturne Studio design tokens — deep botanical black & forest-green dark mode
 * paired with a sunlit ivory botanical light mode. Dynamic palettes shift the
 * full visual atmosphere coherently.
 */
export const palette = {
  // Surfaces (Ivory Botanical Light)
  paper: '#F6F3EC',
  paperDeep: '#ECE7DC',
  card: '#FCF9F3',
  cardTint: '#E5E0D3',
  white: '#FFFDF8',

  // Ink
  ink: '#151B16',
  inkSoft: '#2E3730',
  muted: '#586259',
  faint: '#677168',

  // Botanical & Luminous Sage
  pine: '#1E4631',
  pineDeep: '#153424',
  moss: '#33694B',
  sage: '#789E7C',
  mint: '#D6E3D7',
  mintSoft: '#E6EFE6',
  lime: '#DCE8C2',

  // Hairlines & Scrim
  line: '#D4CEC0',
  lineSoft: '#E3DDD0',
  shadow: 'rgba(18, 28, 20, 0.10)',

  // Status
  danger: '#A6422C',
  dangerSoft: '#F6E2DC',
  amber: '#7A5B36',
  amberSoft: '#F5EBD4',
  onAccent: '#F8FAF5',
  scrim: 'rgba(14, 20, 15, 0.42)',
} as const;

export type Palette = { [K in keyof typeof palette]: string };

const night: Palette = {
  // Surfaces (Nocturne Studio — deep botanical black & forest-green)
  paper: '#090E0A',
  paperDeep: '#101711',
  card: '#141E16',
  cardTint: '#1B291E',
  white: '#18241A',

  // Ink (warm crisp ivory & sage-gray)
  ink: '#F2EFE9',
  inkSoft: '#D5DBD2',
  muted: '#9CA69B',
  faint: '#8D978C',

  // Restrained Luminous Sage
  pine: '#C5D9B2',
  pineDeep: '#D7E6C8',
  moss: '#99BA91',
  sage: '#789C76',
  mint: '#223626',
  mintSoft: '#19291D',
  lime: '#243828',

  // Hairlines & Scrim
  line: '#29392C',
  lineSoft: '#1E2C21',
  shadow: '#000000',

  // Status
  danger: '#E39782',
  dangerSoft: '#3B231E',
  amber: '#D0B992',
  amberSoft: '#352D1E',
  onAccent: '#0F1912',
  scrim: 'rgba(4, 7, 5, 0.68)',
};

function blend(a: string, b: string, amount: number) {
  return '#' + [1, 3, 5].map(index => {
    const left = parseInt(a.slice(index, index + 2), 16);
    const right = parseInt(b.slice(index, index + 2), 16);
    return Math.round(left + (right - left) * amount).toString(16).padStart(2, '0');
  }).join('');
}

export function themePalette(preference: AppearancePreference, dark: boolean): Palette {
  const base = dark ? night : palette;
  const isVerdant = preference.palette === 'verdant';
  const raw = preference.palette === 'custom' ? preference.accent ?? builtInAccents.verdant : builtInAccents[preference.palette];

  // Shift full canvas atmosphere subtly when custom / non-verdant palette is chosen
  const paper = isVerdant ? base.paper : blend(dark ? '#0A0C0E' : '#F6F5F2', raw, dark ? 0.08 : 0.04);
  const paperDeep = isVerdant ? base.paperDeep : blend(dark ? '#111417' : '#ECEAE4', raw, dark ? 0.11 : 0.06);
  const card = isVerdant ? base.card : blend(dark ? '#15191D' : '#FCFBF8', raw, dark ? 0.12 : 0.05);
  const cardTint = isVerdant ? base.cardTint : blend(dark ? '#1C2227' : '#E5E3DC', raw, dark ? 0.16 : 0.08);
  const white = isVerdant ? base.white : blend(dark ? '#181D22' : '#FFFDF9', raw, dark ? 0.13 : 0.04);
  const line = isVerdant ? base.line : blend(dark ? '#282F36' : '#D3D0C8', raw, dark ? 0.20 : 0.14);
  const lineSoft = isVerdant ? base.lineSoft : blend(dark ? '#1E2429' : '#E2DFD7', raw, dark ? 0.16 : 0.10);

  const tint = isVerdant ? base.mintSoft : blend(paper, raw, dark ? 0.22 : 0.10);
  const backgrounds = [paper, card, cardTint, white, tint];
  const primaryRaw = isVerdant && dark ? base.pine : raw;
  const accent = accessibleAccent(primaryRaw, backgrounds, dark);
  const onAccent = contrast(accent, '#F8FAF5') >= 4.5 ? '#F8FAF5' : '#0F1912';
  const secondaryRaw = preference.secondary ?? (isVerdant ? base.moss : raw);
  const moss = accessibleAccent(secondaryRaw, backgrounds, dark);

  return {
    ...base,
    paper,
    paperDeep,
    card,
    cardTint,
    white,
    line,
    lineSoft,
    pine: accent,
    pineDeep: isVerdant ? base.pineDeep : accent,
    moss,
    sage: isVerdant ? base.sage : blend(raw, dark ? '#A8B8C0' : '#788890', 0.32),
    mintSoft: tint,
    mint: isVerdant ? base.mint : blend(tint, accent, 0.14),
    onAccent,
    muted: accessibleAccent(base.muted, backgrounds, dark),
    faint: accessibleAccent(base.faint, backgrounds, dark),
    amber: accessibleAccent(base.amber, backgrounds, dark),
  };
}

export interface WaveOrigin {
  x: number;
  y: number;
}

interface ThemeContextValue {
  preference: AppearancePreference;
  palette: Palette;
  dark: boolean;
  material: MaterialMode;
  motion: MotionLevel;
  haptics: boolean;
  transition: ThemeTransitionMode;
  atmosphere: boolean;
  reduceTransparency: boolean;
  apply: (value: AppearancePreference, origin?: WaveOrigin) => void;
}

const AppearanceContext = createContext<ThemeContextValue>({
  preference: defaultAppearance,
  palette: themePalette(defaultAppearance, false),
  dark: false,
  material: 'glass',
  motion: 'subtle',
  haptics: true,
  transition: 'wave',
  atmosphere: true,
  reduceTransparency: false,
  apply: () => {},
});

interface WebViewTransition {
  skipTransition?: () => void;
  finished?: Promise<void>;
}

interface WebDocLike {
  documentElement?: {
    style?: { setProperty: (name: string, value: string) => void };
    dataset?: Record<string, string>;
  };
  startViewTransition?: (cb: () => void) => WebViewTransition;
}

function useReduceTransparency() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const host = globalThis as { matchMedia?: (q: string) => { matches: boolean; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void } };
      const media = typeof host.matchMedia === 'function' ? host.matchMedia('(prefers-reduced-transparency: reduce)') : undefined;
      if (!media) return;
      const update = () => setReduced(media.matches);
      update();
      media.addEventListener?.('change', update);
      return () => media.removeEventListener?.('change', update);
    }
    if (Platform.OS !== 'ios') return;
    let active = true;
    const update = (enabled: boolean) => { if (active) setReduced(enabled); };
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', update);
    AccessibilityInfo.isReduceTransparencyEnabled().then(update).catch(() => {});
    return () => { active = false; sub.remove(); };
  }, []);
  return reduced;
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const systemReduceMotion = useReduceMotion();
  const reduceTransparency = useReduceTransparency();
  const [preference, setPreference] = useState(defaultAppearance);
  const activeWebTransition = useRef<WebViewTransition | null>(null);
  const waveSequence = useRef(0);

  const resolved = resolvedAppearance(preference);
  const effectiveMotion: MotionLevel = systemReduceMotion ? 'off' : resolved.motion;
  const effectiveMaterial: MaterialMode = reduceTransparency ? 'solid' : resolved.material;
  const effectiveTransition: ThemeTransitionMode =
    systemReduceMotion || effectiveMotion === 'off' ? 'instant' : resolved.transition;

  const apply = useCallback((value: AppearancePreference, origin?: WaveOrigin) => {
    const nextResolved = resolvedAppearance(value);
    const nextTransition: ThemeTransitionMode =
      systemReduceMotion || nextResolved.motion === 'off' ? 'instant' : nextResolved.transition;
    const seq = ++waveSequence.current;

    if (nextTransition === 'instant' || !origin) {
      activeWebTransition.current?.skipTransition?.();
      activeWebTransition.current = null;
      setPreference(value);
      return;
    }

    if (Platform.OS === 'web') {
      const host = globalThis as { document?: WebDocLike; innerWidth?: number; innerHeight?: number };
      const doc = host.document;
      if (doc?.startViewTransition) {
        activeWebTransition.current?.skipTransition?.();
        const w = host.innerWidth ?? 420;
        const h = host.innerHeight ?? 880;
        const x = origin.x >= 0 ? origin.x : w / 2;
        const y = origin.y >= 0 ? origin.y : h / 2;
        const r = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 24;
        doc.documentElement?.style?.setProperty('--wave-x', `${Math.round(x)}px`);
        doc.documentElement?.style?.setProperty('--wave-y', `${Math.round(y)}px`);
        doc.documentElement?.style?.setProperty('--wave-r', `${Math.round(r)}px`);
        if (doc.documentElement?.dataset) {
          doc.documentElement.dataset.themeTransition = nextTransition;
        }
        try {
          const transition = doc.startViewTransition(() => {
            setPreference(value);
          });
          activeWebTransition.current = transition;
          transition.finished?.finally(() => {
            if (activeWebTransition.current === transition) activeWebTransition.current = null;
          });
          return;
        } catch {
          setPreference(value);
          return;
        }
      }
      setPreference(value);
      return;
    }

    if ((Platform.OS === 'ios' || Platform.OS === 'android') && nextTransition === 'wave') {
      const media = (NativeModules as {
        VerdantMedia?: {
          prepareThemeWave?: () => Promise<boolean>;
          runThemeWave?: (x: number, y: number, durationMs: number) => Promise<boolean>;
        };
      }).VerdantMedia;
      if (media?.prepareThemeWave && media?.runThemeWave) {
        media.prepareThemeWave().then(prepared => {
          if (seq !== waveSequence.current) return;
          setPreference(value);
          if (prepared) {
            requestAnimationFrame(() => {
              if (seq === waveSequence.current) {
                media.runThemeWave?.(origin.x, origin.y, 400).catch(() => {});
              }
            });
          }
        }).catch(() => {
          if (seq === waveSequence.current) setPreference(value);
        });
        return;
      }
    }

    setPreference(value);
  }, [systemReduceMotion]);

  const dark = preference.mode === 'dark' || (preference.mode === 'system' && system === 'dark');
  const value = useMemo<ThemeContextValue>(() => ({
    preference,
    apply,
    dark,
    material: effectiveMaterial,
    motion: effectiveMotion,
    haptics: resolved.haptics,
    transition: effectiveTransition,
    atmosphere: resolved.atmosphere,
    reduceTransparency,
    palette: themePalette(preference, dark),
  }), [
    apply, dark, effectiveMaterial, effectiveMotion, effectiveTransition,
    preference, reduceTransparency, resolved.atmosphere, resolved.haptics,
  ]);

  return createElement(AppearanceContext.Provider, { value }, children);
}

export function useAppearance() { return useContext(AppearanceContext); }

export function useThemedStyles<T>(make: (colors: Palette) => T) {
  const { palette: colors } = useAppearance();
  return { palette: colors, styles: useMemo(() => make(colors), [colors, make]) };
}

export const radius = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  sheet: 28,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const fontDisplay = Platform.select({
  web: "'New York', 'Iowan Old Style', Georgia, serif",
  default: 'Georgia',
});
export const fontBody = 'System';
export const fontMono = Platform.select({
  ios: 'Menlo',
  web: "ui-monospace, 'SF Mono', Menlo, monospace",
  default: 'monospace',
});

export const typeScale = {
  display: { fontFamily: fontDisplay, fontSize: 34, lineHeight: 40, letterSpacing: -0.7 },
  sheetTitle: { fontFamily: fontDisplay, fontSize: 25, lineHeight: 31, letterSpacing: -0.45 },
  wordmark: { fontFamily: fontDisplay, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  heading: { fontSize: 17.5, lineHeight: 23, fontWeight: '600' as const, letterSpacing: -0.2 },
  eyebrow: { fontSize: 11, lineHeight: 14, fontWeight: '600' as const, letterSpacing: 1.5, textTransform: 'uppercase' as const },
  body: { fontSize: 16, lineHeight: 24 },
  meta: { fontSize: 13.5, lineHeight: 19, fontVariant: ['tabular-nums'] as const },
  micro: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] as const },
};

export const theme = {
  colors: palette,
  radius,
  spacing,
  fontDisplay,
  fontBody,
  fontMono,
  typeScale,
};

export type Theme = typeof theme;
