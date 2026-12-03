// SPDX-License-Identifier: AGPL-3.0-or-later
// © 2026 Harald Weiss
export type SqliteParameter = string | number | bigint | Uint8Array | null;
export type SqliteRow = Record<string, string | number | Uint8Array | null>;

export interface DatabaseQueryResult {
  lastID: number;
  changes: number;
}

export type SqliteOperation =
  | { kind: 'run' | 'get' | 'all'; sql: string; params: SqliteParameter[] }
  | { kind: 'transaction'; sql: string; rows: SqliteParameter[][] }
  | { kind: 'close' };

export interface SqliteRequest {
  id: number;
  operation: SqliteOperation;
}

interface SqliteErrorDetails {
  name: string;
  message: string;
  stack?: string;
  code?: string;
}

export type SqliteReply =
  | { id: number; ok: true; result: DatabaseQueryResult | SqliteRow | SqliteRow[] | undefined }
  | { id: number; ok: false; error: SqliteErrorDetails };
