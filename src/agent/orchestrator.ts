/**
 * AgentOrchestrator — the single place that turns UI events into model calls.
 *
 * Responsibilities:
 *  - own the conversation (turns + memory note)
 *  - apply the active persona (system prompt + sampling params)
 *  - stream tokens to the UI, compute tok/s, support stop()
 *  - collapse old history via buildWindow() so we never overflow n_ctx
 *
 * The actual llama.cpp binding lives in services/llama.ts; this class never
 * touches native code directly, which keeps it testable with a fake engine.
 */

import { PERSONAS, type ChatTurn, type PersonaMode } from './personas';
import { buildWindow, EMPTY_MEMORY, fitPrompt, promptMessages, type RecallExcerpt } from './memory';
import { newId } from '../services/chatStore';
import type { StudySolution } from '../services/homework';

export interface EngineCompletionParams {
  messages: Array<{ role: string; content: string }>;
  n_predict: number;
  temperature: number;
  top_p: number;
  repeat_penalty: number;
  stop?: string[];
  response_format?: { type: 'json_object' };
}

export interface Engine {
  completion(
    params: EngineCompletionParams,
    onText: (visibleText: string) => void,
  ): Promise<{ text: string; tokensPredicted?: number }>;
  stopCompletion(): Promise<void> | void;
  countPromptTokens?(messages: EngineCompletionParams['messages']): Promise<number>;
  clearPromptCache?(): Promise<void>;
}

export interface StreamCallbacks {
  onToken?: (partial: string) => void;
  onStats?: (tokensPerSec: number, totalTokens: number, firstVisibleMs: number | null) => void;
  complete?: Engine['completion'];
  inputTokenReserve?: number;
  localReply?: (engine: Engine | null, cancelled: () => boolean, operationId: string) =>
    LocalReply | Promise<LocalReply>;
}

export type ToolCard =
  | { kind: 'agenda' | 'checklist' | 'chart'; id: string }
  | { kind: 'study'; solution: StudySolution }
  | { kind: 'table'; title: string; headers: string[]; rows: string[][] }
  | { kind: 'quiz'; title: string; items: Array<{ question: string; options: string[]; answerIndex: number; hint?: string }> };
type LocalReply = string | Pick<UIMessage, 'text' | 'citations' | 'card'>;

export interface UIMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  tokPerSec?: number;
  stopped?: boolean;
  citations?: string[];
  streaming?: boolean;
  card?: ToolCard;
}

export interface ChatPersistence {
  sessionId?: string;
  earlier?(messageId: string): { messages: UIMessage[]; hasEarlier: boolean };
  recall?(query: string, crossChat: boolean, excludedIds: string[]): RecallExcerpt[];
  addNote?(message: UIMessage): void;
  begin(generationId: string, message: UIMessage): void;
  write(generationId: string, message: UIMessage): void;
  finish(generationId: string, message?: UIMessage): void;
  clear(): ChatPersistence;
  removeMessage(id: string): void;
}

export class AgentOrchestrator {
  private engine: Engine | null = null;
  private turns: ChatTurn[] = [];
  private mode: PersonaMode = 'general';
  private generating = false;
  private stopRequested = false;
  private conversationVersion = 0;
  private listeners = new Set<(msgs: UIMessage[], streaming: boolean) => void>();
  private ui: UIMessage[] = [];
  private persistence?: ChatPersistence;
  private hasEarlier = false;
  private contextSize = 4096;
  private crossChatRecall = false;
  private usingRecall = false;
  private recallVersion = 0;

  attachEngine(engine: Engine, contextSize = 4096) {
    this.engine = engine;
    this.contextSize = contextSize;
  }

  detachEngine() {
    this.engine = null;
  }

  setMode(mode: PersonaMode) {
    this.mode = mode;
  }

  getMode(): PersonaMode {
    return this.mode;
  }

  get isGenerating(): boolean {
    return this.generating;
  }

