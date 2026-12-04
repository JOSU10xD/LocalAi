import { initLlama, type LlamaContext } from 'llama.rn';
import { llamaEngine } from '../src/services/llama';

const init = jest.mocked(initLlama);
const params = {
  messages: [{ role: 'user', content: 'Hello' }],
  n_predict: 10, temperature: 0.7, top_p: 0.9, repeat_penalty: 1.1,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function mockContext() {
  const methods = {
    completion: jest.fn(),
    stopCompletion: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
  };
  return { ...methods, native: methods as unknown as LlamaContext };
}

afterEach(async () => {
  await llamaEngine.release();
  init.mockReset();
});

it('joins duplicate loads and serializes a racing switch and release', async () => {
  const first = mockContext();
  const second = mockContext();
  const loading = deferred<LlamaContext>();
  const started = deferred<void>();
  init.mockImplementationOnce(() => {
    started.resolve();
    return loading.promise;
  }).mockResolvedValueOnce(second.native);

  const requests = [
    llamaEngine.load({ modelPath: '/first' }),
    llamaEngine.load({ modelPath: '/first' }),
    llamaEngine.load({ modelPath: '/second' }),
    llamaEngine.release(),
  ];
  await started.promise;
  expect(init).toHaveBeenCalledTimes(1);
  loading.resolve(first.native);
  await Promise.all(requests);
  expect(init.mock.calls.map(([p]) => p.model)).toEqual(['/first', '/second']);
  expect(first.release).toHaveBeenCalledTimes(1);
  expect(second.release).toHaveBeenCalledTimes(1);
  await expect(llamaEngine.completion(params, jest.fn())).rejects.toThrow(/not loaded/i);
});

it('retries model initialization after a failed load', async () => {
  const model = mockContext();
  init.mockRejectedValueOnce(new Error('Could not load')).mockResolvedValueOnce(model.native);
  await expect(llamaEngine.load({ modelPath: '/one' })).rejects.toThrow('Could not load');
  await expect(llamaEngine.load({ modelPath: '/one' })).resolves.toBeUndefined();
  expect(init).toHaveBeenCalledTimes(2);
});

it('disables thinking in a supporting template and only emits visible snapshots', async () => {
  const model = mockContext();
  Object.assign(model.native, { model: { metadata: { 'tokenizer.chat_template': 'enable_thinking' } } });
  model.completion.mockImplementation(async (_options, emit) => {
    emit({ token: '<thi' });
    emit({ token: 'nk>secret</thi', reasoning_content: 'secret' });
    emit({ token: 'nk>4', reasoning_content: 'secret', content: '4' });
    emit({ token: '2' });
    return { text: '<think>secret</think>42', content: '42', reasoning_content: 'secret', tokens_predicted: 6 };
  });
  init.mockResolvedValueOnce(model.native);
  await llamaEngine.load({ modelPath: '/reasoning-model' });
  const visible = jest.fn();
  await expect(llamaEngine.completion(params, visible)).resolves.toEqual({ text: '42', tokensPredicted: 6 });
  expect(model.completion.mock.calls[0][0]).toMatchObject({ enable_thinking: false, reasoning_format: 'auto' });
  expect(visible.mock.calls).toEqual([['4'], ['42']]);
});

it('loads a projector only for a local image and releases the old model before switching', async () => {
  const first = mockContext();
  const second = mockContext();
  const initVision = jest.fn().mockResolvedValue(true);
  const releaseVision = jest.fn().mockResolvedValue(undefined);
  Object.assign(first.native, {
    initMultimodal: initVision,
    getMultimodalSupport: jest.fn().mockResolvedValue({ vision: true }),
    releaseMultimodal: releaseVision,
  });
  first.completion.mockResolvedValue({ text: 'Red' });
  init.mockResolvedValueOnce(first.native).mockResolvedValueOnce(second.native);
  await llamaEngine.load({ modelPath: '/first' });
  await llamaEngine.completion(params, jest.fn());
  expect(initVision).not.toHaveBeenCalled();
  await expect(llamaEngine.completeVision(params, {
    imagePath: 'https://example.org/photo.png', projectorPath: '/projector',
  }, jest.fn())).rejects.toThrow(/local/);
  for (const projectorPath of ['/projector', '/projector', '/other']) {
    await llamaEngine.completeVision(params, { imagePath: '/local/photo.png', projectorPath }, jest.fn());
  }
  expect(initVision.mock.calls.map(([options]) => options.path)).toEqual(['/projector', '/projector', '/other']);
  expect(releaseVision).toHaveBeenCalledTimes(3);
  expect(first.completion.mock.calls.at(-1)?.[0].messages[0].content[1]).toEqual({
    type: 'image_url', image_url: { url: 'file:///local/photo.png' },
  });
  await llamaEngine.load({ modelPath: '/next' });
  expect(first.release.mock.invocationCallOrder[0]).toBeLessThan(init.mock.invocationCallOrder[1]);
});

it('waits for completion before releasing and suppresses tokens after stop', async () => {
  const model = mockContext();
  const next = mockContext();
  const generating = deferred<{ text: string }>();
  const stopping = deferred<void>();
  model.completion.mockReturnValue(generating.promise);
  model.stopCompletion.mockImplementation(() => {
    stopping.resolve();
    return Promise.resolve();
  });
  init.mockResolvedValueOnce(model.native).mockResolvedValueOnce(next.native);
  await llamaEngine.load({ modelPath: '/one' });

  const onToken = jest.fn();
  const reply = llamaEngine.completion(params, onToken);
  const switching = llamaEngine.load({ modelPath: '/two' });
  await stopping.promise;
  expect(model.release).not.toHaveBeenCalled();
  expect(init).toHaveBeenCalledTimes(1);
  model.completion.mock.calls[0][1]({ token: 'after stop' });
  expect(onToken).not.toHaveBeenCalled();
  expect(model.stopCompletion).toHaveBeenCalledTimes(2);
  generating.resolve({ text: '' });
  await reply;
  await switching;
  expect(model.release).toHaveBeenCalledTimes(1);
  expect(init).toHaveBeenCalledTimes(2);
});
