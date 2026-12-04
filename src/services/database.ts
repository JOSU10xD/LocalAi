export type SqlValue = string | number | null;
export type SqlRow = Record<string, SqlValue>;

export interface Database {
  execute(sql: string, parameters?: SqlValue[]): SqlRow[];
}

export function transaction<T>(db: Database, run: () => T): T {
  db.execute('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.execute('COMMIT');
    return result;
  } catch (error) {
    db.execute('ROLLBACK');
    throw error;
  }
}

const schema = [
  'CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY)',
  'CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at INTEGER NOT NULL,
    generation_id TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    sequence INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL, stopped INTEGER, tokens_per_second REAL, generation_id TEXT,
    UNIQUE (session_id, id)
  )`,
  'CREATE INDEX IF NOT EXISTS messages_by_session ON messages(session_id, sequence)',
  'CREATE INDEX IF NOT EXISTS recent_sessions ON sessions(updated_at DESC, id DESC)',
  `CREATE TABLE IF NOT EXISTS file_deletions (path TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS owned_files (
    id TEXT PRIMARY KEY, session_id TEXT REFERENCES sessions ON DELETE CASCADE,
    path TEXT NOT NULL UNIQUE CHECK (
      length(path) > 0 AND path NOT IN ('.', '..') AND instr(path, '/') = 0
      AND instr(path, char(92)) = 0
    ), checksum TEXT NOT NULL
  )`,
  `CREATE TRIGGER IF NOT EXISTS reject_pending_file_path BEFORE INSERT ON owned_files
    WHEN EXISTS (SELECT 1 FROM file_deletions WHERE path = new.path)
    BEGIN SELECT RAISE(ABORT, 'File deletion pending'); END`,
  `CREATE TRIGGER IF NOT EXISTS queue_file_deletion AFTER DELETE ON owned_files
    BEGIN INSERT INTO file_deletions (path) VALUES (old.path); END`,
  `CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES owned_files ON DELETE CASCADE,
    title TEXT NOT NULL, source_url TEXT, effective_date TEXT, checked_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS excerpts (
    id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents ON DELETE CASCADE,
    locator TEXT NOT NULL, text TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS document_checks (
    source_url TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents ON DELETE CASCADE,
    checked_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS document_weather (
    document_id TEXT PRIMARY KEY REFERENCES documents ON DELETE CASCADE,
    issued_at INTEGER NOT NULL, valid_from INTEGER NOT NULL, valid_through INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS message_citations (
    message_sequence INTEGER NOT NULL REFERENCES messages ON DELETE CASCADE,
    excerpt_id TEXT NOT NULL REFERENCES excerpts ON DELETE CASCADE,
    position INTEGER NOT NULL, PRIMARY KEY (message_sequence, excerpt_id)
  )`,
  'CREATE INDEX IF NOT EXISTS excerpts_by_document ON excerpts(document_id)',
  'CREATE INDEX IF NOT EXISTS documents_by_source ON documents(source_url, checked_at DESC)',
  'CREATE VIRTUAL TABLE IF NOT EXISTS excerpt_search USING fts5(text)',
  "INSERT INTO excerpt_search(excerpt_search, rank) VALUES ('secure-delete', 1)",
  `CREATE TRIGGER IF NOT EXISTS index_excerpt AFTER INSERT ON excerpts
    BEGIN INSERT INTO excerpt_search(rowid, text) VALUES (new.rowid, new.text); END`,
  `CREATE TRIGGER IF NOT EXISTS unindex_excerpt AFTER DELETE ON excerpts
    BEGIN DELETE FROM excerpt_search WHERE rowid = old.rowid; END`,
  `CREATE TABLE IF NOT EXISTS facts (
    id TEXT PRIMARY KEY, session_id TEXT REFERENCES sessions ON DELETE CASCADE,
    message_sequence INTEGER REFERENCES messages ON DELETE CASCADE,
    excerpt_id TEXT REFERENCES excerpts ON DELETE CASCADE,
    text TEXT NOT NULL, CHECK (message_sequence IS NOT NULL OR excerpt_id IS NOT NULL)
  )`,
  `CREATE TABLE IF NOT EXISTS proposals (
    id TEXT PRIMARY KEY, session_id TEXT REFERENCES sessions ON DELETE CASCADE,
    command TEXT NOT NULL, origin TEXT NOT NULL, arguments TEXT NOT NULL, revision TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS receipts (
    id TEXT PRIMARY KEY, command TEXT NOT NULL, result TEXT NOT NULL, origin TEXT NOT NULL,
    session_id TEXT REFERENCES sessions ON DELETE SET NULL, revision TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agenda (
    id TEXT PRIMARY KEY, session_id TEXT REFERENCES sessions ON DELETE SET NULL,
    title TEXT NOT NULL, instant INTEGER, timezone TEXT, local_date TEXT,
    CHECK ((instant IS NOT NULL AND timezone IS NOT NULL AND local_date IS NULL)
      OR (instant IS NULL AND timezone IS NULL AND local_date IS NOT NULL))
  )`,
  `CREATE TABLE IF NOT EXISTS reminders (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL UNIQUE REFERENCES agenda ON DELETE CASCADE,
    due_at INTEGER NOT NULL, enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))
  )`,
  `CREATE TABLE IF NOT EXISTS checklists (
    id TEXT PRIMARY KEY, title TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS checklist_items (
    sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE,
    checklist_id TEXT NOT NULL REFERENCES checklists ON DELETE CASCADE,
    text TEXT NOT NULL, done INTEGER NOT NULL CHECK (done IN (0, 1))
  )`,
  'CREATE INDEX IF NOT EXISTS checklist_order ON checklist_items(checklist_id, sequence)',
  `CREATE VIRTUAL TABLE IF NOT EXISTS message_search USING fts5(text)`,
  `INSERT INTO message_search(message_search, rank) VALUES ('secure-delete', 1)`,
  `CREATE TRIGGER IF NOT EXISTS index_message AFTER INSERT ON messages
    BEGIN INSERT INTO message_search(rowid, text) VALUES (new.sequence, new.text); END`,
  `CREATE TRIGGER IF NOT EXISTS reindex_message AFTER UPDATE OF text ON messages
    BEGIN UPDATE message_search SET text = new.text WHERE rowid = new.sequence; END`,
  `CREATE TRIGGER IF NOT EXISTS unindex_message AFTER DELETE ON messages
    BEGIN DELETE FROM message_search WHERE rowid = old.sequence; END`,
];

export function initializeDatabase(db: Database) {
  db.execute('PRAGMA foreign_keys = ON');
  db.execute('PRAGMA journal_mode = WAL');
  db.execute('PRAGMA secure_delete = ON');
  transaction(db, () => {
    schema.forEach(sql => db.execute(sql));
    const version = Number(db.execute('PRAGMA user_version')[0]?.user_version ?? 0);
    if (version < 1) {
      db.execute(`CREATE TABLE memory_entries (
        id TEXT PRIMARY KEY, text TEXT NOT NULL, updated_at INTEGER NOT NULL,
        message_sequence INTEGER UNIQUE REFERENCES messages ON DELETE CASCADE
      )`);
      db.execute('CREATE VIRTUAL TABLE memory_search USING fts5(text)');
      db.execute("INSERT INTO memory_search(memory_search, rank) VALUES ('secure-delete', 1)");
      db.execute(`CREATE TRIGGER index_memory AFTER INSERT ON memory_entries
        BEGIN INSERT INTO memory_search(rowid, text) VALUES (new.rowid, new.text); END`);
      db.execute(`CREATE TRIGGER reindex_memory AFTER UPDATE OF text ON memory_entries
        BEGIN UPDATE memory_search SET text = new.text WHERE rowid = new.rowid; END`);
      db.execute(`CREATE TRIGGER unindex_memory AFTER DELETE ON memory_entries
        BEGIN DELETE FROM memory_search WHERE rowid = old.rowid; END`);
      db.execute(`CREATE TABLE message_cards (
        message_sequence INTEGER PRIMARY KEY REFERENCES messages ON DELETE CASCADE,
        kind TEXT NOT NULL, target_id TEXT NOT NULL
      )`);
      db.execute('PRAGMA user_version = 1');
    }
    if (version < 2) {
      db.execute(`CREATE TABLE document_validators (
        source_url TEXT PRIMARY KEY, location TEXT NOT NULL,
        document_id TEXT NOT NULL REFERENCES documents ON DELETE CASCADE,
        etag TEXT, modified TEXT
      )`);
      db.execute('PRAGMA user_version = 2');
    }
    if (version < 3) {
      db.execute(`CREATE TABLE charts (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
        points TEXT NOT NULL
      )`);
      db.execute('PRAGMA user_version = 3');
    }
    if (version < 4) {
      db.execute('CREATE TABLE workspaces (id TEXT PRIMARY KEY, title TEXT NOT NULL)');
      db.execute('ALTER TABLE sessions ADD COLUMN workspace_id TEXT REFERENCES workspaces ON DELETE SET NULL');
      db.execute('CREATE INDEX sessions_by_workspace ON sessions(workspace_id, updated_at DESC, id DESC)');
      db.execute('PRAGMA user_version = 4');
    }
  });
}

export function verifyFts(db: Database) {
  transaction(db, () => {
    db.execute('CREATE VIRTUAL TABLE temp.fts_probe USING fts5(text)');
    db.execute("INSERT INTO fts_probe(fts_probe, rank) VALUES ('secure-delete', 1)");
    db.execute("INSERT INTO fts_probe(text) VALUES ('verdanthandoff')");
    const query = 'SELECT rowid FROM fts_probe WHERE fts_probe MATCH ?';
    if (db.execute(query, ['verdanthandoff']).length !== 1) throw new Error('FTS5 search failed');
    db.execute('DELETE FROM fts_probe');
    if (db.execute(query, ['verdanthandoff']).length) throw new Error('FTS5 deletion failed');
    db.execute('DROP TABLE fts_probe');
  });
}
