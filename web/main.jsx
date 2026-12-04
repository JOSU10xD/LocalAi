/* eslint-env browser */
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../src/App';
import { restoreStorage } from '../src/services/storage';
import { seedDaybook } from '../src/agent/debugFixture';
import { initializePreviewDatabase } from './adapters/sqlite';
import './preview.css';

const container = document.getElementById('preview');
try {
  await initializePreviewDatabase();
  if (!new URLSearchParams(location.search).has('empty')) {
    const saved = await restoreStorage();
    await seedDaybook(saved.commands, saved.documents);
  }
  createRoot(container).render(<App />);
} catch (error) {
  container.replaceChildren(Object.assign(document.createElement('p'), {
    textContent: `Preview could not start. ${error.message}`,
  }));
  console.error(error);
}
