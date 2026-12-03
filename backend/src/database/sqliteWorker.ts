// SPDX-License-Identifier: AGPL-3.0-or-later
// © 2026 Harald Weiss
import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import type { SqliteOperation, SqliteParameter, SqliteReply, SqliteRequest, SqliteRow } from './sqliteProtocol.js';

if (!parentPort) throw new Error('SQLite worker requires a parent port');
const port = parentPort;
const { databasePath } = workerData as { databasePath: string };

const database = new Database(databasePath, { timeout: 10000 });
database.pragma('foreign_keys = ON');
const journalMode = database.pragma('journal_mode = WAL', { simple: true });
database.pragma('synchronous = NORMAL');
console.log(`[db] journal_mode=${journalMode} busy_timeout=10000 synchronous=NORMAL`);

function bindings(params: SqliteParameter[]): SqliteParameter[] {
  // Worker messages clone Buffers as Uint8Array. The SQLite addon accepts Buffer.
  return params.map(param => param instanceof Uint8Array ? Buffer.from(param) : param);
}

function execute(operation: SqliteOperation): Extract<SqliteReply, { ok: true }>['result'] {
  switch (operation.kind) {
    case 'run': {
      const result = database.prepare(operation.sql).run(bindings(operation.params));
      return { lastID: Number(result.lastInsertRowid), changes: result.changes };
    }
    case 'get':
      return database.prepare<unknown[], SqliteRow>(operation.sql).get(bindings(operation.params));
    case 'all':
      return database.prepare<unknown[], SqliteRow>(operation.sql).all(bindings(operation.params));
    case 'transaction': {
      const statement = database.prepare(operation.sql);
      database.transaction(() => {
        for (const params of operation.rows) {
          statement.run(bindings(params));
        }
      })();
      return undefined;
    }
    case 'close':
      database.close();
      return undefined;
  }
}

port.on('message', ({ id, operation }: SqliteRequest) => {
  let reply: SqliteReply;
  try {
    reply = { id, ok: true, result: execute(operation) };
  } catch (caught) {
    const error = caught instanceof Error ? caught : new Error(String(caught));
    reply = {
      id,
      ok: false,
      error: {
        name: error.name,
        message: error.message,
        stack: error.stack,
        code: 'code' in error && typeof error.code === 'string' ? error.code : undefined,
      },
    };
  }
  port.postMessage(reply);
  if (operation.kind === 'close') port.close();
});
