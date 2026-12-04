import { AgentOrchestrator, type UIMessage } from '../src/agent/orchestrator';
import {
  beginGeneration, createSession, deleteSession, drainFileDeletions, finishGeneration, getPreference,
  IMPORTED_CHAT, messagesBefore, readMessage, recoverGenerations, searchMessages, sessionsBefore, writeMessage,
} from '../src/services/chatStore';
import { CommandRegistry } from '../src/services/commands';
import { MemoryStore } from '../src/services/memoryStore';
import { initializeDatabase, verifyFts, type Database, type SqlRow } from '../src/services/database';
import { legacyKeys, migrateLegacy } from '../src/services/legacyMigration';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const user: UIMessage = { id: 'user', role: 'user', text: 'Synthetic question <think>example</think>' };
const assistant: UIMessage = { id: 'assistant', role: 'assistant', text: 'Synthetic answer', tokPerSec: 3, stopped: true };

let sqlite: InstanceType<typeof DatabaseSync>;
let db: Database;
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  db = { execute: (sql, parameters = []) => sqlite.prepare(sql).all(...parameters) as SqlRow[] };
  initializeDatabase(db);
});
afterEach(() => sqlite.close());

it('upgrades version-zero chats in place to the current workspace and memory schema', () => {
  const old = new DatabaseSync(':memory:');
  const oldDb: Database = { execute: (sql, parameters = []) => old.prepare(sql).all(...parameters) as SqlRow[] };
  try {
    oldDb.execute('CREATE TABLE sessions(id TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at INTEGER NOT NULL, generation_id TEXT)');
    oldDb.execute("INSERT INTO sessions VALUES ('old', 'Existing chat', 1, NULL)");
    initializeDatabase(oldDb);
    initializeDatabase(oldDb);
    expect(oldDb.execute('SELECT id, workspace_id FROM sessions')).toEqual([{ id: 'old', workspace_id: null }]);
    expect(Number(oldDb.execute('PRAGMA user_version')[0].user_version)).toBeGreaterThanOrEqual(4);
    const memory = new MemoryStore(oldDb);
    memory.save('A saved note');
    expect(memory.search('note', 'old', false)).toHaveLength(1);
  } finally { old.close(); }
});

it('preserves existing chats and scopes recall to the selected workspace', () => {
  const personal = createSession(db);
  db.execute("INSERT INTO workspaces VALUES ('team', 'Team')");
  const team = createSession(db, 'team-chat', 'Notes', 'team');
  for (const session of [personal, team]) {
    beginGeneration(db, session, 'g', { ...user, text: 'Rare orchid' });
    finishGeneration(db, session, 'g');
  }
  initializeDatabase(db);
  expect(searchMessages(db, 'orchid', null, 4, undefined, 'team').map(row => row.session_id)).toEqual([team]);
  expect(searchMessages(db, 'orchid', null, 4, undefined, null).map(row => row.session_id)).toEqual([personal]);
  deleteSession(db, team, 'replacement');
  expect(sessionsBefore(db, null, 10, 'team').map(row => row.id)).toEqual(['replacement']);
});

it('reindexes edited memories and deletes derived memory with its source', () => {
  const memory = new MemoryStore(db);
  const id = createSession(db);
  const other = createSession(db);
  beginGeneration(db, id, 'g', { ...user, text: 'Orchid seed inventory.' });
  finishGeneration(db, id, 'g');
  expect(memory.remember(id, user.id)).toBe(true);
  expect(memory.remember(id, user.id)).toBe(false);
  expect(memory.search('orchid', other, false)).toHaveLength(0);
  expect(memory.search('orchid', other, true)).toHaveLength(1);
  memory.save('Maple inventory', memory.list()[0].id);
  expect(memory.search('orchid', id, false)).toHaveLength(0);
  expect(memory.search('maple', id, false)).toHaveLength(1);
  deleteSession(db, id);
  expect(memory.search('maple', other, true)).toHaveLength(0);
  expect(memory.list()).toEqual([]);
});

