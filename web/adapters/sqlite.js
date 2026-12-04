import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

let preview;

export function initializePreviewDatabase() {
  preview ??= sqlite3InitModule();
  return preview.then(module => { sqlite = module; });
}

let sqlite;
export function open() {
  if (!sqlite) throw new Error('The preview database is not ready.');
  const db = new sqlite.oo1.DB(':memory:', 'c');
  return {
    executeSync(sql, parameters = []) {
      const options = { rowMode: 'object', returnValue: 'resultRows' };
      if (parameters.length) options.bind = parameters;
      return { rows: db.exec(sql, options) };
    },
    close: () => db.close(),
  };
}
