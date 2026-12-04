import { NativeModules } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import type { Database } from './database';
import type { ConditionalDocument, DocumentAdapter, DocumentValidators, StagedDocument } from './documents';

const { fs } = ReactNativeBlobUtil;

export type MediaModule = {
  pickDocument(): Promise<StagedDocument | null>;
  fetchDocument(url: string): Promise<StagedDocument>;
  fetchImdIndex(): Promise<string>;
  samplePhoto(): Promise<string | { accent: string; secondary?: string } | null>;
  pickVisionPhoto?(): Promise<string | null>;
  captureVisionPhoto?(): Promise<string | null>;
  stageVisionPhoto?(path: string, title: string): Promise<StagedDocument>;
  deviceMemoryMegabytes?(): Promise<number>;
  stageNote?(text: string, title: string): Promise<StagedDocument>;
  fetchConditional?(url: string, validators: DocumentValidators | null): Promise<ConditionalDocument>;
};

export async function removeVisionPhoto(path: string) {
  if (/\/verdant-vision-[a-f0-9-]+\.jpg$/i.test(path)) await fs.unlink(path).catch(() => {});
}

export function mediaModule(): MediaModule {
  const module = NativeModules.VerdantMedia as MediaModule | undefined;
  if (!module) throw new Error('Local media support is unavailable in this build.');
  return module;
}

export function nativeDocumentAdapter(directory: string): DocumentAdapter {
  return {
    pick: async () => mediaModule().pickDocument(),
    stageNote: async (text, title) => {
      const module = mediaModule();
      if (!module.stageNote) throw new Error('Pasted sources require an updated iOS build.');
      return module.stageNote(text, title);
    },
    fetch: async url => mediaModule().fetchDocument(url),
    fetchConditional: async (url, validators) => {
      const module = mediaModule();
      if (module.fetchConditional) return module.fetchConditional(url, validators ?? null);
      const document = await module.fetchDocument(url);
      return { notModified: false, document, validators: { location: document.fetchedFrom ?? url } };
    },
    imdIndex: async () => mediaModule().fetchImdIndex(),
    retain: async (source, file) => {
      if (!(await fs.exists(directory))) await fs.mkdir(directory).catch(async error => {
        if (!(await fs.exists(directory))) throw error;
      });
      await fs.mv(source, `${directory}/${file}`);
    },
    remove: path => fs.unlink(path),
  };
}

export async function recoverDocumentFiles(db: Database, directory: string) {
  if (!(await fs.exists(directory))) return;
  const owned = new Set(db.execute('SELECT path FROM owned_files').map(row => row.path));
  const files = await fs.ls(directory);
  for (const file of files) {
    if (/^[a-z0-9-]+\.snapshot$/.test(file) && !owned.has(file)) {
      db.execute('INSERT OR IGNORE INTO file_deletions(path) VALUES (?)', [file]);
    }
  }
}