it('persists tool cards and makes creation and checklist edits safe to retry', () => {
  const commands = new CommandRegistry(db);
  const sessionId = createSession(db);
  const chat = { kind: 'chat', sessionId } as const;
  const create = { command: 'checklist.create', operationId: 'checklist-op', title: 'Supplies', items: ['Gloves'] } as const;
  const request = { ...create, items: [...create.items] };
  expect(commands.execute(request, { kind: 'model', sessionId }).status).toBe('error');
  expect(commands.execute(request, chat)).toEqual({ status: 'result', value: 'checklist-op' });
  expect(commands.execute(request, chat)).toEqual({ status: 'result', value: 'checklist-op' });
  const answer: UIMessage = { ...assistant, card: { kind: 'checklist', id: 'checklist-op' } };
  beginGeneration(db, sessionId, 'g', user);
  finishGeneration(db, sessionId, 'g', answer);
  expect(readMessage(messagesBefore(db, sessionId, null, 1)[0]).card).toEqual(answer.card);
  const list = commands.checklist('checklist-op')!;
  expect(list.items).toHaveLength(1);
  const toggle = { command: 'checklist.item.toggle', checklistId: list.id, id: list.items[0].id, expected: false } as const;
  expect(commands.execute(toggle, { kind: 'manual' }).status).toBe('result');
  expect(commands.execute(toggle, { kind: 'manual' }).status).toBe('error');
  expect(commands.checklist(list.id)?.items[0].done).toBe(true);
});

function legacy(entries: Array<string | null> = []) {
  const data = new Map(legacyKeys.map((key, i) => [key, entries[i] ?? null]));
  return {
    read: jest.fn(async (keys: string[]) => keys.map(key => [key, data.get(key) ?? null] as const)),
    remove: jest.fn(async (keys: string[]) => { keys.forEach(key => data.delete(key)); }),
    data,
  };
}

function savedChat() {
  return messagesBefore(db, IMPORTED_CHAT, null, 20).reverse().map(readMessage);
}

function oldChat() {
  return legacy([JSON.stringify([user, { ...assistant, text: '<think>reasoning</think> Synthetic answer' }]), 'model', 'code']);
}

it('initializes SQLite and creates, searches, and deletes a real FTS5 row', async () => {
  expect(() => verifyFts(db)).not.toThrow();
  expect(db.execute('PRAGMA secure_delete')[0]?.secure_delete).toBe(1);
  const source = legacy();
  await expect(migrateLegacy(db, source)).resolves.toBe('migrated');
  expect(db.execute('SELECT * FROM sessions')).toEqual([]);
});

it('imports one ordered chat, preserves Stop and IDs, and verifies preferences before removing keys', async () => {
  const source = oldChat();
  source.remove.mockImplementationOnce(async () => {
    expect(savedChat()).toEqual([user, assistant]);
    expect(getPreference(db, 'model')).toBe('model');
    expect(getPreference(db, 'persona')).toBe('code');
    expect(db.execute('SELECT version FROM migrations')).toEqual([{ version: 1 }]);
    source.data.clear();
  });
  await migrateLegacy(db, source);
  await migrateLegacy(db, source);
  expect(db.execute('SELECT id, title FROM sessions')).toEqual([{ id: IMPORTED_CHAT, title: 'Imported chat' }]);
  expect(savedChat()).toEqual([user, assistant]);
  expect(searchMessages(db, 'reasoning', IMPORTED_CHAT)).toEqual([]);
  expect(source.read).toHaveBeenCalledTimes(1);
  expect(source.data.size).toBe(0);
});

it.each(['{bad', JSON.stringify([user, { ...assistant, id: user.id }]), JSON.stringify([user, { text: 'broken' }])])(
  'retains malformed history and preferences for recovery',
  async raw => {
    const source = legacy([raw, 'model', 'code']);
    await expect(migrateLegacy(db, source)).resolves.toBe('malformed');
    expect(source.remove).not.toHaveBeenCalled();
    expect(source.data.get(legacyKeys[0])).toBe(raw);
    expect(db.execute('SELECT * FROM migrations')).toEqual([]);
    expect(getPreference(db, 'model')).toBeNull();
  },
);

it('rolls back before commit and retries without removing legacy keys', async () => {
  const source = oldChat();
  db.execute("CREATE TRIGGER broken BEFORE INSERT ON migrations BEGIN SELECT RAISE(ABORT, 'interrupted'); END");
  await expect(migrateLegacy(db, source)).rejects.toThrow('interrupted');
  expect(savedChat()).toEqual([]);
  expect(source.remove).not.toHaveBeenCalled();
  db.execute('DROP TRIGGER broken');
  await migrateLegacy(db, source);
  expect(savedChat()).toEqual([user, assistant]);
});

