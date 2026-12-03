// SPDX-License-Identifier: AGPL-3.0-or-later
// © 2026 Harald Weiss
import type { Worker } from 'node:worker_threads';
import type { DatabaseQueryResult, SqliteOperation, SqliteParameter, SqliteReply, SqliteRow } from './sqliteProtocol.js';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

function encodeParameter(value: unknown): SqliteParameter {
  if (typeof value === 'string') return value;
  if (typeof value === 'bigint') return value;
  // sqlite3 bound signed 32-bit JS numbers (including booleans) as INTEGER
  // and other numbers as REAL. better-sqlite3 binds JS numbers as REAL.
  if (typeof value === 'number') return (value | 0) === value ? BigInt(value) : value;
  if (typeof value === 'boolean') return value ? 1n : 0n;
  if (Buffer.isBuffer(value)) return value;
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value instanceof Date) return value.getTime();
  if (value === undefined || value === null) return null;
  // sqlite3 rejected unsupported values instead of silently storing text.
  throw new TypeError(`Unsupported SQLite parameter type: ${Object.prototype.toString.call(value)}`);
}

function encodeParameters(params: unknown[]): SqliteParameter[] {
  // Array.from visits sparse slots. sqlite3 treated those as unbound (NULL).
  return Array.from(params, encodeParameter);
}

function decodeRow<T>(row: SqliteRow): T {
  return Object.fromEntries(
    Object.entries(row).map(([name, value]) => [name, value && typeof value === 'object' ? Buffer.from(value) : value])
  ) as T;
}

export class SqliteWorkerConnection {
  private readonly pending = new Map<number, PendingRequest>();
  private readonly exited: Promise<void>;
  private nextId = 0;
  private failure?: Error;
  private closing?: Promise<void>;

  constructor(private readonly worker: Worker) {
    this.exited = new Promise(resolve => {
      worker.once('exit', code => {
        if (code !== 0 || !this.closing || this.pending.size > 0) {
          this.fail(new Error(`SQLite worker exited (code ${code})`));
        }
        resolve();
      });
    });
    worker.on('error', error => {
      const message = typeof error === 'object' && error !== null && 'message' in error &&
        typeof error.message === 'string' ? error.message : 'SQLite worker failed';
      this.fail(error instanceof Error ? error : new Error(message, { cause: error }));
    });
    worker.on('messageerror', error => {
      this.fail(error);
      void worker.terminate();
    });
    worker.on('message', (reply: SqliteReply) => {
      const pending = this.pending.get(reply.id);
      if (!pending) return;
      this.pending.delete(reply.id);
      if (this.pending.size === 0 && !this.closing) worker.unref();
      if (reply.ok) {
        pending.resolve(reply.result);
      } else {
        const { name, message, stack, code } = reply.error;
        const error = Object.assign(new Error(message), { name, code });
        if (stack) error.stack = stack;
        pending.reject(error);
      }
    });
    worker.unref();
  }

  private fail(error: Error): void {
    this.failure ??= error;
    for (const pending of this.pending.values()) {
      pending.reject(this.failure);
    }
    this.pending.clear();
  }

  private request<T>(operation: SqliteOperation): Promise<T> {
    return new Promise((resolve, reject) => {
      if (this.failure) {
        reject(this.failure);
        return;
      }
      if (this.closing) {
        reject(new Error('SQLite connection is closing'));
        return;
      }
      const id = this.nextId++;
      this.pending.set(id, { resolve: value => resolve(value as T), reject });
      this.worker.ref();
      try {
        this.worker.postMessage({ id, operation });
      } catch (error) {
        this.pending.delete(id);
        if (this.pending.size === 0) this.worker.unref();
        reject(error);
      }
    });
  }

  async run(sql: string, params: unknown[] = []): Promise<DatabaseQueryResult> {
    return this.request({ kind: 'run', sql, params: encodeParameters(params) });
  }

  async get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    const row = await this.request<SqliteRow | undefined>({ kind: 'get', sql, params: encodeParameters(params) });
    return row === undefined ? undefined : decodeRow<T>(row);
  }

  async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const rows = await this.request<SqliteRow[]>({ kind: 'all', sql, params: encodeParameters(params) });
    return rows.map(decodeRow<T>);
  }

  async transaction(sql: string, rows: unknown[][]): Promise<void> {
    await this.request({ kind: 'transaction', sql, rows: rows.map(encodeParameters) });
  }

  close(): Promise<void> {
    if (!this.closing) {
      this.closing = this.failure ? this.exited : this.request<void>({ kind: 'close' }).finally(() => this.exited);
    }
    return this.closing;
  }
}
