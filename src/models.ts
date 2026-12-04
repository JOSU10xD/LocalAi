/**
 * Model catalog — verified GGUF builds compatible with llama.rn 0.12.9 (llama.cpp 6c8dcaa).
 *
 * Quality candidate: Qwen3.5 2B Q4_K_M + matching F16 vision projector.
 * Lightweight: Qwen3.5 0.8B Q4_K_M + matching Q8_0 vision projector.
 * Vision specialist: LFM2.5-VL 1.6B Q4_K_M (lfm2 architecture supported in llama.rn 0.12.9).
 * Retired legacy models (MiniCPM / Qwen 0.5B) are preserved in LEGACY_MODELS so existing
 * user downloads remain usable and are never deleted automatically.
 */

export type ModelCapability = 'text' | 'vision' | 'tools' | 'documents';
export type ModelRole = 'Quality candidate' | 'Lightweight' | 'Vision specialist' | 'Default' | 'Legacy';

export interface ModelInfo {
  id: string;
  label: string;
  shortLabel: string;
  fileName: string;
  /** Full HTTPS URL to the .gguf on Hugging Face */
  url: string;
  sizeBytes: number;
  sha256: string;
  sizeLabel: string;
  quant: string;
  context: number;
  description: string;
  role: ModelRole;
  capabilities: ModelCapability[];
  license: string;
  minRamMb?: number;
  recommended?: boolean;
  legacy?: boolean;
  projector?: Pick<ModelInfo, 'fileName' | 'url' | 'sizeBytes' | 'sha256'> & { sizeLabel?: string };
}

export interface VoiceModelInfo {
  id: string;
  label: string;
  kind: 'stt' | 'tts' | 'speech';
  sizeLabel: string;
  license: string;
  description: string;
  gateReason?: string;
  asset?: Pick<ModelInfo, 'fileName' | 'url' | 'sizeBytes' | 'sha256'>;
}

export const MODELS: ModelInfo[] = [
  {
    id: 'qwen35-2b',
    label: 'Qwen3.5 2B · Q4_K_M',
    shortLabel: 'Qwen3.5 2B',
    fileName: 'Qwen3.5-2B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf',
    sizeBytes: 1280835840,
    sha256: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223',
    sizeLabel: '1.19 GB',
    quant: 'Q4_K_M',
    context: 4096,
    role: 'Quality candidate',
    capabilities: ['text', 'vision', 'tools', 'documents'],
    license: 'Apache-2.0',
    minRamMb: 6144,
    description:
      'Quality-first chat and document option with an optional vision add-on.',
    projector: {
      fileName: 'mmproj-Qwen3.5-2B-F16.gguf',
      url: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/mmproj-F16.gguf',
      sizeBytes: 668227264,
      sha256: '7035e9cb8d7c6a9681d07eef9a364783e86ea4cd73faab2eabb4f43a101830c7',
      sizeLabel: '637 MB',
    },
  },
  {
    id: 'qwen35-08b',
    label: 'Qwen3.5 0.8B · Q4_K_M',
    shortLabel: 'Qwen3.5 0.8B',
    fileName: 'Qwen3.5-0.8B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf',
    sizeBytes: 532517120,
    sha256: 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517',
    sizeLabel: '508 MB',
    quant: 'Q4_K_M',
    context: 4096,
    role: 'Lightweight',
    capabilities: ['text', 'vision', 'tools', 'documents'],
    license: 'Apache-2.0',
    minRamMb: 2048,
    description:
      'Fast lightweight option for 3–4 GB RAM devices, with a compact 111 MB vision add-on.',
    projector: {
      fileName: 'mmproj-Qwen3.5-0.8B-Q8_0.gguf',
      url: 'https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/resolve/1c0b5292de5ccd62235595d1557c0d70d46c3d9d/mmproj-Qwen3.5-0.8B-Q8_0.gguf',
      sizeBytes: 115923616,
      sha256: '6c956be1be0cedf25f0c0452c0ec3d084608a5207ffca064f28ced88ace4d84d',
      sizeLabel: '111 MB',
    },
  },
  {
    id: 'lfm25-vl-16b',
    label: 'LFM2.5-VL 1.6B · Q4_K_M',
    shortLabel: 'LFM2.5-VL 1.6B',
    fileName: 'LFM2.5-VL-1.6B-Q4_K_M.gguf',
    url: 'https://huggingface.co/LiquidAI/LFM2.5-VL-1.6B-GGUF/resolve/36fc16bc95133424921bcc3da009e83b2f23ffb5/LFM2.5-VL-1.6B-Q4_K_M.gguf',
    sizeBytes: 730896256,
    sha256: 'aefc3c97c9eb30d9c0dd6af4c38250f5f5106b57c8cf92de7914c7d0a9c94da2',
    sizeLabel: '697 MB',
    quant: 'Q4_K_M',
    context: 4096,
    role: 'Vision specialist',
    capabilities: ['text', 'vision', 'documents'],
    license: 'LFM-1.0',
    minRamMb: 3072,
    description:
      'Compact LiquidAI vision-language specialist (lfm2). Lower text size than Qwen3.5 2B.',
    projector: {
      fileName: 'mmproj-LFM2.5-VL-1.6b-Q8_0.gguf',
      url: 'https://huggingface.co/LiquidAI/LFM2.5-VL-1.6B-GGUF/resolve/36fc16bc95133424921bcc3da009e83b2f23ffb5/mmproj-LFM2.5-VL-1.6b-Q8_0.gguf',
      sizeBytes: 583109888,
      sha256: '2ce89e610c56f3198ece2b86cf61743a08b9307279c89125eb2412ebb908689d',
      sizeLabel: '556 MB',
    },
  },
];