it('retries an interrupted cleanup after commit without reimporting deleted history', async () => {
  const source = oldChat();
  source.remove.mockRejectedValueOnce(new Error('interrupted cleanup'));
  await expect(migrateLegacy(db, source)).rejects.toThrow();
  expect(savedChat()).toEqual([user, assistant]);
  deleteSession(db, IMPORTED_CHAT);
  await migrateLegacy(db, source);
  expect(savedChat()).toEqual([]);
  expect(source.data.size).toBe(0);
});

it('writes against live generation IDs and marks interrupted partial replies stopped', () => {
  const session = createSession(db);
  beginGeneration(db, session, 'generation', user);
  writeMessage(db, session, 'generation', { ...assistant, stopped: undefined });
  const [newest] = messagesBefore(db, session, null, 1);
  expect(messagesBefore(db, session, Number(newest.sequence), 1).map(readMessage)).toEqual([user]);
  recoverGenerations(db);
  finishGeneration(db, session, 'generation', { ...assistant, text: 'Late reply' });
  expect(messagesBefore(db, session, null, 1).map(readMessage)).toEqual([assistant]);
});

it('deletes chat ownership, search entries, and pending proposals, and detaches saved reminders', async () => {
  const session = createSession(db);
  const library = createSession(db);
  beginGeneration(db, session, 'generation', user);
  writeMessage(db, session, 'generation', assistant);
  beginGeneration(db, library, 'other-generation', { ...user, text: 'Library question' });
  expect(searchMessages(db, 'question', session).map(row => row.session_id)).toEqual([session]);
  expect(searchMessages(db, 'question', null)).toHaveLength(2);

  db.execute("INSERT INTO owned_files VALUES ('attachment', ?, 'attachment.txt', 'checksum'), ('library', NULL, 'independent.txt', 'checksum')", [session]);
  db.execute("INSERT INTO documents VALUES ('doc', 'library', 'Independent', NULL, NULL, 0)");
  db.execute("INSERT INTO facts SELECT 'fact', session_id, sequence, NULL, text FROM messages WHERE session_id = ? AND role = 'user'", [session]);
  const commands = new CommandRegistry(db);
  const origin = { kind: 'chat', sessionId: session } as const;
  const operation = { command: 'agenda.create', operationId: 'saved' } as const;
  const args = { title: 'Meeting', localDate: '2026-12-03' };
  const preview = commands.propose({ ...operation, arguments: args }, origin);
  if (preview.status !== 'needs confirmation') throw new Error('Preview expected');
  commands.confirm({ ...operation, revision: preview.revision }, origin);
  commands.propose({ ...operation, operationId: 'draft', arguments: args }, origin);
  db.execute("INSERT INTO reminders VALUES ('notification', 'saved', 0, 1)");

  deleteSession(db, session);
  finishGeneration(db, session, 'generation', { ...assistant, text: 'Late reply' });
  expect(searchMessages(db, 'synthetic OR late', null)).toEqual([]);
  for (const table of ['facts', 'proposals']) expect(db.execute(`SELECT * FROM ${table}`)).toEqual([]);
  expect(db.execute('SELECT session_id FROM agenda')).toEqual([{ session_id: null }]);
  expect(db.execute('SELECT id FROM reminders')).toEqual([{ id: 'notification' }]);
  expect(db.execute('SELECT id FROM documents')).toEqual([{ id: 'doc' }]);
  const remove = jest.fn<Promise<void>, [string]>().mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce();
  await drainFileDeletions(db, remove);
  expect(db.execute('SELECT * FROM file_deletions')).toEqual([{ path: 'attachment.txt' }]);
  await drainFileDeletions(db, remove);
  expect(remove.mock.calls).toEqual([['attachment.txt'], ['attachment.txt']]);
  expect(db.execute('SELECT * FROM file_deletions')).toEqual([]);
});

