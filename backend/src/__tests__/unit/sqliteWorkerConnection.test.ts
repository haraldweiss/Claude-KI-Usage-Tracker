// SPDX-License-Identifier: AGPL-3.0-or-later
// © 2026 Harald Weiss
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { SqliteWorkerConnection } from '../../database/sqliteWorkerConnection.js';

describe('SQLite worker failure', () => {
  it('rejects startup queries when SQLite cannot open the configured path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kiut-sqlite-startup-'));
    const worker = new Worker(new URL('../../database/sqliteWorker.ts', import.meta.url), {
      execArgv: [],
      workerData: { databasePath: join(dir, 'missing-parent', 'database.sqlite') },
    });
    const connection = new SqliteWorkerConnection(worker);
    try {
      await expect(connection.get('SELECT 1')).rejects.toThrow('Cannot open database because the directory does not exist');
    } finally {
      await connection.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects all pending and later queries after an unexpected worker exit', async () => {
    const worker = new Worker(`
      const { parentPort } = require('node:worker_threads');
      parentPort.once('message', () => process.exit(7));
    `, { eval: true, execArgv: [] });
    const connection = new SqliteWorkerConnection(worker);
    try {
      const first = connection.get('SELECT 1');
      const second = connection.get('SELECT 2');
      await expect(Promise.allSettled([first, second])).resolves.toEqual([
        { status: 'rejected', reason: expect.objectContaining({ message: 'SQLite worker exited (code 7)' }) },
        { status: 'rejected', reason: expect.objectContaining({ message: 'SQLite worker exited (code 7)' }) },
      ]);
      await expect(connection.get('SELECT 3')).rejects.toThrow('SQLite worker exited (code 7)');
    } finally {
      await connection.close();
    }
  });
});