export const LEGACY_MODELS: ModelInfo[] = [
  {
    id: 'minicpm-1b-q4',
    label: 'MiniCPM 1B · Q4_K_M',
    shortLabel: 'MiniCPM 1B',
    fileName: 'minicpm-1b-Q4_K_M.gguf',
    url: 'https://huggingface.co/openbmb/MiniCPM5-1B-GGUF/resolve/5385560dd3e232bcc3577fd9442c332cad2facbd/MiniCPM5-1B-Q4_K_M.gguf',
    sizeBytes: 688065920,
    sha256: '81b64d05a23b17b34c475f42b3e72fbde62d4b92cc34541f7a8031d0752deafa',
    sizeLabel: '656 MB',
    quant: 'Q4_K_M',
    context: 4096,
    role: 'Default',
    capabilities: ['text', 'tools', 'documents'],
    license: 'Apache-2.0',
    description: 'Default for compatibility and existing downloads. Supports text, tools and local document questions.',
  },
  {
    id: 'minicpm-1b-q3',
    label: 'MiniCPM 1B · Lite Q3 (Legacy)',
    shortLabel: 'MiniCPM Lite',
    fileName: 'minicpm-1b-Q3_K_M.gguf',
    url: 'https://huggingface.co/mradermacher/MiniCPM5-1B-SFT-GGUF/resolve/a93cc36844bbccf104b04597bf195072620665dc/MiniCPM5-1B-SFT.Q3_K_M.gguf',
    sizeBytes: 580982688,
    sha256: '1e1c61647f26e84d063801a8653b02e6964f6ad769217f1dc74bfa346fa2d32a',
    sizeLabel: '554 MB',
    quant: 'Q3_K_M',
    context: 4096,
    role: 'Legacy',
    capabilities: ['text', 'tools', 'documents'],
    license: 'Apache-2.0',
    legacy: true,
    description: 'Retired 3-bit quant preserved for existing downloads.',
  },
  {
    id: 'qwen-05b-q8',
    label: 'Qwen 0.5B · Q8 (Legacy)',
    shortLabel: 'Qwen Tiny',
    fileName: 'qwen2.5-0.5b-Q8_0.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q8_0.gguf',
    sizeBytes: 675710816,
    sha256: 'ca59ca7f13d0e15a8cfa77bd17e65d24f6844b554a7b6c12e07a5f89ff76844e',
    sizeLabel: '644 MB',
    quant: 'Q8_0',
    context: 4096,
    role: 'Legacy',
    capabilities: ['text', 'tools', 'documents'],
    license: 'Apache-2.0',
    legacy: true,
    description: 'Retired fallback preserved for existing downloads.',
  },
  {
    ...MODELS[1],
    id: 'qwen35-08b-q4-0',
    label: 'Qwen3.5 0.8B · Q4_0 (Legacy)',
    fileName: 'Qwen3.5-0.8B-Q4_0.gguf',
    url: 'https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/resolve/1c0b5292de5ccd62235595d1557c0d70d46c3d9d/Qwen3.5-0.8B-Q4_0.gguf',
    sizeBytes: 563036064,
    sha256: '57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf',
    sizeLabel: '537 MB',
    quant: 'Q4_0',
    role: 'Legacy',
    legacy: true,
    description: 'Earlier evaluation quantization preserved for existing downloads.',
  },
  {
    id: 'lfm3-1.7b-q4',
    label: 'LFM3-1.7B · Q4',
    shortLabel: 'LFM3-1.7B',
    fileName: 'LFM3-1.7B-Q4_K_M.gguf',
    url: 'https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/cd0c74c575b5c416f3011b5b4c298077f26ca8c2/LFM3-1.7B-Q4_K_M.gguf',
    sizeBytes: 1099627808,
    sha256: '3793e1e6e2266919d6e015287221b41100175a98eddaba92e111aed3b05c93c4',
    sizeLabel: '1.10 GB',
    quant: 'Q4_K_M',
    context: 4096,
    role: 'Legacy',
    capabilities: ['text', 'tools', 'documents'],
    license: 'LFM-1.0',
    legacy: true,
    description: 'Liquid AI’s 1.7B text model for offline chat.',
  },
];

