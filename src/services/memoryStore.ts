import { newId } from './chatStore';
import type { Database } from './database';
import type { RecallExcerpt } from '../agent/memory';

export class MemoryStore {
  constructor(private db: Database) {}

  list() {
    return this.db.execute(`SELECT e.id, e.text, e.updated_at, s.title AS source
      FROM memory_entries e LEFT JOIN messages m ON m.sequence = e.message_sequence
      LEFT JOIN sessions s ON s.id = m.session_id
      ORDER BY e.updated_at DESC, e.id DESC LIMIT 100`).map(row => ({
      id: String(row.id), text: String(row.text), source: typeof row.source === 'string' ? row.source : null,
    }));
  }

  save(text: string, id?: string, operationId?: string) {
    const value = text.trim();
    if (!value || value.length > 4000) throw new Error('Enter a note of up to 4,000 characters.');
    if (id) {
      const changed = this.db.execute('UPDATE memory_entries SET text = ?, updated_at = ? WHERE id = ? RETURNING id',
        [value, Date.now(), id]);
      if (!changed.length) throw new Error('This memory was deleted.');
      return id;
    }
    const nextId = operationId ?? newId();
    this.db.execute('INSERT INTO memory_entries(id, text, updated_at) VALUES (?, ?, ?)', [nextId, value, Date.now()]);
    return nextId;
  }

  remember(sessionId: string, messageId: string) {
    const row = this.db.execute(`INSERT INTO memory_entries(id, text, updated_at, message_sequence)
      SELECT ?, substr(text, 1, 4000), ?, sequence FROM messages WHERE session_id = ? AND id = ? AND role = 'user'
      ON CONFLICT(message_sequence) DO NOTHING RETURNING id`, [newId(), Date.now(), sessionId, messageId])[0];
    if (row) return true;
    const saved = this.db.execute(`SELECT e.id FROM memory_entries e JOIN messages m ON m.sequence = e.message_sequence
      WHERE m.session_id = ? AND m.id = ?`, [sessionId, messageId]);
    if (!saved.length) throw new Error('This message is unavailable.');
    return false;
  }

  remove(id: string) {
    this.db.execute('DELETE FROM memory_entries WHERE id = ?', [id]);
    this.db.execute('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  search(input: string, sessionId: string, crossChat: boolean, workspace: string | null = null): RecallExcerpt[] {
    const terms = input.normalize('NFC').match(/[\p{L}\p{N}\p{M}]{2,}/gu)?.slice(0, 24);
    if (!terms?.length) return [];
    return this.db.execute(`SELECT e.id, snippet(memory_search, 0, '', '', ' … ', 32) AS excerpt
      FROM memory_search JOIN memory_entries e ON e.rowid = memory_search.rowid
      LEFT JOIN messages m ON m.sequence = e.message_sequence
      LEFT JOIN sessions s ON s.id = m.session_id
      WHERE memory_search MATCH ? AND (e.message_sequence IS NULL OR (? AND s.workspace_id IS ?) OR m.session_id = ?)
      ORDER BY rank, e.updated_at DESC LIMIT 3`,
    [[...new Set(terms)].map(term => `"${term}"`).join(' OR '), Number(crossChat), workspace, sessionId])
      .map(row => ({ source: `memory/${row.id}`, text: String(row.excerpt).slice(0, 480) }));
  }
}
