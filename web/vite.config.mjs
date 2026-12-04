import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const path = name => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  plugins: [react()],
  define: { __DEV__: 'true' },
  resolve: {
    alias: [
      { find: /^react(?=\/|$)/, replacement: path('./node_modules/react') },
      { find: /^react-dom(?=\/|$)/, replacement: path('./node_modules/react-dom') },
      { find: /^react-native$/, replacement: path('./adapters/react-native.js') },
      { find: /^react-native-safe-area-context$/, replacement: path('./adapters/safe-area.jsx') },
      { find: /^@op-engineering\/op-sqlite$/, replacement: path('./adapters/sqlite.js') },
      { find: /^@react-native-async-storage\/async-storage$/, replacement: path('./adapters/empty-async-storage.js') },
      { find: /^react-native-blob-util$/, replacement: path('./adapters/file-system.js') },
      { find: /^.*\/services\/llama$/, replacement: path('./adapters/inference.js') },
      { find: /^.*\/services\/downloader$/, replacement: path('./adapters/downloads.js') },
      { find: /^.*\/nativeDocuments$/, replacement: path('./adapters/documents.js') },
      { find: /^.*\/nativeNotifications$/, replacement: path('./adapters/notifications.js') },
    ],
  },
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm'],
    esbuildOptions: { define: { global: 'globalThis' } },
  },
  server: {
    fs: { allow: [path('./'), path('../src'), path('../scripts/model-evaluation.json')] },
  },
});