  subscribe(fn: (msgs: UIMessage[], streaming: boolean) => void, emitSnapshot = true): () => void {
    this.listeners.add(fn);
    if (emitSnapshot) fn([...this.ui], false);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(streaming = false) {
    const snap = [...this.ui];
    this.listeners.forEach(fn => fn(snap, streaming));
  }

  /** Restore a persisted conversation (plain turns, no memory note needed). */
  restore(messages: UIMessage[], persistence?: ChatPersistence, hasEarlier = false) {
    if (this.persistence?.sessionId !== persistence?.sessionId) this.resetCache();
    this.persistence = persistence;
    this.hasEarlier = hasEarlier;
    this.ui = messages;
    this.turns = messages
      .filter(m => m.text.trim().length > 0)
      .map(m => ({ role: m.role, content: m.text }));
    this.emit();
  }

  get sessionId() {
    return this.persistence?.sessionId;
  }

  get canLoadEarlier() {
    return this.hasEarlier;
  }

  loadEarlier() {
    const first = this.ui[0];
    if (!first || !this.hasEarlier) return;
    const page = this.persistence?.earlier?.(first.id);
    if (!page) return;
    this.hasEarlier = page.hasEarlier;
    this.ui = [...page.messages, ...this.ui];
    this.emit();
  }

  setCrossChatRecall(enabled: boolean) {
    if (enabled === this.crossChatRecall) return;
    this.crossChatRecall = enabled;
    if (!enabled) this.invalidateRecall();
  }

  invalidateRecall() {
    this.recallVersion += 1;
    if (this.usingRecall && this.generating) this.stop();
    this.resetCache();
  }

  private resetCache() {
    this.engine?.clearPromptCache?.().catch(() => {});
  }

  snapshot(): UIMessage[] {
    return [...this.ui];
  }

  addLocalNote(text: string, card?: ToolCard) {
    const note: UIMessage = { id: newId(), role: 'assistant', text, ...(card ? { card } : {}) };
    this.persistence?.addNote?.(note);
    this.ui = [...this.ui, note];
    this.turns = [...this.turns, { role: 'assistant', content: text }];
    this.emit();
  }

  clear() {
    if (this.generating) this.stop();
    this.persistence = this.persistence?.clear();
    this.conversationVersion += 1;
    this.turns = [];
    this.ui = [];
    this.hasEarlier = false;
    this.resetCache();
    this.emit();
  }

  removeMessage(id: string) {
    this.persistence?.removeMessage(id);
    this.ui = this.ui.filter(m => m.id !== id);
    this.turns = this.ui.map(m => ({ role: m.role, content: m.text }));
    this.emit();
  }

  async stop() {
    this.stopRequested = true;
    try {
      await this.engine?.stopCompletion();
    } catch {
      // engine may already be idle — safe to ignore
    }
  }

  async send(userText: string, cb: StreamCallbacks = {}): Promise<void> {
    const text = userText.trim();
    if (!text || this.generating) return;
    if (!this.engine && !cb.localReply) throw new Error('Model engine not attached yet.');

    const persona = PERSONAS[this.mode];
    const engine = this.engine;
    const persistence = this.persistence;
    const generationId = newId();
    const userMsg: UIMessage = { id: newId(), role: 'user', text };
    persistence?.begin(generationId, userMsg);
    this.generating = true;
    this.stopRequested = false;
    this.usingRecall = false;
    const version = this.conversationVersion;

    this.ui = [...this.ui, userMsg];
    this.turns = [...this.turns, { role: 'user', content: text }];

    const assistantId = newId();
    let partial = '';
    this.ui = [...this.ui, { id: assistantId, role: 'assistant', text: '' }];
    this.emit();

    const startedAt = Date.now();
    let visibleUpdates = 0;
    let firstVisibleMs: number | null = null;
    let painting: ReturnType<typeof setTimeout> | undefined;
    let lastCheckpoint = 0;
    const paint = () => {
      painting = undefined;
      if (version !== this.conversationVersion) return;
      this.ui = this.ui.map(m => m.id === assistantId ? { ...m, text: partial, streaming: true } : m);
      if (partial.trim() && Date.now() - lastCheckpoint >= 750) {
        lastCheckpoint = Date.now();
        try {
          persistence?.write(generationId, { id: assistantId, role: 'assistant', text: partial });
        } catch {
          // The final write will retry the latest visible reply.
        }
      }
      this.emit(true);
      cb.onToken?.(partial);
    };

    let reply: UIMessage | undefined;
    try {
      if (cb.localReply) {
        const cancelled = () => version !== this.conversationVersion || this.stopRequested;
        const answer = await cb.localReply(engine, cancelled, generationId);
        if (version !== this.conversationVersion) return;
        if (this.stopRequested) throw new Error('Stopped');
        const content = typeof answer === 'string' ? { text: answer } : answer;
        reply = { id: assistantId, role: 'assistant', ...content };
        this.ui = this.ui.map(message => message.id === assistantId ? reply! : message);
        this.turns = [...this.turns, { role: 'assistant', content: content.text }];
        this.emit();
        return;
      }
      if (!engine) throw new Error('Model engine not attached yet.');
      const promptLimit = this.contextSize - (cb.inputTokenReserve ?? 0);
      const { liveTurns } = buildWindow(this.turns.slice(-16), EMPTY_MEMORY, {
        maxTokens: promptLimit - persona.maxTokens,
      });
      const excluded = this.ui.slice(-liveTurns.length - 1).map(message => message.id);
      const recall = () => persistence?.recall?.(text, this.crossChatRecall, excluded) ?? [];
      const recallVersion = this.recallVersion;
      const excerpts = recall();
      let messages = engine.countPromptTokens
        ? await fitPrompt(persona, liveTurns, excerpts, promptLimit, engine.countPromptTokens.bind(engine))
        : promptMessages(persona, liveTurns, excerpts);
      if (recallVersion !== this.recallVersion && engine.countPromptTokens) {
        messages = await fitPrompt(persona, liveTurns, [], promptLimit, engine.countPromptTokens.bind(engine));
      }
      if (version !== this.conversationVersion) return;
      if (this.stopRequested) throw new Error('Stopped');
      this.usingRecall = recallVersion === this.recallVersion && excerpts.length > 0;
      const complete = cb.complete ?? engine.completion.bind(engine);
      const result = await complete(
        {
          messages,
          n_predict: persona.maxTokens,
          temperature: persona.temperature,
          top_p: persona.topP,
          repeat_penalty: persona.repeatPenalty,
          stop: ['<|im_end|>', '<|endoftext|>', 'User:', '\nUser:'],
        },
        visible => {
          if (version !== this.conversationVersion || this.stopRequested) return;
          visibleUpdates += 1;
          partial = visible;
          if (firstVisibleMs === null) {
            if (!visible.trim()) return;
            firstVisibleMs = Date.now() - startedAt;
            paint();
          } else {
            painting ??= setTimeout(paint, 80);
          }
        },
      );

      if (version !== this.conversationVersion) return;
      const finalText = this.stopRequested
        ? partial.trim() || 'Stopped before I could start typing.'
        : (result?.text?.trim() || partial.trim() || 'Hmm — I lost that thought. Try asking again?');
      const elapsedSec = Math.max(0.25, (Date.now() - startedAt) / 1000);
      const tokenCount = result.tokensPredicted ?? visibleUpdates;
      const tps = Math.round((tokenCount / elapsedSec) * 10) / 10;

      reply = { id: assistantId, role: 'assistant', text: finalText, tokPerSec: tps, stopped: this.stopRequested };
      this.ui = this.ui.map(m => m.id === assistantId ? reply! : m);
      if (!this.stopRequested || partial.trim()) {
        this.turns = [...this.turns, { role: 'assistant', content: finalText }];
      }
      this.emit();
      cb.onStats?.(tps, tokenCount, firstVisibleMs);
    } catch (e: any) {
      if (version !== this.conversationVersion) return;
      const msg =
        this.stopRequested || /cancel|stop|abort/i.test(String(e?.message ?? ''))
          ? partial.trim() + (partial.trim() ? '\n\n— stopped.' : 'Stopped before I could start typing.')
          : `Something hiccuped on-device (${String(e?.message ?? e).slice(0, 120)}). Your chat is safe — try again.`;
      reply = { id: assistantId, role: 'assistant', text: msg, stopped: true };
      this.ui = this.ui.map(m => m.id === assistantId ? reply! : m);
      if (partial.trim()) {
        this.turns = [...this.turns, { role: 'assistant', content: msg }];
      }
      this.emit();
    } finally {
      if (painting !== undefined) clearTimeout(painting);
      this.generating = false;
      if (version === this.conversationVersion) {
        try {
          persistence?.finish(generationId, reply);
        } catch (error) {
          persistence?.finish(generationId);
          throw error;
        }
      }
    }
  }
}
