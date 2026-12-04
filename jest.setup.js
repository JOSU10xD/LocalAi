/* eslint-env jest */

jest.mock('llama.rn', () => ({
  initLlama: jest.fn(),
  releaseAllLlama: jest.fn(),
}));

jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: {
      dirs: { DocumentDir: '/documents', CacheDir: '/cache' },
      exists: jest.fn(),
      mkdir: jest.fn(),
      stat: jest.fn(),
      hash: jest.fn(),
      mv: jest.fn(),
      unlink: jest.fn(),
    },
    config: jest.fn(),
  },
}));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
