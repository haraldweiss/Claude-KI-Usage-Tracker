// SPDX-License-Identifier: AGPL-3.0-or-later
// © 2026 Harald Weiss
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';

const dir = mkdtempSync(join(tmpdir(), 'kiut-sqlite-'));
const databasePath = join(dir, 'database.sqlite');
process.env.DATABASE_PATH = databasePath;
process.env.NODE_ENV = 'production';

const { closeDatabase, initDatabase, getQuery, allQuery, runQuery } =
  await import('../../database/sqlite.js');
const { createApp } = await import('../../app.js');

afterAll(async () => {
  await closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

describe('SQLite connection', () => {
  beforeAll(async () => {
    // Older databases lack the additive usage columns and use the original
    // pricing source. Opening them must run the same migrations as production.
    const fixture = new DatabaseSync(databasePath);
    try {
      fixture.exec(`
        CREATE TABLE usage_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT, model TEXT NOT NULL, input_tokens INTEGER NOT NULL,
          output_tokens INTEGER NOT NULL, total_tokens INTEGER NOT NULL, cost REAL,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP, conversation_id TEXT, source TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO usage_records (model, input_tokens, output_tokens, total_tokens) VALUES ('fixture', 5, 6, 11);
        CREATE TABLE pricing (
          id INTEGER PRIMARY KEY AUTOINCREMENT, model TEXT NOT NULL UNIQUE,
          input_price REAL NOT NULL, output_price REAL NOT NULL, last_updated DATETIME, source TEXT
        );
        INSERT INTO pricing (model, input_price, output_price, source) VALUES ('fixture', 1, 2, 'anthropic');
      `);
    } finally {
      fixture.close();
    }
    await Promise.all([initDatabase(), initDatabase()]);
  });

  it('opens an older database, preserves rows and applies startup migrations and pragmas', async () => {
    expect(await getQuery('PRAGMA journal_mode')).toEqual({ journal_mode: 'wal' });
    expect(await getQuery('PRAGMA synchronous')).toEqual({ synchronous: 1 });
    expect(await getQuery('PRAGMA busy_timeout')).toEqual({ timeout: 10000 });
    expect(await getQuery('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    expect(await getQuery('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' });
    expect(await getQuery('SELECT model, total_tokens, user_id, success_status FROM usage_records'))
      .toEqual({ model: 'fixture', total_tokens: 11, user_id: 1, success_status: 'unknown' });
    expect(await getQuery('SELECT model, input_price, source FROM pricing'))
      .toEqual({ model: 'fixture', input_price: 1, source: 'auto' });
    expect(await getQuery('SELECT COUNT(*) AS count FROM plan_history')).toEqual({ count: 1 });
    expect(await allQuery('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('preserves positional bindings, BLOBs, empty result shapes and run metadata', async () => {
    await runQuery('CREATE TABLE IF NOT EXISTS binding_fixture (id INTEGER PRIMARY KEY, a, b, c, d)');
    const blob = Buffer.from([0, 128, 255]);
    expect(await runQuery('INSERT INTO binding_fixture VALUES (?, ?, ?, ?, ?)', [17, true, undefined, null, blob]))
      .toEqual({ lastID: 17, changes: 1 });
    const row = await getQuery<{ a: number; b: null; c: null; d: Buffer; type: string }>(
      'SELECT a, b, c, d, typeof(a) AS type FROM binding_fixture'
    );
    expect(row).toEqual({ a: 1, b: null, c: null, d: blob, type: 'integer' });
    expect(Buffer.isBuffer(row?.d)).toBe(true);
    expect(await runQuery('UPDATE binding_fixture SET a = ?', [false])).toEqual({ lastID: 17, changes: 1 });
    expect(await runQuery('UPDATE binding_fixture SET a = 1 WHERE id = 999')).toEqual({ lastID: 17, changes: 0 });
    expect(await getQuery('SELECT * FROM binding_fixture WHERE id = 999')).toBeUndefined();
    expect(await allQuery('SELECT * FROM binding_fixture WHERE id = 999')).toEqual([]);

    // BigInt stays numeric; unsupported objects fail loudly instead of being
    // coerced to text.
    await runQuery('UPDATE binding_fixture SET b = ? WHERE id = 17', [10n]);
    expect(await getQuery('SELECT b, typeof(b) AS type FROM binding_fixture WHERE id = 17'))
      .toEqual({ b: 10, type: 'integer' });
    await expect(runQuery('SELECT ? AS value', [{ nested: true }]))
      .rejects.toThrow('Unsupported SQLite parameter type');
  });

  it('keeps HTTP health responsive while a second connection holds the write lock', async () => {
    // Separate processes avoid two SQLite libraries sharing POSIX file locks
    // and independently tracking connections inside the Jest process.
    const writer = spawn(process.execPath, ['--input-type=module', '-e', `
      import { DatabaseSync } from 'node:sqlite';
      const database = new DatabaseSync(process.argv[1]);
      database.exec('BEGIN IMMEDIATE');
      process.on('message', () => {
        database.exec('ROLLBACK');
        database.close();
        process.disconnect();
      });
      process.send('locked');
    `, databasePath], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const writerExited = once(writer, 'exit');

    let pending: ReturnType<typeof runQuery> | undefined;
    try {
      expect(await Promise.race([once(writer, 'message'), writerExited])).toEqual(['locked']);
      let settled = false;
      pending = runQuery("UPDATE pricing SET input_price = 3 WHERE model = 'fixture'").finally(() => {
        settled = true;
      });
      void pending.catch(() => undefined);
      await delay(50);
      expect((await request(createApp()).get('/api/health')).status).toBe(200);
      expect(settled).toBe(false);
    } finally {
      if (writer.connected) writer.send('release');
      await writerExited;
    }
    expect(await pending).toMatchObject({ changes: 1 });
  }, 15_000);

  it('can reopen a completed close and read the same storage through the SQLite file format', async () => {
    const pending = runQuery("UPDATE pricing SET input_price = 4 WHERE model = 'fixture'");
    const closed = Promise.all([closeDatabase(), closeDatabase()]);
    await expect(getQuery('SELECT 1')).rejects.toThrow('SQLite connection is closing');
    await expect(pending).resolves.toMatchObject({ changes: 1 });
    await closed;
    await expect(getQuery('SELECT 1')).rejects.toThrow('SQLite connection is closed');
    const reader = new DatabaseSync(databasePath, { readOnly: true });
    try {
      expect(reader.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      expect(reader.prepare("SELECT input_price FROM pricing WHERE model = 'fixture'").get())
        .toEqual({ input_price: 4 });
      expect(reader.prepare("SELECT COUNT(*) AS count FROM usage_records WHERE model = 'fixture'").get())
        .toEqual({ count: 1 });
    } finally {
      reader.close();
    }
    await initDatabase();
    expect(await getQuery('SELECT COUNT(*) AS count FROM plan_history')).toEqual({ count: 1 });
  });
});
