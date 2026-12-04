/* eslint-env browser */
async function stageNote(text, title) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return {
    title,
    path: '/preview/' + crypto.randomUUID(),
    sha256: Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join(''),
    pages: [{ locator: 'Text', text }],
  };
}

async function pickDocument() {
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.txt,.md,.markdown';
  const file = await new Promise(resolve => {
    picker.onchange = () => resolve(picker.files?.[0]);
    picker.oncancel = () => resolve(null);
    picker.click();
  });
  if (!file) return null;
  if (file.size > 5 * 1024 * 1024) throw new Error('Select a text file smaller than 5 MiB.');
  return stageNote(await file.text(), file.name);
}

async function unavailable() { throw new Error('Live URL refresh and PDF/OCR import require the native app.'); }

const media = {
  stageNote,
  pickDocument,
  fetchDocument: unavailable,
  fetchImdIndex: unavailable,
  samplePhoto: async () => ({ accent: '#325344', secondary: '#715235' }),
};

export function mediaModule() { return media; }
export async function removeVisionPhoto() {}
export async function recoverDocumentFiles() {}

export function nativeDocumentAdapter() {
  return {
    pick: pickDocument,
    stageNote,
    fetch: unavailable,
    imdIndex: unavailable,
    retain: async () => {},
    remove: async () => {},
  };
}
