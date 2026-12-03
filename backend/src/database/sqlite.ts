// SPDX-License-Identifier: AGPL-3.0-or-later
// © 2026 Harald Weiss
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { ModelAnalysisInsert } from '../types/index.js';
import type { DatabaseQueryResult } from './sqliteProtocol.js';
import { SqliteWorkerConnection } from './sqliteWorkerConnection.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, '../../database.sqlite');

let connection: SqliteWorkerConnection | undefined;
let initialization: Promise<void> | undefined;
let initializationFailure: Error | undefined;
let closing: Promise<void> | undefined;
let closed = false;

function getConnection(): SqliteWorkerConnection {
  if (!connection) {
    // tsx and Jest execute the source module. Node 22 loads the worker's
    // erasable TypeScript directly, while production runs the compiled file.
    const filename = import.meta.url.endsWith('.ts') ? './sqliteWorker.ts' : './sqliteWorker.js';
    connection = new SqliteWorkerConnection(new Worker(new URL(filename, import.meta.url), {
      execArgv: [],
      workerData: { databasePath: DB_PATH },
    }));
  }
  return connection;
}

export async function initDatabase(): Promise<void> {
  if (closing) throw new Error('SQLite connection is closing');

  const database = getConnection();
  closed = false;
  initializationFailure = undefined;
  initialization ??= initializeSchema(database).catch(async (error: unknown) => {
    // Report the original startup failure, even if worker teardown also fails.
    initializationFailure = error instanceof Error ? error : new Error(String(error));
    await database.close().catch(() => undefined);
    if (connection === database) connection = undefined;
    initialization = undefined;
    throw error;
  });
  return initialization;
}

