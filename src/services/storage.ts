import AsyncStorage from '@react-native-async-storage/async-storage';
import { open } from '@op-engineering/op-sqlite';
import ReactNativeBlobUtil from 'react-native-blob-util';
import type { ChatPersistence } from '../agent/orchestrator';
import type { PersonaMode } from '../agent/personas';
import {
  beginGeneration, createSession, deleteSession, drainFileDeletions, finishGeneration, getPreference,
  IMPORTED_CHAT, messagesBefore, newId, readMessage, recoverGenerations, searchMessages, sessionsBefore,
  setPreference, writeMessage, type SessionCursor,
} from './chatStore';
import { initializeDatabase, transaction, verifyFts, type Database, type SqlRow } from './database';
import { migrateLegacy } from './legacyMigration';
import { CommandRegistry } from './commands';
import { ReminderService } from './reminders';
import { nativeNotificationAdapter } from './nativeNotifications';
import { DocumentLibrary } from './documents';
import { nativeDocumentAdapter, recoverDocumentFiles } from './nativeDocuments';
import { savedAppearance } from './appearance';
import { MemoryStore } from './memoryStore';

const legacyStorage = {
  read: (keys: string[]) => AsyncStorage.multiGet(keys),
  remove: (keys: string[]) => AsyncStorage.multiRemove(keys),
};

async function initialize(fixture: boolean) {
  const { fs } = ReactNativeBlobUtil;
  const directory = `${fs.dirs.DocumentDir}/${fixture ? 'verdant-fixture' : 'verdant'}`;
  const connection = open({ name: 'verdant.sqlite', location: directory });
  try {
    const db: Database = {
      execute(sql, parameters) {
        return connection.executeSync(sql, parameters).rows as SqlRow[];
      },
    };
    verifyFts(db);
    initializeDatabase(db);
    let migrationNeedsAttention = false;
    if (!fixture) {
      try {
        migrationNeedsAttention = await migrateLegacy(db, legacyStorage) === 'malformed';
      } catch {
        // The source remains available for retry on the next launch.
        migrationNeedsAttention = true;
      }
    }
    recoverGenerations(db);
    let queued = false;
    let draining = false;
    const scheduleCleanup = () => {
      queued = true;
      if (draining) return;
      draining = true;
      setTimeout(async () => {
        try {
          while (queued) {
            queued = false;
            await drainFileDeletions(db, async file => {
              const path = `${directory}/files/${file}`;
              if (await fs.exists(path)) await fs.unlink(path);
            });
          }
        } catch {
          // Another cleanup attempt will checkpoint the WAL.
        } finally {
          draining = false;
        }
      }, 0);
    };
    const documentsDirectory = `${directory}/files`;
    await recoverDocumentFiles(db, documentsDirectory).catch(() => {});
    scheduleCleanup();
    return {
      db, migrationNeedsAttention, scheduleCleanup,
      commands: new CommandRegistry(db),
      memory: new MemoryStore(db),
      reminders: new ReminderService(db, fixture ? {
        allowed: async () => false,
        request: async () => false,
        pending: async () => [],
        schedule: async () => {},
        cancel: async () => {},
      } : nativeNotificationAdapter),
      documents: new DocumentLibrary(db, nativeDocumentAdapter(documentsDirectory), scheduleCleanup),
    };
  } catch (error) {
    connection.close();
    throw error;
  }
}

const openings = new Map<boolean, ReturnType<typeof initialize>>();
function storage(fixture = false) {
  const existing = openings.get(fixture);
  if (existing) return existing;
  const opening = initialize(fixture).catch(error => {
    openings.delete(fixture);
    throw error;
  });
  openings.set(fixture, opening);
  return opening;
}

