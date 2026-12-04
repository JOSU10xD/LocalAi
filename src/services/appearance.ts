import { getPreference, setPreference } from './chatStore';
import { transaction, type Database } from './database';

export type AppearanceMode = 'system' | 'light' | 'dark';
export type PaletteName = 'verdant' | 'ocean' | 'plum' | 'clay' | 'custom';
export type MaterialMode = 'solid' | 'frosted' | 'glass';
export type MotionLevel = 'off' | 'subtle' | 'full';
export type ThemeTransitionMode = 'instant' | 'fade' | 'wave';

export interface AppearancePreference {
  mode: AppearanceMode;
  palette: PaletteName;
  accent?: string;
  secondary?: string;
  material?: MaterialMode;
  motion?: MotionLevel;
  haptics?: boolean;
  transition?: ThemeTransitionMode;
  atmosphere?: boolean;
}

export const defaultAppearance: AppearancePreference = { mode: 'system', palette: 'verdant' };
export const builtInAccents = { verdant: '#1E4631', ocean: '#1D5E8C', plum: '#6E4270', clay: '#964E38' } as const;

export function resolvedAppearance(preference: AppearancePreference) {
  return {
    ...preference,
    material: preference.material ?? ('glass' as MaterialMode),
    motion: preference.motion ?? ('subtle' as MotionLevel),
    haptics: preference.haptics ?? true,
    transition: preference.transition ?? ('wave' as ThemeTransitionMode),
    atmosphere: preference.atmosphere ?? true,
  };
}

export function normalizeAppearance(value: unknown): AppearancePreference {
  if (typeof value !== 'object' || !value) return { ...defaultAppearance };
  const raw = value as Partial<AppearancePreference>;
  const nextMode: AppearanceMode = raw.mode === 'light' || raw.mode === 'dark' ? raw.mode : 'system';
  const extras: Partial<AppearancePreference> = {
    ...(raw.material === 'solid' || raw.material === 'frosted' || raw.material === 'glass' ? { material: raw.material } : {}),
    ...(raw.motion === 'off' || raw.motion === 'subtle' || raw.motion === 'full' ? { motion: raw.motion } : {}),
    ...(typeof raw.haptics === 'boolean' ? { haptics: raw.haptics } : {}),
    ...(raw.transition === 'instant' || raw.transition === 'fade' || raw.transition === 'wave' ? { transition: raw.transition } : {}),
    ...(typeof raw.atmosphere === 'boolean' ? { atmosphere: raw.atmosphere } : {}),
  };

  if (raw.palette === 'custom' && typeof raw.accent === 'string' && /^#[0-9a-f]{6}$/i.test(raw.accent)) {
    return {
      mode: nextMode,
      palette: 'custom',
      accent: raw.accent.toUpperCase(),
      ...(typeof raw.secondary === 'string' && /^#[0-9a-f]{6}$/i.test(raw.secondary)
        ? { secondary: raw.secondary.toUpperCase() }
        : {}),
      ...extras,
    };
  }
  const palette: PaletteName = raw.palette === 'ocean' || raw.palette === 'plum' || raw.palette === 'clay' ? raw.palette : 'verdant';
  return { mode: nextMode, palette, ...extras };
}

export function savedAppearance(db: Database, key = 'appearance'): AppearancePreference {
  try { return normalizeAppearance(JSON.parse(getPreference(db, key) ?? 'null')); }
  catch { return { ...defaultAppearance }; }
}

export function changeAppearance(db: Database, value: AppearancePreference) {
  return transaction(db, () => {
    const previous = savedAppearance(db);
    const next = normalizeAppearance(value);
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      setPreference(db, 'appearanceUndo', JSON.stringify(previous));
      setPreference(db, 'appearance', JSON.stringify(next));
    }
    return next;
  });
}

export function undoAppearance(db: Database) {
  return transaction(db, () => {
    const next = savedAppearance(db, 'appearanceUndo');
    if (!getPreference(db, 'appearanceUndo')) return savedAppearance(db);
    setPreference(db, 'appearance', JSON.stringify(next));
    db.execute("DELETE FROM preferences WHERE key = 'appearanceUndo'");
    return next;
  });
}

const namedAccents: Record<string, string> = {
  red: '#B3343D', orange: '#A95017', yellow: '#A57E12', green: '#26714D', teal: '#137876',
  cyan: '#177E89', blue: '#296AAB', purple: '#7754A2', pink: '#AD4976', black: '#191C1B', white: '#FFFFFF',
};

export function chatThemeColor(input: string) {
  const match = /^\s*(?:set|change|make)\s+(?:my |the )?(?:chat )?(?:(primary|secondary)\s+)?(?:accent(?: colou?r)?|colou?r)\s+(?:to\s+)?(#[a-f0-9]{6}|[a-z]+)\s*[.!]?\s*$/i.exec(input);
  if (!match) return null;
  const name = match[2].toLowerCase();
  const color = name.startsWith('#') ? name.toUpperCase()
    : Object.prototype.hasOwnProperty.call(namedAccents, name) ? namedAccents[name] : '';
  return { color, secondary: match[1]?.toLowerCase() === 'secondary' };
}

export function chatAccent(input: string) { return chatThemeColor(input)?.color ?? null; }

export function contrast(a: string, b: string) {
  const luminance = (value: string) => [1, 3, 5].map(index => {
    const channel = parseInt(value.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

export function accessibleAccent(accent: string, backgrounds: string[], dark: boolean) {
  const neutral = dark ? 255 : 0;
  let result = accent;
  for (let step = 0; step <= 100; step++) {
    result = '#' + [1, 3, 5].map(index => {
      const channel = parseInt(accent.slice(index, index + 2), 16);
      return Math.round(channel + (neutral - channel) * step / 100).toString(16).padStart(2, '0');
    }).join('');
    if (backgrounds.every(background => contrast(result, background) >= 4.5)) break;
  }
  return result;
}