it('requires the current preview and returns the same committed receipt on repeated confirmation', () => {
  const commands = new CommandRegistry(db);
  const session = createSession(db);
  const model = { kind: 'model', sessionId: session } as const;
  const chat = { kind: 'chat', sessionId: session } as const;
  const manual = { kind: 'manual' } as const;
  const operation = { command: 'agenda.create', operationId: 'operation' } as const;
  expect(commands.propose({ ...operation, arguments: { title: 'Oops', localDate: '2026-02-30' } }, model).status)
    .toBe('needs clarification');
  const first = commands.propose({ ...operation, arguments: { title: 'First', localDate: '2026-02-28' } }, model);
  const edited = commands.propose({ ...operation, arguments: { title: 'Edited', localDate: '2026-02-28' } }, chat);
  if (first.status !== 'needs confirmation' || edited.status !== 'needs confirmation') throw new Error('Previews expected');
  expect(commands.confirm({ ...operation, revision: first.revision }, chat).status).toBe('error');
  const confirmation = { ...operation, revision: edited.revision };
  expect(commands.confirm(confirmation, model).status).toBe('error');
  expect(commands.confirm(confirmation, manual).status).toBe('error');
  expect(db.execute('SELECT * FROM agenda')).toEqual([]);
  const receipt = commands.confirm(confirmation, chat);
  expect(receipt).toEqual({ status: 'result', value: { id: 'operation', title: 'Edited', localDate: '2026-02-28' } });
  expect(commands.confirm(confirmation, chat)).toEqual(receipt);
  expect(db.execute('SELECT id FROM agenda')).toHaveLength(1);
});

it('stops the engine and prevents late generation writes when clearing from the orchestrator', async () => {
  const session = createSession(db);
  const agent = new AgentOrchestrator();
  const persistence = {
    begin: (id: string, message: UIMessage) => beginGeneration(db, session, id, message),
    write: (id: string, message: UIMessage) => writeMessage(db, session, id, message),
    finish: (id: string, message?: UIMessage) => finishGeneration(db, session, id, message),
    clear: () => { deleteSession(db, session); return persistence; },
    removeMessage: jest.fn(),
  };
  agent.restore([], persistence);
  let resolve!: (result: { text: string }) => void;
  const completion = jest.fn(() => new Promise<{ text: string }>(done => { resolve = done; }));
  const stopCompletion = jest.fn();
  agent.attachEngine({ completion, stopCompletion });
  const sending = agent.send('Clear this chat');
  agent.clear();
  resolve({ text: 'Late reply' });
  await sending;
  expect(stopCompletion).toHaveBeenCalledTimes(1);
  expect(agent.snapshot()).toEqual([]);
  expect(db.execute('SELECT * FROM messages')).toEqual([]);
});

it('paginates sessions with equal timestamps and stable message cursors', () => {
  for (const id of ['a', 'b', 'c']) createSession(db, id);
  db.execute('UPDATE sessions SET updated_at = 100');
  expect(sessionsBefore(db, null, 2).map(row => row.id)).toEqual(['c', 'b']);
  expect(sessionsBefore(db, { updatedAt: 100, id: 'b' }, 2).map(row => row.id)).toEqual(['a']);

  beginGeneration(db, 'a', 'first', user);
  finishGeneration(db, 'a', 'first', assistant);
  const [newest] = messagesBefore(db, 'a', null, 1);
  beginGeneration(db, 'a', 'second', { ...user, id: 'newer' });
  expect(messagesBefore(db, 'a', Number(newest.sequence), 10).map(row => row.id)).toEqual([user.id]);
});

it('ranks relevant results while excluding displayed turns only from the active chat', () => {
  for (const id of ['a', 'b']) createSession(db, id);
  beginGeneration(db, 'a', 'local', { ...user, id: 'recent', text: 'elm' });
  finishGeneration(db, 'a', 'local', { ...assistant, text: 'The fern is in the window.' });
  beginGeneration(db, 'b', 'remote', { ...user, id: 'recent', text: 'Fern fern fern window' });
  const exclusions = { sessionId: 'a', ids: ['recent'] };
  expect(searchMessages(db, 'fern window elm', 'a', 4, exclusions).map(row => row.id)).toEqual(['assistant']);
  expect(searchMessages(db, 'fern window elm', null, 4, exclusions).map(row => row.session_id)).toEqual(['b', 'a']);
});