export async function restoreStorage(fixture = false) {
  const { db, migrationNeedsAttention, scheduleCleanup, commands, reminders, documents, memory } = await storage(fixture);
  const selected = getPreference(db, 'activeSession') ?? IMPORTED_CHAT;
  const id = transaction(db, () => {
    const session = db.execute('SELECT id FROM sessions WHERE id = ?', [selected]).length
      ? selected : createSession(db);
    setPreference(db, 'activeSession', session);
    return session;
  });

  const messagePage = (sessionId: string, before: number | null) => {
    const rows = messagesBefore(db, sessionId, before, 31);
    return { messages: rows.slice(0, 30).reverse().map(readMessage), hasEarlier: rows.length > 30 };
  };
  const workspaceFor = (sessionId: string) => {
    const value = db.execute('SELECT workspace_id FROM sessions WHERE id = ?', [sessionId])[0]?.workspace_id;
    return typeof value === 'string' ? value : null;
  };
  const persistSession = (sessionId: string, workspace = workspaceFor(sessionId)): ChatPersistence => ({
    sessionId,
    addNote: message => transaction(db, () => {
      const generationId = newId();
      const changed = db.execute(`UPDATE sessions SET generation_id = ?, updated_at = ?
        WHERE id = ? AND generation_id IS NULL RETURNING id`, [generationId, Date.now(), sessionId]);
      if (!changed.length) throw new Error('This chat is unavailable.');
      writeMessage(db, sessionId, generationId, message);
      db.execute('UPDATE sessions SET generation_id = NULL WHERE id = ? AND generation_id = ?', [sessionId, generationId]);
    }),
    earlier: messageId => {
      const sequence = db.execute('SELECT sequence FROM messages WHERE session_id = ? AND id = ?',
        [sessionId, messageId])[0]?.sequence;
      return typeof sequence === 'number' ? messagePage(sessionId, sequence) : { messages: [], hasEarlier: false };
    },
    recall: (query, crossChat, ids) => [
      ...memory.search(query, sessionId, crossChat, workspace),
      ...searchMessages(db, query, crossChat ? null : sessionId, 4, { sessionId, ids }, workspace)
      .map(row => ({
        source: `chat/${row.session_id}/message/${row.id}`,
        text: String(row.excerpt).slice(0, 480),
      })),
    ].slice(0, 4),
    begin: (generationId, message) => beginGeneration(db, sessionId, generationId, message),
    write: (generationId, message) => writeMessage(db, sessionId, generationId, message),
    finish: (generationId, message) => finishGeneration(db, sessionId, generationId, message),
    removeMessage: messageId => {
      db.execute('DELETE FROM messages WHERE session_id = ? AND id = ?', [sessionId, messageId]);
      scheduleCleanup();
    },
    clear: () => {
      const next = newId();
      deleteSession(db, sessionId, next);
      scheduleCleanup();
      return persistSession(next, workspace);
    },
  });
  const readSession = (sessionId: string) => ({
    ...messagePage(sessionId, null), persistence: persistSession(sessionId),
  });
  const activate = (sessionId?: string, workspace: string | null = null) => {
    const next = sessionId ?? createSession(db, undefined, 'New chat', workspace);
    if (!db.execute('SELECT id FROM sessions WHERE id = ? AND workspace_id IS ?', [next, workspace]).length) {
      throw new Error('Chat is unavailable');
    }
    setPreference(db, 'activeSession', next);
    return readSession(next);
  };
  const mode = getPreference(db, 'persona');
  const persona: PersonaMode = mode === 'study' || mode === 'code' || mode === 'write' ? mode : 'general';
  const savedSec = getPreference(db, 'lastSection');
  const lastSection: 'Today' | 'Chat' | 'Library' =
    savedSec === 'Chat' || savedSec === 'Library' ? savedSec : 'Today';
  return {
    modelId: getPreference(db, 'model'),
    modelDownloadId: getPreference(db, 'modelDownload'),
    commands,
    reminders,
    documents,
    memory,
    appearance: savedAppearance(db),
    persona,
    lastSection,
    session: readSession(id),
    sessions: {
      workspaceFor,
      currentWorkspace: () => workspaceFor(getPreference(db, 'activeSession') ?? id),
      workspaces: () => [{ id: null, title: 'Personal' },
        ...db.execute('SELECT id, title FROM workspaces ORDER BY title COLLATE NOCASE, id LIMIT 100')
          .map(row => ({ id: String(row.id), title: String(row.title) }))],
      openWorkspace: (workspace: string | null) => transaction(db, () => {
        const recent = sessionsBefore(db, null, 1, workspace)[0]?.id;
        return activate(typeof recent === 'string' ? recent : undefined, workspace);
      }),
      createWorkspace: (title: string) => transaction(db, () => {
        const value = title.trim();
        if (!value || value.length > 80) throw new Error('Enter a workspace name of up to 80 characters.');
        const existing = db.execute('SELECT title FROM workspaces');
        if (existing.length >= 100) throw new Error('The workspace limit has been reached.');
        if (['personal', ...existing.map(row => String(row.title).toLowerCase())].includes(value.toLowerCase())) {
          throw new Error('A workspace with that name already exists.');
        }
        const workspace = newId();
        db.execute('INSERT INTO workspaces VALUES (?, ?)', [workspace, value]);
        return { workspace, session: activate(undefined, workspace) };
      }),
      page: (before: SessionCursor | null, workspace: string | null = null) => {
        const rows = sessionsBefore(db, before, 21, workspace);
        const items = rows.slice(0, 20).map(row => ({
          id: String(row.id), title: String(row.title), updatedAt: Number(row.updated_at),
        }));
        return { items, next: rows.length > 20 ? items[items.length - 1] : null };
      },
      activate: (sessionId?: string, workspace: string | null = null) => transaction(db, () => activate(sessionId, workspace)),
      delete: (sessionId: string) => {
        deleteSession(db, sessionId);
        scheduleCleanup();
      },
      saveRecall: (enabled: boolean) => setPreference(db, 'crossChatRecall', enabled ? '1' : '0'),
    },
    crossChatRecall: getPreference(db, 'crossChatRecall') === '1',
    migrationNeedsAttention,
  };
}

export type SessionAccess = Awaited<ReturnType<typeof restoreStorage>>['sessions'];
export type AgendaServices = Pick<Awaited<ReturnType<typeof restoreStorage>>, 'commands' | 'reminders'>;

export async function saveModelId(id: string) {
  const { db } = await storage();
  setPreference(db, 'model', id);
}

export async function saveModelDownloadId(id: string) {
  const { db } = await storage();
  setPreference(db, 'modelDownload', id);
}

export async function savePersona(mode: PersonaMode, fixture = false) {
  const { db } = await storage(fixture);
  setPreference(db, 'persona', mode);
}

export async function saveSection(section: 'Today' | 'Chat' | 'Library', fixture = false) {
  const { db } = await storage(fixture);
  setPreference(db, 'lastSection', section);
}
