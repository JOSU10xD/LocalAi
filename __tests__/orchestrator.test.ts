import { AgentOrchestrator, type Engine } from '../src/agent/orchestrator';

/** Deterministic fake engine — no native code, streams 3 tokens. */
function fakeEngine(text = 'hello world hi'): Engine {
  return {
    async completion(params, onToken) {
      expect(params.messages[0].role).toBe('system');
      let visible = '';
      for (const tok of text.split(' ')) {
        visible += tok + ' ';
        onToken(visible);
      }
      return { text };
    },
    async stopCompletion() {},
  };
}

describe('AgentOrchestrator', () => {
  it('streams assistant reply and records tok/s', async () => {
    const agent = new AgentOrchestrator();
    agent.attachEngine(fakeEngine());
    let latest: any[] = [];
    agent.subscribe(ms => {
      latest = ms;
    });
    await agent.send('hi there');
    expect(latest).toHaveLength(2);
    expect(latest[0].role).toBe('user');
    expect(latest[1].role).toBe('assistant');
    expect(latest[1].text).toMatch(/hello/);
    expect(typeof latest[1].tokPerSec).toBe('number');
  });

  it('ignores empty sends and double-sends while generating', async () => {
    const agent = new AgentOrchestrator();
    let calls = 0;
    agent.attachEngine({
      async completion(_p, onToken) {
        calls += 1;
        onToken('x');
        return { text: 'x' };
      },
      async stopCompletion() {},
    });
    agent.subscribe(() => {});
    await agent.send('   ');
    expect(calls).toBe(0);
    await agent.send('real');
    expect(calls).toBe(1);
  });

  it('clear() wipes turns and memory', async () => {
    const agent = new AgentOrchestrator();
    agent.attachEngine(fakeEngine('yo'));
    agent.subscribe(() => {});
    await agent.send('a');
    expect(agent.snapshot()).toHaveLength(2);
    agent.clear();
    expect(agent.snapshot()).toHaveLength(0);
  });

  it('throws a helpful error when engine missing', async () => {
    const agent = new AgentOrchestrator();
    agent.subscribe(() => {});
    await expect(agent.send('hi')).rejects.toThrow(/engine/i);
  });

  it('discards late tokens and finished turns if history is cleared during a reply', async () => {
    const agent = new AgentOrchestrator();
    let finish!: (text: { text: string }) => void;
    let emitToken!: (token: string) => void;
    const stopCompletion = jest.fn();
    agent.attachEngine({
      completion(_params, onToken) {
        emitToken = onToken;
        return new Promise(resolve => { finish = resolve; });
      },
      stopCompletion,
    });

    const reply = agent.send('old question');
    emitToken('partial');
    agent.clear();
    expect(stopCompletion).toHaveBeenCalledTimes(1);
    emitToken('late token');
    finish({ text: 'late result' });
    await reply;
    expect(agent.snapshot()).toEqual([]);

    agent.attachEngine({
      async completion(params) {
        expect(params.messages.slice(1)).toEqual([{ role: 'user', content: 'new question' }]);
        return { text: 'new answer' };
      },
      stopCompletion,
    });
    await agent.send('new question');
  });

  it('keeps the streamed text on stop and ignores later tokens', async () => {
    const agent = new AgentOrchestrator();
    let finish!: (text: { text: string }) => void;
    let emitToken!: (token: string) => void;
    agent.attachEngine({
      completion(_params, onToken) {
        emitToken = onToken;
        return new Promise(resolve => { finish = resolve; });
      },
      stopCompletion: jest.fn(),
    });
    const reply = agent.send('question');
    emitToken('visible text');
    emitToken('visible text with a pending chunk');
    expect(agent.snapshot()[1].text).toBe('visible text');
    await agent.stop();
    expect(agent.isGenerating).toBe(true);
    emitToken(' too late');
    finish({ text: 'visible text too late' });
    await reply;
    expect(agent.snapshot()[1]).toMatchObject({ text: 'visible text with a pending chunk', stopped: true });
  });

  it('shows the first text immediately, coalesces bursts, and flushes the final reply', async () => {
    const agent = new AgentOrchestrator();
    const rendered: string[] = [];
    agent.subscribe((messages, streaming) => {
      if (streaming) rendered.push(messages[1].text);
    });
    agent.attachEngine({
      async completion(_params, onText) {
        onText('First');
        onText('First batch');
        onText('First batch grows');
        expect(rendered).toEqual(['First']);
        return { text: 'First batch grows completely', tokensPredicted: 8 };
      },
      stopCompletion: jest.fn(),
    });
    const onStats = jest.fn();
    await agent.send('question', { onStats });
    expect(agent.snapshot()[1].text).toBe('First batch grows completely');
    expect(onStats).toHaveBeenCalledWith(expect.any(Number), 8, expect.any(Number));
  });

  it('removes cross-chat recall if the user disables it during prompt preparation', async () => {
    const agent = new AgentOrchestrator();
    let finishCount!: (count: number) => void;
    const pendingCount = new Promise<number>(resolve => { finishCount = resolve; });
    const count = jest.fn().mockReturnValueOnce(pendingCount).mockResolvedValue(20);
    const completion = jest.fn().mockResolvedValue({ text: 'answer' });
    const clearPromptCache = jest.fn().mockResolvedValue(undefined);
    const recall = jest.fn((_query, cross) => [{ source: 'chat/a/message/b', text: cross ? 'other chat' : 'same chat' }]);
    const persistence = {
      sessionId: 'this chat', recall, begin: jest.fn(), finish: jest.fn(), write: jest.fn(), removeMessage: jest.fn(),
      clear: () => persistence,
    };
    agent.restore([], persistence);
    agent.attachEngine({ completion, countPromptTokens: count, clearPromptCache, stopCompletion: jest.fn() });
    agent.setCrossChatRecall(true);
    const sending = agent.send('question');
    agent.setCrossChatRecall(false);
    finishCount(20);
    await sending;
    expect(clearPromptCache).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(completion.mock.calls[0][0])).not.toContain('other chat');
    await agent.send('another question');
    expect(recall.mock.lastCall?.[1]).toBe(false);
    expect(JSON.stringify(completion.mock.calls[1][0])).toContain('same chat');
  });

  it('preserves newer visible messages when loading an older page', () => {
    const agent = new AgentOrchestrator();
    const recent = { id: 'newer', role: 'user', text: 'Newer question' } as const;
    const earlier = { id: 'earlier', role: 'user', text: 'Earlier question' } as const;
    const persistence = {
      earlier: jest.fn(() => ({ messages: [earlier], hasEarlier: false })),
      begin: jest.fn(), finish: jest.fn(), write: jest.fn(), removeMessage: jest.fn(),
      clear: () => persistence,
    };
    agent.restore([recent], persistence, true);
    agent.loadEarlier();
    agent.loadEarlier();
    expect(persistence.earlier).toHaveBeenCalledTimes(1);
    expect(persistence.earlier).toHaveBeenCalledWith(recent.id);
    expect(agent.snapshot()).toEqual([earlier, recent]);
  });
});
