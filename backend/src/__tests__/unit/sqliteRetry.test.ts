// SPDX-License-Identifier: AGPL-3.0-or-later
// © 2026 Harald Weiss
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'kiut-sqlite-retry-'));
process.env.DATABASE_PATH = join(dir, 'database', 'database.sqlite');
process.env.NODE_ENV = 'production';

const { closeDatabase, getQuery, initDatabase } = await import('../../database/sqlite.js');

afterAll(async () => {
  await closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

describe('SQLite startup retry', () => {
  it('rejects queries after a failed startup and succeeds after a retry', async () => {
    await expect(initDatabase()).rejects.toThrow(/directory does not exist/i);
    // A failed startup must not lazily create an un-migrated database.
    await expect(getQuery('SELECT 1')).rejects.toThrow(/directory does not exist/i);

    mkdirSync(join(dir, 'database'));
    await initDatabase();
    expect(await getQuery('SELECT 1 AS ok')).toEqual({ ok: 1 });
  });
});
