import evaluation from '../scripts/model-evaluation.json';

/**
 * Model catalog — GGUF builds that run on-device via llama.rn / llama.cpp.
 *
 * Default is MiniCPM-1B class (~700MB Q4_K_M), matching the requested
 * first-launch experience. The catalogue also includes lighter and larger options.
 */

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
  recommended?: boolean;
  projector?: Pick<ModelInfo, 'fileName' | 'url' | 'sizeBytes' | 'sha256'>;
}

export const MODELS: ModelInfo[] = [
  {
    id: 'minicpm-1b-q4',
    label: 'MiniCPM 1B · Q4',
    shortLabel: 'MiniCPM 1B',
    fileName: 'minicpm-1b-Q4_K_M.gguf',
    // openbmb MiniCPM5-1B GGUF — Q4_K_M ≈ 657MB. Best quality/size for phones.
    url: 'https://huggingface.co/openbmb/MiniCPM5-1B-GGUF/resolve/5385560dd3e232bcc3577fd9442c332cad2facbd/MiniCPM5-1B-Q4_K_M.gguf',
    sizeBytes: 688065920,
    sha256: '81b64d05a23b17b34c475f42b3e72fbde62d4b92cc34541f7a8031d0752deafa',
    sizeLabel: '656 MB',
    quant: 'Q4_K_M',
    context: 4096,
    description:
      'Default brain. Balanced 1B model — good reasoning for its size, fast on modern phone CPUs.',
    recommended: true,
  },
  {
    id: 'minicpm-1b-q3',
    label: 'MiniCPM 1B · Lite Q3',
    shortLabel: 'MiniCPM Lite',
    fileName: 'minicpm-1b-Q3_K_M.gguf',
    url: 'https://huggingface.co/mradermacher/MiniCPM5-1B-SFT-GGUF/resolve/a93cc36844bbccf104b04597bf195072620665dc/MiniCPM5-1B-SFT.Q3_K_M.gguf',
    sizeBytes: 580982688,
    sha256: '1e1c61647f26e84d063801a8653b02e6964f6ad769217f1dc74bfa346fa2d32a',
    sizeLabel: '~554 MB',
    quant: 'Q3_K_M',
    context: 4096,
    description:
      'Smaller quant fallback for 3–4 GB RAM phones. Slightly less precise, noticeably faster to load.',
  },
  {
    id: 'qwen-05b-q8',
    label: 'Qwen 0.5B · Q8',
    shortLabel: 'Qwen Tiny',
    fileName: 'qwen2.5-0.5b-Q8_0.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q8_0.gguf',
    sizeBytes: 675710816,
    sha256: 'ca59ca7f13d0e15a8cfa77bd17e65d24f6844b554a7b6c12e07a5f89ff76844e',
    sizeLabel: '~644 MB',
    quant: 'Q8_0',
    context: 4096,
    description:
      'Ultra-light emergency fallback. Small parameter count, runs on a wide range of devices, weaker reasoning.',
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
    description: 'Liquid AI’s 1.7B text model for offline chat.',
  },
];

export const DEFAULT_MODEL = MODELS[0];

// Development builds expose only the candidates needed for the phone comparison.
export const AVAILABLE_MODELS: ModelInfo[] = __DEV__ ? [
  ...MODELS, ...evaluation.candidates.filter(candidate => candidate.id.startsWith('qwen35-')).map(candidate => {
    const tiny = candidate.id === 'qwen35-08b';
    const base = `https://huggingface.co/${candidate.repository}/resolve/${candidate.revision}/`;
    const asset = (file: { file: string; bytes: number; sha256: string }) => ({
      fileName: file.file, sizeBytes: file.bytes, sha256: file.sha256, url: base + file.file,
    });
    const label = tiny ? 'Qwen3.5 0.8B' : 'Qwen3.5 2B';
    return {
      ...asset(candidate.text), id: candidate.id, label, shortLabel: label,
      quant: tiny ? 'Q4_0' : 'Q4_K_M', sizeLabel: tiny ? '537 MB' : '1.19 GB', context: evaluation.context,
      description: 'Debug evaluation. iPhone performance is pending.',
      ...(candidate.projector ? { projector: asset(candidate.projector) } : {}),
    };
  }),
] : MODELS;

export function getModelById(id: string): ModelInfo {
  return AVAILABLE_MODELS.find(m => m.id === id) ?? DEFAULT_MODEL;
}
