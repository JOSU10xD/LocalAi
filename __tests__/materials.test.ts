import { resolveSurfaceOpacity, rgba } from '../src/components/FolioSurface';

describe('material rendering & readability differentiation', () => {
  it('differentiates solid, frosted, and glass translucency distinctly', () => {
    expect(resolveSurfaceOpacity('solid', true, 'card')).toBe(1);
    expect(resolveSurfaceOpacity('solid', false, 'card')).toBe(1);

    const frostedDark = resolveSurfaceOpacity('frosted', true, 'card');
    const glassDark = resolveSurfaceOpacity('glass', true, 'card');
    expect(frostedDark).toBeGreaterThan(glassDark);
    expect(frostedDark - glassDark).toBeGreaterThanOrEqual(0.2);

    const frostedLight = resolveSurfaceOpacity('frosted', false, 'card');
    const glassLight = resolveSurfaceOpacity('glass', false, 'card');
    expect(frostedLight).toBeGreaterThan(glassLight);
    expect(frostedLight - glassLight).toBeGreaterThanOrEqual(0.2);
  });

  it('keeps content reading surfaces predominantly opaque in all modes', () => {
    expect(resolveSurfaceOpacity('glass', true, 'content')).toBeGreaterThanOrEqual(0.9);
    expect(resolveSurfaceOpacity('glass', false, 'content')).toBeGreaterThanOrEqual(0.9);
    expect(resolveSurfaceOpacity('frosted', true, 'content')).toBeGreaterThanOrEqual(0.9);
  });

  it('formats rgba colors safely', () => {
    expect(rgba('#141E16', 0.44)).toBe('rgba(20, 30, 22, 0.44)');
    expect(rgba('#invalid', 0.5)).toBe('#invalid');
  });
});
