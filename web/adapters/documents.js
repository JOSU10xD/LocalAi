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

function chooseFile(accept, capture) {
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = accept;
  if (capture) picker.setAttribute('capture', 'environment');
  picker.hidden = true;
  document.body.append(picker);
  return new Promise(resolve => {
    const finish = file => { picker.remove(); resolve(file); };
    picker.onchange = () => finish(picker.files?.[0]);
    picker.oncancel = () => finish(null);
    picker.click();
  });
}

async function pickDocument() {
  const file = await chooseFile('.txt,.md,.markdown');
  if (!file) return null;
  if (file.size > 5 * 1024 * 1024) throw new Error('Select a text file smaller than 5 MiB.');
  return stageNote(await file.text(), file.name);
}

async function pickPhoto(camera = false) {
  const file = await chooseFile('image/*', camera);
  if (!file) return null;
  if (!file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) {
    throw new Error('Select an image smaller than 12 MiB.');
  }
  return URL.createObjectURL(file);
}

async function unavailable() { throw new Error('Live URL refresh and PDF/OCR import require the native app.'); }

const media = {
  stageNote,
  pickDocument,
  fetchDocument: unavailable,
  fetchImdIndex: unavailable,
  samplePhoto: async () => ({ accent: '#325344', secondary: '#715235' }),
  pickVisionPhoto: () => pickPhoto(),
  captureVisionPhoto: () => pickPhoto(true),
  stageVisionPhoto: unavailable,
  deviceMemoryMegabytes: async () => new URLSearchParams(location.search).get('memory') === '0' ? 0 : 8192,
};

export function mediaModule() { return media; }
export async function removeVisionPhoto(path) { if (path.startsWith('blob:')) URL.revokeObjectURL(path); }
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
