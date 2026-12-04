import type { UIMessage } from '../agent/orchestrator';
import { createSession, getPreference, IMPORTED_CHAT, messageValues, readMessage, setPreference } from './chatStore';
import { transaction, type Database } from './database';
import { visibleReply } from './replyText';

const version = 1;
export const legacyKeys = [
  '@verdant/chat/v1',
  '@verdant/modelId/v1',
  '@verdant/persona/v1',
];

export interface LegacyStorage {
  read(keys: string[]): Promise<ReadonlyArray<readonly [string, string | null]>>;
  remove(keys: string[]): Promise<void>;
}

function parseChat(raw: string | null): UIMessage[] | null {
  if (raw === null) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return null;
    const ids = new Set<string>();
    const messages: UIMessage[] = [];
    for (const entry of list) {
      if (!entry || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id)
        || (entry.role !== 'user' && entry.role !== 'assistant') || typeof entry.text !== 'string'
        || (entry.stopped !== undefined && typeof entry.stopped !== 'boolean')
        || (entry.tokPerSec !== undefined && !Number.isFinite(entry.tokPerSec))) return null;
      ids.add(entry.id);
      const text = entry.role === 'assistant' ? visibleReply(entry.text, false, true).trim() : entry.text;
      if (!text.trim()) continue;
      const { id, role, stopped, tokPerSec } = entry;
      messages.push({ id, role, text, ...(stopped === undefined ? {} : { stopped }),
        ...(tokPerSec === undefined ? {} : { tokPerSec }) });
    }
    return messages;
  } catch {
    return null;
  }
}

export async function migrateLegacy(db: Database, storage: LegacyStorage) {
  const migrated = () => db.execute('SELECT version FROM migrations WHERE version = ?', [version]).length > 0;
  if (!migrated()) {
    const values = new Map(await storage.read(legacyKeys));
    const [rawChat, model, persona] = legacyKeys.map(key => values.get(key) ?? null);
    const messages = parseChat(rawChat);
    if (!messages || (model !== null && !model.trim())
      || (persona !== null && !['general', 'study', 'code', 'write'].includes(persona))) return 'malformed';

    transaction(db, () => {
      if (migrated()) return;
      if (messages.length || rawChat !== null) {
        createSession(db, IMPORTED_CHAT, 'Imported chat');
        for (const message of messages) {
          db.execute(`INSERT INTO messages(id, role, text, stopped, tokens_per_second, session_id)
            VALUES (?, ?, ?, ?, ?, ?)`, [...messageValues(message), IMPORTED_CHAT]);
        }
        const imported = db.execute('SELECT * FROM messages WHERE session_id = ? ORDER BY sequence', [IMPORTED_CHAT]);
        if (JSON.stringify(imported.map(readMessage)) !== JSON.stringify(messages)) throw new Error('Legacy chat verification failed');
      }
      for (const [key, value] of [['model', model], ['persona', persona]] as const) {
        if (value === null || getPreference(db, key) !== null) continue;
        setPreference(db, key, value);
        if (getPreference(db, key) !== value) throw new Error('Legacy preference verification failed');
      }
      db.execute('INSERT INTO migrations(version) VALUES (?)', [version]);
    });
  }
  // A committed marker means the read-back check succeeded. This also makes
  // cleanup retryable after a crash, even if the imported chat changed since.
  await storage.remove(legacyKeys);
  return 'migrated';
}
