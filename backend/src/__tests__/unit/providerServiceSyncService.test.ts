// SPDX-License-Identifier: AGPL-3.0-or-later
// © 2026 Harald Weiss
import { describe, it, expect, beforeAll, beforeEach, afterEach, jest } from '@jest/globals';

process.env.DATABASE_PATH = ':memory:';
process.env.SECRETS_KEY = Buffer.alloc(32, 7).toString('base64');

const { initDatabase, closeDatabase, runQuery } = await import('../../database/sqlite.js');
const {
  upsertProviderServiceConfig,
  insertEventIfNew,
  addProviderUserId,
  listProviderUserIds,
} = await import('../../data/localUsageRepo.js');
const { encryptSecret } = await import('../../utils/secretCrypto.js');
const { syncProviderServiceEvents } = await import(
  '../../services/providerServiceSyncService.js'
);

let fetchMock: jest.Mock;

function makeEvent(id: number, ts: string) {
  return {
    id, created_at: ts, user_id: 'pu',
    provider_id: 'ollama', model: 'llama3.1:8b',
    input_tokens: 100, output_tokens: 50, cost_usd: 0,
    origin_app: null, status: 'success', error_message: null,
  };
}

afterAll(closeDatabase);

beforeAll(async () => {
  await initDatabase();
  await runQuery(
    `INSERT OR IGNORE INTO users (id, email) VALUES (201, 'sync-test@x.com')`,
  );
});

beforeEach(async () => {
  await upsertProviderServiceConfig(201, {
    service_url: 'http://test-service:8767',
    service_token_enc: encryptSecret('test-token'),
    enabled: 1,
  });
  // Add one provider_user_id ('pu') to mirror Sub-A's single-ID setup so existing
  // assertions about cursor/error still make sense.
  await addProviderUserId(201, 'pu');
  fetchMock = jest.fn();
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
});

afterEach(async () => {
  await runQuery('DELETE FROM provider_service_events');
  await runQuery('DELETE FROM provider_service_user_ids');
  await runQuery('DELETE FROM user_provider_service_config');
  jest.resetAllMocks();
});

describe('syncProviderServiceEvents', () => {
  it('uses and persists opaque cursors for equal-timestamp pages', async () => {
    const ts = '2026-05-01T12:00:00';
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({
      events: [makeEvent(1, ts)], next_since: ts, next_cursor: `${ts}|1`, has_more: true,
    }) }).mockResolvedValueOnce({ ok: true, json: async () => ({
      events: [makeEvent(2, ts)], next_since: ts, next_cursor: `${ts}|2`, has_more: false,
    }) });
    expect((await syncProviderServiceEvents(201)).newEvents).toBe(2);
    const secondUrl = new URL(fetchMock.mock.calls[1][0] as string);
    expect(secondUrl.searchParams.get('cursor')).toBe(`${ts}|1`);
    expect(secondUrl.searchParams.has('since')).toBe(false);
    expect((await listProviderUserIds(201))[0].last_sync_cursor).toBe(`${ts}|2`);
  });
  it('pulls events in a single page and inserts them', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        events: [makeEvent(1, '2026-05-01T12:00:00')],
        count: 1, next_since: '2026-05-01T12:00:00', has_more: false,
      }),
    });

    const result = await syncProviderServiceEvents(201);
    expect(result.ok).toBe(true);
    expect(result.newEvents).toBe(1);
    expect(result.perId).toHaveLength(1);
    expect(result.perId[0].providerUserId).toBe('pu');

    const ids = await listProviderUserIds(201);
    expect(ids[0].last_sync_cursor).toBe('2026-05-01T12:00:00');
    expect(ids[0].last_sync_error).toBeNull();
  });

  it('paginates while has_more is true', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          events: [makeEvent(1, '2026-05-01T12:00:00'), makeEvent(2, '2026-05-01T12:01:00')],
          count: 2, next_since: '2026-05-01T12:01:00', has_more: true,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          events: [makeEvent(3, '2026-05-01T12:02:00')],
          count: 1, next_since: '2026-05-01T12:02:00', has_more: false,
        }),
      });

    const result = await syncProviderServiceEvents(201);
    expect(result.ok).toBe(true);
    expect(result.newEvents).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('is idempotent — re-sync with same events inserts zero new', async () => {
    await insertEventIfNew(201, {
      remote_event_id: 1, remote_created_at: '2026-05-01T12:00:00',
      provider_id: 'ollama', model: 'm', provider_user_id: 'pu',
      input_tokens: 1, output_tokens: 1,
      cost_usd: 0, origin_app: null, status: 'success', error_message: null,
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        events: [makeEvent(1, '2026-05-01T12:00:00')],
        count: 1, next_since: '2026-05-01T12:00:00', has_more: false,
      }),
    });

    const result = await syncProviderServiceEvents(201);
    expect(result.newEvents).toBe(0);
  });

  it('records last_sync_error on HTTP failure', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
    const result = await syncProviderServiceEvents(201);
    expect(result.ok).toBe(false);
    expect(result.perId[0].error).toMatch(/401/);

    const ids = await listProviderUserIds(201);
    expect(ids[0].last_sync_error).toMatch(/401/);
  });

  it('returns ok with 0 events when master disabled', async () => {
    await runQuery(
      'UPDATE user_provider_service_config SET enabled = 0 WHERE user_id = ?',
      [201],
    );
    const result = await syncProviderServiceEvents(201);
    expect(result.ok).toBe(true);
    expect(result.newEvents).toBe(0);
    expect(result.perId).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('iterates over multiple active ids — one ok, one 401', async () => {
    await addProviderUserId(201, 'pu-2');
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          events: [makeEvent(1, '2026-05-01T12:00:00')],
          count: 1, next_since: '2026-05-01T12:00:00', has_more: false,
        }),
      })
      .mockResolvedValueOnce({ ok: false, status: 401 });

    const result = await syncProviderServiceEvents(201);
    expect(result.ok).toBe(false);
    expect(result.newEvents).toBe(1);
    expect(result.perId).toHaveLength(2);
    expect(result.perId[0].ok).toBe(true);
    expect(result.perId[1].ok).toBe(false);
    expect(result.perId[1].error).toMatch(/401/);
  });

  it('sends bearer token and user_id in request', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ events: [], count: 0, next_since: null, has_more: false }),
    });
    await syncProviderServiceEvents(201);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/usage/events');
    expect(String(url)).toContain('user_id=pu');
    expect((init as { headers: Record<string, string> }).headers.Authorization)
      .toBe('Bearer test-token');
  });
});
