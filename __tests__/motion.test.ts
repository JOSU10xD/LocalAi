import { MOTION_TIMING, resolveMotion } from '../src/components/motion';
import { shouldUseOcrForImage } from '../src/services/voice';

describe('shared motion system & interaction contracts', () => {
  it('defines coherent timing constants within requested bounds', () => {
    expect(MOTION_TIMING.pressMs).toBeGreaterThanOrEqual(80);
    expect(MOTION_TIMING.pressMs).toBeLessThanOrEqual(120);
    expect(MOTION_TIMING.menuEnterMs).toBeGreaterThanOrEqual(180);
    expect(MOTION_TIMING.menuEnterMs).toBeLessThanOrEqual(240);
    expect(MOTION_TIMING.navMs).toBeGreaterThanOrEqual(220);
    expect(MOTION_TIMING.navMs).toBeLessThanOrEqual(300);
    expect(MOTION_TIMING.navFullMs).toBeGreaterThanOrEqual(220);
    expect(MOTION_TIMING.navFullMs).toBeLessThanOrEqual(300);
  });

  it('honors system Reduce Motion over subtle and full preferences', () => {
    expect(resolveMotion(true, 'full')).toBe('off');
    expect(resolveMotion(true, 'subtle')).toBe('off');
    expect(resolveMotion(true, 'off')).toBe('off');
    expect(resolveMotion(false, 'subtle')).toBe('subtle');
    expect(resolveMotion(false, 'full')).toBe('full');
    expect(resolveMotion(false, 'off')).toBe('off');
  });

  it('keeps OCR vs multimodal routing deterministic across prompt edits', () => {
    expect(shouldUseOcrForImage('Scan this receipt')).toBe(true);
    expect(shouldUseOcrForImage('Describe the scene lighting')).toBe(false);
  });
});
