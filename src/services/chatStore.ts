import type { UIMessage } from '../agent/orchestrator';
import { transaction, type Database, type SqlRow } from './database';
import { visibleReply } from './replyText';

export const IMPORTED_CHAT = 'imported-chat-v1';

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function readMessage(row: SqlRow): UIMessage {
  return {
    id: String(row.id),
    role: row.role === 'user' ? 'user' : 'assistant',
    text: String(row.text),
    ...(row.stopped === null ? {} : { stopped: Boolean(row.stopped) }),
    ...(row.tokens_per_second === null ? {} : { tokPerSec: Number(row.tokens_per_second) }),
    ...(typeof row.citations === 'string' && row.citations !== '[]' ? { citations: JSON.parse(row.citations) as string[] } : {}),
    ...((row.card_kind === 'agenda' || row.card_kind === 'checklist' || row.card_kind === 'chart') && typeof row.card_target === 'string'
      ? { card: { kind: row.card_kind, id: row.card_target } } : {}),
  };
}

export function messageValues(message: UIMessage) {
  return [
    message.id, message.role, message.text,
    message.stopped === undefined ? null : Number(message.stopped),
    message.tokPerSec ?? null,
  ];
}

export function createSession(db: Database, id = newId(), title = 'New chat', workspace: string | null = null) {
  db.execute('INSERT INTO sessions(id, title, updated_at, workspace_id) VALUES (?, ?, ?, ?)', [id, title, Date.now(), workspace]);
  return id;
}

export function getPreference(db: Database, key: string): string | null {
  return db.execute('SELECT value FROM preferences WHERE key = ?', [key])[0]?.value as string ?? null;
}

