import { createDebugEngine } from '../../src/agent/debugFixture';

export const llamaEngine = {
  ...createDebugEngine(),
  load: async () => {},
  release: async () => {},
  completeVision: async () => { throw new Error('Vision inference requires the native app.'); },
};
