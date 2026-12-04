import { resolveGlassTint, resolveSurfaceOpacity, rgba } from '../src/components/FolioSurface';
import { builtInAccents, contrast, defaultAppearance } from '../src/services/appearance';
import { themePalette } from '../src/theme';

describe('material rendering & readability differentiation', () => {
  it('differentiates solid, frosted, and glass translucency distinctly', () => {
    expect(resolveSurfaceOpacity('solid', true, 'card')).toBe(1);
    expect(resolveSurfaceOpacity('solid', false, 'card')).toBe(1);

    const frostedDark = resolveSurfaceOpacity('frosted', true, 'card');
    const glassDark = resolveSurfaceOpacity('glass', true, 'card');
    expect(frostedDark).toBeGreaterThan(glassDark);
    expect(frostedDark - glassDark).toBeGreaterThanOrEqual(0.3);

    const frostedLight = resolveSurfaceOpacity('frosted', false, 'card');
    const glassLight = resolveSurfaceOpacity('glass', false, 'card');
    expect(frostedLight).toBeGreaterThan(glassLight);
    expect(frostedLight - glassLight).toBeGreaterThanOrEqual(0.3);
  });

  it('keeps content reading surfaces predominantly opaque in all modes', () => {
    expect(resolveSurfaceOpacity('glass', true, 'content')).toBeGreaterThanOrEqual(0.9);
    expect(resolveSurfaceOpacity('glass', false, 'content')).toBeGreaterThanOrEqual(0.9);
    expect(resolveSurfaceOpacity('frosted', true, 'content')).toBeGreaterThanOrEqual(0.9);
  });

  it('maintains WCAG AA >= 4.5:1 contrast for primary and muted foregrounds in Light & Dark', () => {
    for (const dark of [false, true]) {
      const p = themePalette(defaultAppearance, dark);
      expect(contrast(p.ink, p.card)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.muted, p.card)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.faint, p.card)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.ink, p.paper)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('increases backdrop density for overlay menus, sheets, and drawers while staying translucent', () => {
    for (const dark of [false, true]) {
      const glassSubtle = resolveSurfaceOpacity('glass', dark, 'card', 'subtle');
      const glassOverlay = resolveSurfaceOpacity('glass', dark, 'card', 'overlay');
      expect(glassOverlay).toBeGreaterThan(glassSubtle);
      expect(glassOverlay).toBeLessThan(1);

      const frostedSubtle = resolveSurfaceOpacity('frosted', dark, 'paper', 'subtle');
      const frostedOverlay = resolveSurfaceOpacity('frosted', dark, 'paper', 'overlay');
      expect(frostedOverlay).toBeGreaterThan(frostedSubtle);
      expect(frostedOverlay).toBeLessThan(1);
    }
  });

  it('keeps subtle native glass untinted and uses theme-aware surface tint only for overlays', () => {
    const light = themePalette(defaultAppearance, false);
    const dark = themePalette(defaultAppearance, true);
    expect(resolveGlassTint('card', 'subtle', light.card)).toBeUndefined();
    expect(resolveGlassTint('card', 'subtle', dark.card)).toBeUndefined();
    expect(resolveGlassTint('paper', 'overlay', light.paper)).toBe(light.paper);
    expect(resolveGlassTint('paper', 'overlay', dark.paper)).toBe(dark.paper);
  });

  it('maintains WCAG AA >= 4.5:1 contrast across custom and built-in palettes in Light & Dark', () => {
    for (const paletteName of Object.keys(builtInAccents) as Array<keyof typeof builtInAccents>) {
      for (const dark of [false, true]) {
        const p = themePalette({ ...defaultAppearance, palette: paletteName }, dark);
        expect(contrast(p.ink, p.card)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.muted, p.card)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.faint, p.card)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('formats rgba colors safely', () => {
    expect(rgba('#141E16', 0.44)).toBe('rgba(20, 30, 22, 0.44)');
    expect(rgba('#invalid', 0.5)).toBe('#invalid');
  });
});
