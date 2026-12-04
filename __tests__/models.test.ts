import { ALL_KNOWN_MODELS, DEFAULT_MODEL, getModelById, LEGACY_MODELS, MODELS, VOICE_MODELS } from '../src/models';
import { shouldUseOcrForImage, voiceCapabilities } from '../src/services/voice';

describe('model catalog & voice routing', () => {
  it('keeps the compatibility default until the pinned Qwen3.5 2B candidate passes device evaluation', () => {
    expect(DEFAULT_MODEL.id).toBe('minicpm-1b-q4');
    const candidate = getModelById('qwen35-2b');
    expect(candidate.quant).toBe('Q4_K_M');
    expect(candidate.role).toBe('Quality candidate');
    expect(candidate.capabilities).toEqual(['text', 'vision', 'tools', 'documents']);
    expect(candidate.projector?.fileName).toBe('mmproj-Qwen3.5-2B-F16.gguf');
  });

  it('keeps Qwen3.5 0.8B and LFM2.5-VL 1.6B while excluding unsupported LFM3-VL', () => {
    const ids = MODELS.map(m => m.id);
    expect(ids).toEqual(['qwen35-2b', 'qwen35-08b', 'lfm25-vl-16b']);
    expect(ids).not.toContain('lfm3-vl-2b');
    expect(MODELS.every(m => m.sha256.length === 64 && (!m.projector || m.projector.sha256.length === 64))).toBe(true);
  });

  it('keeps legacy lookup intact, including the previous 0.8B quantization', () => {
    const activeIds = new Set(MODELS.map(m => m.id));
    for (const legacy of LEGACY_MODELS) {
      expect(activeIds.has(legacy.id)).toBe(false);
      expect(getModelById(legacy.id).id).toBe(legacy.id);
    }
    expect(ALL_KNOWN_MODELS.length).toBe(MODELS.length + LEGACY_MODELS.length);
    const legacy = getModelById('qwen35-08b-q4-0');
    expect(legacy.fileName).toBe('Qwen3.5-0.8B-Q4_0.gguf');
    expect(legacy.projector?.sha256).toBe(getModelById('qwen35-08b').projector?.sha256);
  });

  it('lists Voice & Audio candidates separately with explicit compatibility gates', () => {
    const voiceIds = VOICE_MODELS.map(v => v.id);
    expect(voiceIds).toEqual(['native-tts', 'whisper-tiny', 'whisper-base', 'lfm25-audio-15b', 'qwen3-tts']);
    const caps = voiceCapabilities();
    expect(typeof caps.sttSupported).toBe('boolean');
    expect(typeof caps.ttsSupported).toBe('boolean');
  });

  it('routes text-heavy image prompts to OCR and visual prompts to vision', () => {
    expect(shouldUseOcrForImage('Read the text on this receipt')).toBe(true);
    expect(shouldUseOcrForImage('Transcribe this scanned page')).toBe(true);
    expect(shouldUseOcrForImage('What species of plant is in this photo?')).toBe(false);
  });
});