async function initializeSchema(database: SqliteWorkerConnection): Promise<void> {
  // Usage records table
  await database.run(`
    CREATE TABLE IF NOT EXISTS usage_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      total_tokens INTEGER NOT NULL,
      cost REAL,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      conversation_id TEXT,
      source TEXT DEFAULT 'claude_ai',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      task_description TEXT,
      success_status TEXT DEFAULT 'unknown',
      response_metadata TEXT
    )
  `);

  // Pricing table
  await database.run(`
    CREATE TABLE IF NOT EXISTS pricing (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model TEXT NOT NULL UNIQUE,
      input_price REAL NOT NULL,
      output_price REAL NOT NULL,
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP,
      source TEXT DEFAULT 'anthropic'
    )
  `);

  // Model analysis table (cached statistics)
  await database.run(`
    CREATE TABLE IF NOT EXISTS model_analysis (
      model TEXT PRIMARY KEY,
      total_requests INTEGER DEFAULT 0,
      success_rate REAL DEFAULT 0,
      error_count INTEGER DEFAULT 0,
      avg_input_tokens REAL DEFAULT 0,
      avg_output_tokens REAL DEFAULT 0,
      cost_per_request REAL DEFAULT 0,
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // claude.ai plan subscription pricing — flat monthly fees per plan
  // (not exposed by Anthropic in any public API; seed with current values
  // and let the user edit via Settings, plus a best-effort daily refresh
  // that scrapes the public pricing page).
  await database.run(`
    CREATE TABLE IF NOT EXISTS plan_pricing (
      plan_name TEXT PRIMARY KEY,
      monthly_eur REAL NOT NULL,
      min_seats INTEGER DEFAULT 1,
      source TEXT DEFAULT 'manual',
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Daily exchange-rate snapshots from the public Frankfurter API
  // (https://www.frankfurter.app, ECB-backed, free, no auth). We persist
  // each day's rate so the dashboard can show consistent EUR equivalents
  // even if the Frankfurter API is briefly unreachable.
  await database.run(`
    CREATE TABLE IF NOT EXISTS exchange_rates (
      currency_pair TEXT NOT NULL,
      rate REAL NOT NULL,
      rate_date TEXT NOT NULL,
      fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (currency_pair, rate_date)
    )
  `);

  // Multi-user SaaS tables (Phase A — additive only, no behavior change)
  await database.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT,
      is_admin INTEGER NOT NULL DEFAULT 0,
      plan_name TEXT,
      monthly_limit_eur REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    )
  `);

  // Plan-change schedule + audit trail. See spec
  // 2026-05-18-tracker-plan-scheduling-design.md
  await database.run(`
    CREATE TABLE IF NOT EXISTS plan_history (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_name       TEXT NOT NULL,
      effective_from  TEXT NOT NULL,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      source          TEXT NOT NULL DEFAULT 'manual',
      note            TEXT
    )
  `);
  await database.run(
    `CREATE INDEX IF NOT EXISTS idx_plan_history_user_date
       ON plan_history(user_id, effective_from)`
  );

  await database.run(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      user_agent TEXT,
      ip_address TEXT
    )
  `);

  await database.run(`
    CREATE TABLE IF NOT EXISTS magic_link_tokens (
      token TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      consumed_at TEXT
    )
  `);

  await database.run(`
    CREATE TABLE IF NOT EXISTS api_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      label TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT,
      revoked_at TEXT
    )
  `);

  // Create indexes
  await database.run('CREATE INDEX IF NOT EXISTS idx_timestamp ON usage_records(timestamp)');
  await database.run('CREATE INDEX IF NOT EXISTS idx_model ON usage_records(model)');
  await database.run('CREATE INDEX IF NOT EXISTS idx_source ON usage_records(source)');

  // Low-balance + rate alerts: billing snapshots + user alert config
  await database.run(`
    CREATE TABLE IF NOT EXISTS billing_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      balance_usd REAL NOT NULL,
      last_topup_usd REAL,
      scraped_at DATETIME DEFAULT (datetime('now'))
    )
  `);

  await database.run(`
    CREATE TABLE IF NOT EXISTS user_alert_config (
      user_id INTEGER PRIMARY KEY REFERENCES users(id),
      low_balance_threshold REAL NOT NULL DEFAULT 0.20,
      rate_multiplier REAL NOT NULL DEFAULT 3.0,
      alerts_enabled INTEGER NOT NULL DEFAULT 1,
      last_low_balance_alert_at DATETIME,
      last_rate_alert_at DATETIME
    )
  `);

  await database.run('CREATE INDEX IF NOT EXISTS idx_pricing_model ON pricing(model)');

  await addMissingColumns(database, 'usage_records', [
    { name: 'task_description', ddl: 'TEXT' },
    { name: 'success_status', ddl: "TEXT DEFAULT 'unknown'" },
    { name: 'response_metadata', ddl: 'TEXT' },
    // Plan B: combined claude.ai + Console API tracking. Console
    // sync rows fill workspace/key_name/key_id_suffix/cost_usd;
    // claude.ai sync rows leave them NULL.
    { name: 'workspace', ddl: 'TEXT' },
    { name: 'key_name', ddl: 'TEXT' },
    { name: 'key_id_suffix', ddl: 'TEXT' },
    { name: 'cost_usd', ddl: 'REAL' },
    { name: 'user_id', ddl: 'INTEGER REFERENCES users(id)' }
  ]);
  // On older databases these indexes depend on the columns added above.
  await database.run('CREATE INDEX IF NOT EXISTS idx_usage_success_status ON usage_records(success_status)');
  await database.run('CREATE INDEX IF NOT EXISTS idx_usage_task_desc ON usage_records(task_description)');
  await database.run('CREATE INDEX IF NOT EXISTS idx_usage_workspace ON usage_records(workspace)');
  await database.run('CREATE INDEX IF NOT EXISTS idx_usage_user_time ON usage_records(user_id, timestamp)');
  // Indexes for multi-user SaaS tables
  await database.run('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)');
  await database.run('CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)');
  // Partial: every login flow only ever queries un-consumed tokens by email,
  // so excluding consumed rows keeps the index narrow.
  await database.run('CREATE INDEX IF NOT EXISTS idx_magic_link_tokens_email_active ON magic_link_tokens(email) WHERE consumed_at IS NULL');
  // Partial UNIQUE: enforces "exactly one active API token per user".
  // Token rotation flow: UPDATE sets revoked_at on the old row, then INSERT
  // creates the new row — both inside one transaction, no race window.
  await database.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_token_per_user ON api_tokens(user_id) WHERE revoked_at IS NULL');
  await addMissingColumns(database, 'api_tokens', [
    { name: 'token_hash_prefix', ddl: 'TEXT' },
  ]);
  await database.run('CREATE INDEX IF NOT EXISTS idx_api_tokens_prefix ON api_tokens(token_hash_prefix) WHERE revoked_at IS NULL');
  await addMissingColumns(database, 'pricing', [
    { name: 'api_id', ddl: 'TEXT' },
    { name: 'status', ddl: "TEXT DEFAULT 'active'" },
    { name: 'tier', ddl: 'TEXT' }
  ]);
  // Rate limit tracking — survives restarts so magic-link spam can't
  // bypass the limit by cycling the backend process.
  await database.run(`CREATE TABLE IF NOT EXISTS rate_limits (
        key TEXT PRIMARY KEY,
        hits TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
  await addMissingColumns(database, 'plan_pricing', [
    { name: 'min_seats', ddl: 'INTEGER DEFAULT 1' }
  ]);
  await addMissingColumns(database, 'model_analysis', [
    { name: 'user_id', ddl: 'INTEGER REFERENCES users(id)' }
  ]);
  await database.run("UPDATE pricing SET source = 'auto' WHERE source = 'anthropic'");
  const { seedInitialUser } = await import('./migrations/seedInitialUser.js');
  await seedInitialUser(database);
  const { seedPlanHistoryFromUsers } = await import('./migrations/seedPlanHistoryFromUsers.js');
  await seedPlanHistoryFromUsers(database);

  // Provider-Service integration tables (Sub-project A: local LLM tracking).
  // 1:0..1 with users — each tracker user can configure one ai-provider-service
  // endpoint they want to pull usage events from.
  await database.run(`CREATE TABLE IF NOT EXISTS user_provider_service_config (
        user_id            INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        service_url        TEXT NOT NULL,
        service_token_enc  TEXT NOT NULL,
        provider_user_id   TEXT NOT NULL,
        last_sync_at       TEXT,
        last_sync_cursor   TEXT,
        last_sync_error    TEXT,
        enabled            INTEGER NOT NULL DEFAULT 1,
        created_at         TEXT NOT NULL,
        updated_at         TEXT NOT NULL
      )`);
  // Mirror of /usage/events from the provider-service. UNIQUE makes
  // INSERT OR IGNORE idempotent — even if the cursor is wrong we never
  // double-count.
  await database.run(`CREATE TABLE IF NOT EXISTS provider_service_events (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        remote_event_id   INTEGER NOT NULL,
        remote_created_at TEXT NOT NULL,
        provider_id       TEXT NOT NULL,
        model             TEXT NOT NULL,
        input_tokens      INTEGER,
        output_tokens     INTEGER,
        cost_usd          REAL,
        origin_app        TEXT,
        status            TEXT NOT NULL,
        error_message     TEXT,
        ingested_at       TEXT NOT NULL,
        UNIQUE (user_id, remote_event_id)
      )`);
  await database.run('CREATE INDEX IF NOT EXISTS idx_pse_user_created ON provider_service_events(user_id, remote_created_at)');
  await database.run('CREATE INDEX IF NOT EXISTS idx_pse_provider ON provider_service_events(user_id, provider_id)');

  // Sub-A.1: provider_user_id on events (additive). Used by the multi-source
  // card to fall back from origin_app to "user:<provider_user_id>" when the
  // upstream app does not set the X-Origin-App header. Defensive on existing
  // production rows: nullable.
  await addMissingColumns(database, 'provider_service_events', [
    { name: 'provider_user_id', ddl: 'TEXT' },
  ]);

  // Sub-A.1: 1:N — multiple provider_user_ids per tracker-user. Replaces the
  // single column user_provider_service_config.provider_user_id (kept for one
  // release as rollback safety net). Each row tracks its own sync cursor so a
  // failing/slow ID doesn't poison another ID's incremental state.
  await database.run(`CREATE TABLE IF NOT EXISTS provider_service_user_ids (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider_user_id  TEXT NOT NULL,
        label             TEXT,
        enabled           INTEGER NOT NULL DEFAULT 1,
        last_sync_at      TEXT,
        last_sync_cursor  TEXT,
        last_sync_error   TEXT,
        created_at        TEXT NOT NULL,
        updated_at        TEXT NOT NULL,
        UNIQUE (user_id, provider_user_id)
      )`);
  await database.run('CREATE INDEX IF NOT EXISTS idx_psuid_user_enabled ON provider_service_user_ids(user_id, enabled)');

  // Migration: copy existing provider_user_id from user_provider_service_config
  // into the new table. Idempotent via NOT EXISTS so reruns are safe.
  await database.run(`INSERT INTO provider_service_user_ids
         (user_id, provider_user_id, label, enabled, last_sync_at, last_sync_cursor, last_sync_error, created_at, updated_at)
       SELECT
         upsc.user_id, upsc.provider_user_id, NULL, upsc.enabled,
         upsc.last_sync_at, upsc.last_sync_cursor, upsc.last_sync_error,
         upsc.created_at, upsc.updated_at
       FROM user_provider_service_config upsc
       WHERE upsc.provider_user_id IS NOT NULL
         AND upsc.provider_user_id != ''
         AND NOT EXISTS (
           SELECT 1 FROM provider_service_user_ids psuid
           WHERE psuid.user_id = upsc.user_id
             AND psuid.provider_user_id = upsc.provider_user_id
         )`);

  // Sub-B.1: HF metadata cache. Filled daily by the catalogCacheRefresh cron
  // (and once on startup if empty). Page-load reads from here instead of
  // hitting the HF API for each curated model.
  await database.run(`CREATE TABLE IF NOT EXISTS catalog_hf_cache (
        repo        TEXT PRIMARY KEY,
        data_json   TEXT NOT NULL,
        fetched_at  TEXT NOT NULL,
        last_error  TEXT
      )`);

  // Sub-B.2: index table for the dynamic "Latest Uploads" section.
  // Holds the top 6 repos by lastModified across the configured
  // quanters. Refreshed daily by catalogCacheRefresh.refreshLatestUploads().
  // Metadata for each repo lives in catalog_hf_cache.
  await database.run(`CREATE TABLE IF NOT EXISTS catalog_latest_uploads (
        position    INTEGER PRIMARY KEY,
        repo        TEXT NOT NULL,
        fetched_at  TEXT NOT NULL
      )`);

  // 2026-05-21: Local Ollama models pros/cons cache. Populated lazily
  // by getLocalInstalled() controller when a model is neither curated
  // nor already cached. Key is the exact Ollama model name (e.g.
  // "mistral-nemo-cc:latest"), so customer-specific tags persist
  // even when normalize() would collapse them.
  await database.run(`CREATE TABLE IF NOT EXISTS catalog_local_pros_cons (
        model_name   TEXT PRIMARY KEY,
        pros         TEXT NOT NULL,
        cons         TEXT NOT NULL,
        family       TEXT NOT NULL,
        generated_at TEXT NOT NULL
      )`);

  // 2026-05-21: Pros/cons cache for non-Ollama models (Claude Haiku/
  // Sonnet/Opus today; could extend to other cloud providers later).
  // Populated lazily from the recommendation endpoint when a model
  // is recommended and has no cached pros/cons yet.
  await database.run(`CREATE TABLE IF NOT EXISTS model_pros_cons (
        model_name   TEXT PRIMARY KEY,
        pros         TEXT NOT NULL,
        cons         TEXT NOT NULL,
        generated_at TEXT NOT NULL
      )`);

  // Benchmark results for local Ollama model benchmarking suite.
  // run_id groups all rows from a single benchmark run; raw_results
  // stores the full JSON payload for later re-analysis.
  await database.run(`CREATE TABLE IF NOT EXISTS benchmark_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        machine_name TEXT NOT NULL,
        model_name TEXT NOT NULL,
        mode TEXT NOT NULL,
        category TEXT NOT NULL,
        score REAL,
        tasks_total INTEGER,
        tasks_passed INTEGER,
        raw_results TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`);
  await database.run(`CREATE INDEX IF NOT EXISTS idx_benchmark_runs_run_id ON benchmark_runs (run_id)`);
  await database.run(`CREATE INDEX IF NOT EXISTS idx_benchmark_runs_model_name ON benchmark_runs (model_name)`);

  // Provider config table: per-user status/plan assignment per provider
  await database.run(`CREATE TABLE IF NOT EXISTS provider_config (
        user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider_name  TEXT NOT NULL,
        status_label   TEXT,
        plan_name      TEXT,
        PRIMARY KEY (user_id, provider_name)
      )`);
  // 2026-07-22: plan expiry — date (YYYY-MM-DD) through which an assigned
  // plan stays cost-effective. NULL = active indefinitely. A plan whose
  // valid_until lies in the past is expired: no longer synced and no
  // longer counted for months after the expiry month.
  await addMissingColumns(database, 'provider_config', [
    { name: 'plan_valid_until', ddl: 'TEXT' }
  ]);

  // Benchmark trigger requests — created from the dashboard, consumed by agents on each machine
  await database.run(`CREATE TABLE IF NOT EXISTS benchmark_triggers (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        machine_name  TEXT NOT NULL,
        mode          TEXT NOT NULL DEFAULT 'quick',
        status        TEXT NOT NULL DEFAULT 'pending',
        requested_by  INTEGER REFERENCES users(id),
        run_id        TEXT,
        error_message TEXT,
        created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
        started_at    DATETIME,
        completed_at  DATETIME
      )`);
  await database.run(`CREATE INDEX IF NOT EXISTS idx_benchmark_triggers_machine_status ON benchmark_triggers (machine_name, status)`);
}

interface ColumnDefinition {
  name: string;
  ddl: string;
}

const ALLOWED_TABLES = new Set([
  'usage_records', 'pricing', 'plan_pricing', 'model_analysis',
  'users', 'sessions', 'magic_link_tokens', 'api_tokens',
  'catalog_hf_cache', 'catalog_latest_uploads', 'catalog_local_pros_cons',
  'model_pros_cons', 'provider_service_events', 'provider_service_user_ids',
  'provider_config',
]);

async function addMissingColumns(
  database: SqliteWorkerConnection,
  tableName: string,
  required: ColumnDefinition[]
): Promise<void> {
  if (!ALLOWED_TABLES.has(tableName)) throw new Error(`Unknown table: ${tableName}`);

  const rows = await database.all<{ name: string }>(`PRAGMA table_info(${tableName})`);
  const existing = new Set(rows.map(row => row.name));
  for (const column of required.filter(column => !existing.has(column.name))) {
    try {
      await database.run(`ALTER TABLE ${tableName} ADD COLUMN ${column.name} ${column.ddl}`);
    } catch (error) {
      // Another SQLite connection may have added the same column after PRAGMA.
      if (!(error instanceof Error) || !/duplicate column/i.test(error.message)) throw error;
    }
  }
}

async function query<T>(execute: (database: SqliteWorkerConnection) => Promise<T>): Promise<T> {
  if (closing) throw new Error('SQLite connection is closing');
  if (closed) throw new Error('SQLite connection is closed');
  // Do not lazily open a fresh, un-migrated worker after a failed startup.
  if (initializationFailure) throw initializationFailure;

  const database = getConnection();
  if (initialization) await initialization;
  return execute(database);
}

export function runQuery(sql: string, params: unknown[] = []): Promise<DatabaseQueryResult> {
  return query(database => database.run(sql, params));
}

export function getQuery<T = unknown>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return query(database => database.get<T>(sql, params));
}

export function allQuery<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
  return query(database => database.all<T>(sql, params));
}

/** Run every parameter set against one prepared statement in a single transaction. */
export function runTransaction(sql: string, rows: unknown[][]): Promise<void> {
  return query(database => database.transaction(sql, rows));
}

export function closeDatabase(): Promise<void> {
  const database = connection;
  closed = true;
  if (!database) return Promise.resolve();

  closing ??= (async () => {
    // Startup uses the scoped connection to finish its ordered migrations.
    await initialization?.catch(() => undefined);
    await database.close();
  })().finally(() => {
    connection = undefined;
    initialization = undefined;
    closing = undefined;
  });
  return closing;
}

/**
 * Insert or update a model analysis record
 * Uses upsert (INSERT ... ON CONFLICT) to atomically insert or update
 * @param model - Model identifier (e.g., 'claude-3-sonnet-20240229')
 * @param stats - Partial model analysis statistics
 * @returns Promise resolving to result with lastID and changes
 */
export function insertOrUpdateModelAnalysis(
  model: string,
  stats: Partial<ModelAnalysisInsert>
): Promise<DatabaseQueryResult> {
  const sql = `
    INSERT INTO model_analysis (model, total_requests, success_rate, error_count, avg_input_tokens, avg_output_tokens, cost_per_request, last_updated)
    VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(model) DO UPDATE SET
      total_requests = excluded.total_requests,
      success_rate = excluded.success_rate,
      error_count = excluded.error_count,
      avg_input_tokens = excluded.avg_input_tokens,
      avg_output_tokens = excluded.avg_output_tokens,
      cost_per_request = excluded.cost_per_request,
      last_updated = CURRENT_TIMESTAMP
  `;

  return runQuery(sql, [
    model,
    stats.total_requests || 0,
    stats.success_rate || 0,
    stats.error_count || 0,
    stats.avg_input_tokens || 0,
    stats.avg_output_tokens || 0,
    stats.cost_per_request || 0
  ]);
}
