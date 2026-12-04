import type { LlamaContext } from 'llama.rn';
import type { Engine, EngineCompletionParams } from '../agent/orchestrator';
import { visibleReply } from './replyText';

function native(): typeof import('llama.rn') {
  return require('llama.rn');
}

export interface LoadOptions {
  modelPath: string;
  nCtx?: number;
  nGpuLayers?: number;
}

export interface LocalVisionInput {
  projectorPath: string;
  imagePath: string;
}

function thinkingOptions(context: LlamaContext) {
  const metadata = context.model?.metadata as Record<string, unknown> | undefined;
  const template = metadata?.['tokenizer.chat_template'];
  return typeof template === 'string' && template.includes('enable_thinking')
    ? { enable_thinking: false, reasoning_format: 'auto' as const }
    : {};
}

class LlamaEngine {
  private context: LlamaContext | null = null;
  private loadedPath: string | null = null;
  private loadedContextSize = 0;
  private transition: Promise<void> | null = null;
  private generation: ReturnType<Engine['completion']> | null = null;
  private stopping: Promise<void> | null = null;
  private stopRequested = false;
  private stoppedAfterFirstToken = false;
  private clearing: Promise<void> | null = null;
  private projectorPath: string | null = null;

  load(opts: LoadOptions): Promise<void> {
    return this.enqueue(async () => {
      const nCtx = opts.nCtx ?? 4096;
      if (this.context && this.loadedPath === opts.modelPath && this.loadedContextSize === nCtx) return;
      await this.releaseContext();
      this.context = await native().initLlama({
        model: opts.modelPath,
        n_ctx: nCtx,
        // The locked binding disables Metal and sets CPU-only parameters on iOS simulators.
        n_gpu_layers: opts.nGpuLayers ?? 1,
        embedding: false,
      });
      this.loadedPath = opts.modelPath;
      this.loadedContextSize = nCtx;
    });
  }

  async completion(
    params: EngineCompletionParams,
    onToken: Parameters<Engine['completion']>[1],
  ): ReturnType<Engine['completion']> {
    return this.runCompletion(params, onToken);
  }

  async completeVision(
    params: EngineCompletionParams,
    image: LocalVisionInput,
    onToken: Parameters<Engine['completion']>[1],
  ): ReturnType<Engine['completion']> {
    if (![image.projectorPath, image.imagePath].every(path => /^(?:file:\/\/)?\//.test(path))) {
      throw new Error('Vision requires local app-owned files.');
    }
    return this.runCompletion(params, onToken, image);
  }

  private runCompletion(params: EngineCompletionParams, onToken: Parameters<Engine['completion']>[1],
    image?: LocalVisionInput): ReturnType<Engine['completion']> {
    const context = this.context;
    if (!context || !this.loadedPath || this.transition) throw new Error('Model not loaded.');
    if (this.generation) throw new Error('A reply is already in progress.');

    this.stopRequested = false;
    this.stoppedAfterFirstToken = false;
    let raw = '';
    let previous = '';
    const invoke = async () => {
      let messages: NonNullable<Parameters<LlamaContext['completion']>[0]['messages']> = params.messages;
      if (!image && this.projectorPath) {
        await context.releaseMultimodal();
        this.projectorPath = null;
      }
      if (image) {
        if (this.projectorPath !== image.projectorPath) {
          if (this.projectorPath) await context.releaseMultimodal();
          this.projectorPath = null;
          const loaded = await context.initMultimodal({ path: image.projectorPath, image_max_tokens: 512 });
          if (!loaded || !(await context.getMultimodalSupport()).vision) {
            await context.releaseMultimodal().catch(() => {});
            throw new Error('This model and projector could not load vision.');
          }
          this.projectorPath = image.projectorPath;
        }
        if (this.stopRequested) throw new Error('Stopped');
        const last = params.messages.at(-1);
        if (last?.role !== 'user') throw new Error('Vision requires a user question.');
        const uri = image.imagePath.startsWith('file://') ? image.imagePath : `file://${image.imagePath}`;
        messages = [...params.messages.slice(0, -1), { role: 'user', content: [
          { type: 'text', text: last.content }, { type: 'image_url', image_url: { url: uri } },
        ] }];
      }
      return context.completion({
        ...params,
        messages,
        stop: [...(params.stop ?? [])],
        ...thinkingOptions(context),
      },
      ({ token, content, reasoning_content }) => {
        if (this.stopRequested) {
          // A stop during asynchronous prompt formatting can precede the native start.
          if (!this.stoppedAfterFirstToken) {
            this.stoppedAfterFirstToken = true;
            this.stopping = this.interrupt(context).catch(() => {});
          }
          return;
        }
        raw += token ?? '';
        const visible = visibleReply(reasoning_content ? content ?? '' : raw, true);
        if (visible === previous) return;
        previous = visible;
        onToken(visible);
      },
      );
    };
    const generation = invoke().then(result => ({
      text: visibleReply(result.reasoning_content ? result.content ?? '' : result.text, false, true),
      tokensPredicted: result.tokens_predicted,
    })).finally(async () => {
      await this.stopping?.catch(() => {});
      this.stopping = null;
      this.generation = null;
    });
    this.generation = generation;
    return generation;
  }

  async countPromptTokens(messages: EngineCompletionParams['messages']) {
    await this.clearing;
    const context = this.context;
    if (!context || this.transition) throw new Error('Model not loaded.');
    const formatted = await context.getFormattedChat(messages, null, thinkingOptions(context));
    return (await context.tokenize(formatted.prompt)).tokens.length;
  }

  clearPromptCache() {
    const context = this.context;
    const generation = this.generation;
    const plan = this.clearing ?? Promise.resolve();
    const pending = plan.catch(() => {}).then(async () => {
      await generation?.catch(() => {});
      if (context && context === this.context) await context.clearCache(true);
    }).finally(() => {
      if (this.clearing === pending) this.clearing = null;
    });
    this.clearing = pending;
    return pending;
  }

  async stopCompletion(): Promise<void> {
    if (!this.context || !this.generation) return;
    this.stopRequested = true;
    this.stopping ??= this.interrupt(this.context);
    await this.stopping;
  }

  private async interrupt(context: LlamaContext): Promise<void> {
    await context.stopCompletion();
  }

  release(): Promise<void> {
    return this.enqueue(() => this.releaseContext());
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const previous = this.transition ?? Promise.resolve();
    const next = previous.catch(() => {}).then(operation).finally(() => {
      if (this.transition === next) this.transition = null;
    });
    this.transition = next;
    return next;
  }

  private async releaseContext(): Promise<void> {
    const context = this.context;
    if (!context) return;
    const generation = this.generation;
    if (generation) {
      await this.stopCompletion().catch(() => {});
      await generation.catch(() => {});
    }
    await this.clearing?.catch(() => {});
    this.loadedPath = null;
    this.loadedContextSize = 0;
    // Keep the handle if release rejects so a later transition can retry it.
    await context.release();
    this.context = null;
    this.projectorPath = null;
  }
}

export const llamaEngine = new LlamaEngine();
