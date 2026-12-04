import {
  contrast, chatAccent, defaultAppearance, normalizeAppearance, resolvedAppearance, savedAppearance,
  type AppearancePreference,
} from '../src/services/appearance';
import { CommandRegistry } from '../src/services/commands';
import { initializeDatabase, type Database, type SqlRow } from '../src/services/database';
import { themePalette } from '../src/theme';

it.each([false, true])('corrects secondary control contrast independently (dark=%s)', dark => {
  const colors = themePalette({ mode: 'system', palette: 'custom', accent: '#155B57', secondary: '#FAEACA' }, dark);
  expect(colors.pine).not.toBe(colors.moss);
  expect(contrast(colors.moss, colors.paper)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.moss, colors.card)).toBeGreaterThanOrEqual(4.5);
});

it.each([false, true])('keeps primary text and controls readable (dark=%s)', dark => {
  const palettes: AppearancePreference[] = [
    defaultAppearance, { mode: 'system', palette: 'ocean' }, { mode: 'system', palette: 'plum' },
    { mode: 'system', palette: 'clay' }, { mode: 'system', palette: 'custom', accent: '#FFFFFF' },
    { mode: 'system', palette: 'custom', accent: '#000000' }, { mode: 'system', palette: 'custom', accent: '#FCDF15' },
  ];
  for (const preference of palettes) {
    const p = themePalette(preference, dark);
    expect(contrast(p.onAccent, p.pine)).toBeGreaterThanOrEqual(4.5);
    for (const foreground of [p.ink, p.inkSoft, p.muted, p.faint, p.pine, p.amber]) {
      for (const background of [p.paper, p.card, p.white, p.mintSoft]) {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

it('persists the selected mode, supports chat accents and Undo, and resets to the Verdant defaults', () => {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const sqlite = new DatabaseSync(':memory:');
  const db: Database = { execute: (sql, parameters = []) => sqlite.prepare(sql).all(...parameters) as SqlRow[] };
  try {
    initializeDatabase(db);
    const commands = new CommandRegistry(db);
    const manual = { kind: 'manual' } as const;
    const chat = { kind: 'chat', sessionId: 'fixture' } as const;
    const base = { mode: 'dark', palette: 'ocean' } as const;
    expect(savedAppearance(db)).toEqual(defaultAppearance);
    expect(commands.execute({ command: 'theme.set', value: base }, manual)).toMatchObject({ value: base });
    expect(chatAccent('Change my accent to teal.')).toBe('#137876');
    expect(chatAccent('Tell me about a blue accent')).toBeNull();
    const request = { command: 'theme.accent', color: chatAccent('Set my chat accent to #FfAA99')! } as const;
    expect(commands.execute(request, { kind: 'model', sessionId: 'fixture' }).status).toBe('error');
    expect(commands.execute(request, chat).status).toBe('result');
    expect(savedAppearance(db)).toEqual({ mode: 'dark', palette: 'custom', accent: '#FFAA99' });
    expect(new CommandRegistry(db).execute({ command: 'theme.undo' }, chat)).toMatchObject({ value: base });
    expect(commands.execute({ command: 'theme.reset' }, manual)).toMatchObject({ value: defaultAppearance });
    expect(savedAppearance(db)).toEqual(defaultAppearance);
  } finally { sqlite.close(); }
});

it('defaults motion to subtle, material to glass, atmosphere to true and shifts full canvas dynamically', () => {
  expect(resolvedAppearance(defaultAppearance)).toEqual({
    mode: 'system',
    palette: 'verdant',
    material: 'glass',
    motion: 'subtle',
    haptics: true,
    transition: 'wave',
    atmosphere: true,
  });
  expect(normalizeAppearance({
    mode: 'dark',
    palette: 'verdant',
    material: 'glass',
    motion: 'full',
    haptics: false,
    transition: 'fade',
    atmosphere: false,
  })).toEqual({
    mode: 'dark',
    palette: 'verdant',
    material: 'glass',
    motion: 'full',
    haptics: false,
    transition: 'fade',
    atmosphere: false,
  });

  const nocturne = themePalette(defaultAppearance, true);
  const cyanDark = themePalette({ mode: 'dark', palette: 'custom', accent: '#177E89', secondary: '#296AAB' }, true);
  expect(cyanDark.paper).not.toBe(nocturne.paper);
  expect(cyanDark.card).not.toBe(nocturne.card);
  expect(contrast(cyanDark.ink, cyanDark.paper)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(cyanDark.pine, cyanDark.card)).toBeGreaterThanOrEqual(4.5);

  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const sqlite = new DatabaseSync(':memory:');
  const db: Database = { execute: (sql, parameters = []) => sqlite.prepare(sql).all(...parameters) as SqlRow[] };
  try {
    initializeDatabase(db);
    const commands = new CommandRegistry(db);
    const next: AppearancePreference = {
      mode: 'dark',
      palette: 'ocean',
      material: 'glass',
      motion: 'off',
      haptics: false,
      transition: 'wave',
      atmosphere: false,
    };
    expect(commands.execute({ command: 'theme.set', value: next }, { kind: 'manual' })).toMatchObject({ value: next });
    expect(savedAppearance(db)).toEqual(next);
  } finally { sqlite.close(); }
});