export const VOICE_MODELS: VoiceModelInfo[] = [
  {
    id: 'native-tts',
    label: 'Native Offline Speech Playback',
    kind: 'tts',
    sizeLabel: 'Built-in OS',
    license: 'OS Built-in',
    description: 'Reads assistant replies aloud using system speech synthesis without network calls.',
  },
  {
    id: 'whisper-tiny',
    label: 'Whisper Tiny (Multilingual)',
    kind: 'stt',
    sizeLabel: '74 MB',
    asset: {
      fileName: 'ggml-tiny.bin',
      sizeBytes: 77691713,
      sha256: 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21',
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.bin',
    },
    license: 'MIT',
    description: 'Fast offline speech-to-text transcription.',
  },
  {
    id: 'whisper-base',
    label: 'Whisper Base (Multilingual)',
    kind: 'stt',
    sizeLabel: '141 MB',
    asset: {
      fileName: 'ggml-base.bin',
      sizeBytes: 147951465,
      sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base.bin',
    },
    license: 'MIT',
    description: 'Higher-accuracy offline speech-to-text transcription.',
  },
  {
    id: 'lfm25-audio-15b',
    label: 'LFM2.5-Audio 1.5B · Q4_0',
    kind: 'speech',
    sizeLabel: '~1.02 GB',
    license: 'LFM-1.0',
    description: 'Evaluation candidate for end-to-end audio input/output with vocoder.',
    gateReason: 'Evaluation · Audio capture & vocoder playback not yet linked.',
  },
  {
    id: 'qwen3-tts',
    label: 'Qwen3-TTS',
    kind: 'tts',
    sizeLabel: 'Pending GGUF',
    license: 'Apache-2.0',
    description: 'Evaluation candidate for neural offline speech synthesis.',
    gateReason: 'Evaluation · Compatibility-gated (not supported by llama.rn 0.12.9).',
  },
];

export const DEFAULT_MODEL = LEGACY_MODELS[0];
export const ALL_KNOWN_MODELS: ModelInfo[] = [...MODELS, ...LEGACY_MODELS];

export function hasSharedProjector(model: ModelInfo) {
  return Boolean(model.projector && ALL_KNOWN_MODELS.some(other => other.id !== model.id
    && other.projector?.fileName === model.projector?.fileName));
}

export function getModelById(id: string): ModelInfo {
  return ALL_KNOWN_MODELS.find(m => m.id === id) ?? DEFAULT_MODEL;
}