export function setPreference(db: Database, key: string, value: string) {
  db.execute(`INSERT INTO preferences(key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, value]);
}

export function messagesBefore(db: Database, sessionId: string, before: number | null, limit: number) {
  return db.execute(`SELECT sequence, id, role, text, stopped, tokens_per_second,
      (SELECT json_group_array(excerpt_id) FROM (
        SELECT excerpt_id FROM message_citations WHERE message_sequence = messages.sequence ORDER BY position
      )) AS citations,
      (SELECT kind FROM message_cards WHERE message_sequence = messages.sequence) AS card_kind,
      (SELECT target_id FROM message_cards WHERE message_sequence = messages.sequence) AS card_target
    FROM messages
    WHERE session_id = ? AND sequence < coalesce(?, 9223372036854775807)
    ORDER BY sequence DESC LIMIT ?`, [sessionId, before, Math.min(100, Math.max(1, limit))]);
}

export interface SessionCursor {
  updatedAt: number;
  id: string;
}

export function sessionsBefore(db: Database, before: SessionCursor | null, limit: number, workspace?: string | null) {
  const conditions = [
    ...(workspace === undefined ? [] : ['workspace_id IS ?']),
    ...(before ? ['(updated_at, id) < (?, ?)'] : []),
  ];
  return db.execute(`SELECT id, title, updated_at FROM sessions
    ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''}
    ORDER BY updated_at DESC, id DESC LIMIT ?`,
    [...(workspace === undefined ? [] : [workspace]), ...(before ? [before.updatedAt, before.id] : []), limit]);
}

export function searchMessages(db: Database, query: string, sessionId: string | null, limit = 4,
  exclusions: { sessionId: string; ids: string[] } | undefined = undefined, workspace?: string | null) {
  const terms = query.normalize('NFC').match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0, 24);
  if (!terms?.length) return [];
  const excludeRecent = exclusions?.ids.length ? `AND (m.session_id <> ? OR m.id NOT IN (${exclusions.ids.map(() => '?').join(', ')}))` : '';
  return db.execute(`SELECT m.sequence, m.session_id, m.id, m.role, m.text,
    snippet(message_search, 0, '', '', ' … ', 28) AS excerpt
    FROM message_search JOIN messages m ON m.sequence = message_search.rowid
    WHERE message_search MATCH ? AND (? IS NULL OR m.session_id = ?)
    ${workspace === undefined ? '' : 'AND m.session_id IN (SELECT id FROM sessions WHERE workspace_id IS ?)'}
    ${excludeRecent}
    ORDER BY rank, m.sequence DESC LIMIT ?`,
    [terms.map(term => `"${term}"`).join(' OR '), sessionId, sessionId,
      ...(workspace === undefined ? [] : [workspace]),
      ...(excludeRecent && exclusions ? [exclusions.sessionId, ...exclusions.ids] : []),
      Math.min(100, Math.max(1, limit))]);
}

export function beginGeneration(db: Database, sessionId: string, generationId: string, user: UIMessage) {
  transaction(db, () => {
    const started = db.execute(`UPDATE sessions SET generation_id = ?, updated_at = ?,
      title = CASE WHEN title = 'New chat' THEN ? ELSE title END
      WHERE id = ? AND generation_id IS NULL RETURNING id`,
      [generationId, Date.now(), user.text.slice(0, 80), sessionId]);
    if (!started.length) throw new Error('Chat generation could not start');
    writeMessage(db, sessionId, generationId, user);
  });
}

export function writeMessage(db: Database, sessionId: string, generationId: string, message: UIMessage) {
  const text = message.role === 'assistant' ? visibleReply(message.text).trim() : message.text;
  if (!text.trim()) return;
  const row = db.execute(`INSERT INTO messages(id, role, text, stopped, tokens_per_second, session_id, generation_id)
    SELECT ?, ?, ?, ?, ?, id, generation_id FROM sessions WHERE id = ? AND generation_id = ?
    ON CONFLICT(session_id, id) DO UPDATE SET text = excluded.text, stopped = excluded.stopped,
      tokens_per_second = excluded.tokens_per_second
    WHERE messages.generation_id = excluded.generation_id RETURNING sequence`,
    [...messageValues({ ...message, text }), sessionId, generationId])[0];
  if (row && message.citations) {
    message.citations.slice(0, 4).forEach((id, index) => {
      db.execute(`INSERT OR IGNORE INTO message_citations(message_sequence, excerpt_id, position)
        SELECT ?, id, ? FROM excerpts WHERE id = ?`, [row.sequence, index, id]);
    });
  }
  if (row && message.card && 'id' in message.card) {
    db.execute('INSERT OR REPLACE INTO message_cards(message_sequence, kind, target_id) VALUES (?, ?, ?)',
      [row.sequence, message.card.kind, message.card.id]);
  }
}

export function finishGeneration(db: Database, sessionId: string, generationId: string, message?: UIMessage) {
  transaction(db, () => {
    if (message) writeMessage(db, sessionId, generationId, message);
    db.execute(`UPDATE sessions SET generation_id = NULL WHERE id = ? AND generation_id = ?`,
      [sessionId, generationId]);
  });
}

export function recoverGenerations(db: Database) {
  transaction(db, () => {
    db.execute(`UPDATE messages SET stopped = 1 WHERE role = 'assistant' AND generation_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM sessions s WHERE s.id = messages.session_id
        AND s.generation_id = messages.generation_id)`);
    db.execute('UPDATE sessions SET generation_id = NULL WHERE generation_id IS NOT NULL');
  });
}

export function deleteSession(db: Database, sessionId: string, replacementId?: string) {
  return transaction(db, () => {
    const workspace = replacementId ? db.execute('SELECT workspace_id FROM sessions WHERE id = ?', [sessionId])[0]?.workspace_id : null;
    db.execute('UPDATE sessions SET generation_id = NULL WHERE id = ?', [sessionId]);
    db.execute('DELETE FROM sessions WHERE id = ?', [sessionId]);
    db.execute("DELETE FROM preferences WHERE key = 'activeSession' AND value = ?", [sessionId]);
    if (replacementId) {
      createSession(db, replacementId, 'New chat', typeof workspace === 'string' ? workspace : null);
      setPreference(db, 'activeSession', replacementId);
    }
  });
}

export async function drainFileDeletions(db: Database, remove: (path: string) => Promise<void>) {
  for (const { path } of db.execute('SELECT path FROM file_deletions')) {
    try {
      await remove(String(path));
      db.execute('DELETE FROM file_deletions WHERE path = ?', [path]);
    } catch {
      // Keep failed removals in the durable queue for the next drain.
    }
  }
  db.execute('PRAGMA wal_checkpoint(TRUNCATE)');
}
