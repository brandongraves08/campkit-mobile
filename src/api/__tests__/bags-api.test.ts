import { describe, expect, it, jest } from '@jest/globals';
import { ApiClient, ApiError } from '../http';
import { BagsApi } from '../bags-api';

const householdId = '11111111-1111-4111-8111-111111111111';
const bagId = '33333333-3333-4333-8333-333333333333';
const entryId = '12';
const opId = '66666666-6666-4666-8666-666666666666';
function setup() {
  const sessionStore = { load: async () => ({ memberId: 'member-a', accessToken: 'token', refreshToken: 'refresh', expiresAt: 0 }), save: async () => {}, clear: async () => {} };
  const selectionStore = { getItemAsync: async () => householdId, setItemAsync: async () => {}, deleteItemAsync: async () => {} };
  const fetcher = jest.fn<typeof fetch>().mockResolvedValue({ ok: true, status: 200, json: async () => ({ entry_id: entryId, packed: true, version: 8, client_operation_id: opId }) } as Response);
  const client = new ApiClient({ baseUrl: 'https://campkit.lan', sessionStore, selectionStore, fetcher: fetcher as typeof fetch, refresh: async () => { throw new Error('unused'); } });
  return { api: new BagsApi(client), fetcher };
}

describe('mobile bag API wire contract', () => {
  it('uses the household bag packing route and exact snake_case version/idempotency fields', async () => {
    const { api, fetcher } = setup();
    await expect(api.setPacked(bagId, entryId, { packed: true, baseVersion: 7, clientOperationId: opId })).resolves.toMatchObject({ entryId, packed: true, version: 8, clientOperationId: opId });
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toBe(`https://campkit.lan/api/mobile/v1/households/${householdId}/bags/${bagId}/packing/${entryId}/`);
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(String(init?.body))).toEqual({ packed: true, base_version: 7, client_operation_id: opId });
  });
  it('rejects acknowledgement with another client operation UUID', async () => {
    const { api, fetcher } = setup();
    fetcher.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ entry_id: entryId, packed: true, version: 8, client_operation_id: householdId }) } as Response);
    await expect(api.setPacked(bagId, entryId, { packed: true, baseVersion: 7, clientOperationId: opId })).rejects.toThrow(/acknowledgement/i);
  });
  it('rejects non-positive or fractional acknowledgement versions', async () => {
    for (const version of [0, -1, 1.5]) {
      const { api, fetcher } = setup();
      fetcher.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ entry_id: entryId, packed: true, version, client_operation_id: opId }) } as Response);
      await expect(api.setPacked(bagId, entryId, { packed: true, baseVersion: 7, clientOperationId: opId })).rejects.toThrow(/acknowledgement/i);
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });
  it('accepts a version-1 acknowledgement', async () => {
    const { api, fetcher } = setup();
    fetcher.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ entry_id: entryId, packed: true, version: 1, client_operation_id: opId }) } as Response);
    await expect(api.setPacked(bagId, entryId, { packed: true, baseVersion: 1, clientOperationId: opId })).resolves.toEqual({ entryId, packed: true, version: 1, clientOperationId: opId });
  });
  it('maps every structural bag mutation to its frozen route and payload', async () => {
    const { api, fetcher } = setup();
    const gearId = '44444444-4444-4444-8444-444444444444';
    const destinationId = '55555555-5555-4555-8555-555555555555';
    const cases: Array<{ invoke: () => Promise<unknown>; method: string; path: string; payload: object }> = [
      { invoke: () => api.update(bagId, { name: 'Weekend kit', clientOperationId: opId }), method: 'PATCH', path: `/bags/${bagId}/`, payload: { name: 'Weekend kit', client_operation_id: opId } },
      { invoke: () => api.update(bagId, { tripId: destinationId, clientOperationId: opId }), method: 'PATCH', path: `/bags/${bagId}/`, payload: { trip_id: destinationId, client_operation_id: opId } },
      { invoke: () => api.update(bagId, { tripId: null, clientOperationId: opId }), method: 'PATCH', path: `/bags/${bagId}/`, payload: { trip_id: null, client_operation_id: opId } },
      { invoke: () => api.remove(bagId, opId), method: 'DELETE', path: `/bags/${bagId}/`, payload: { client_operation_id: opId } },
      { invoke: () => api.addEntry(bagId, gearId, 2, opId), method: 'POST', path: `/bags/${bagId}/entries/`, payload: { gear_item_id: gearId, quantity: 2, client_operation_id: opId } },
      { invoke: () => api.updateEntry(bagId, entryId, 2, 3, opId), method: 'PATCH', path: `/bags/${bagId}/entries/${entryId}/`, payload: { quantity: 2, base_version: 3, client_operation_id: opId } },
      { invoke: () => api.removeEntry(bagId, entryId, 3, opId), method: 'DELETE', path: `/bags/${bagId}/entries/${entryId}/`, payload: { base_version: 3, client_operation_id: opId } },
      { invoke: () => api.moveEntry(bagId, entryId, destinationId, 3, opId), method: 'POST', path: `/bags/${bagId}/entries/${entryId}/move/`, payload: { destination_bag_id: destinationId, base_version: 3, client_operation_id: opId } },
    ];
    for (const journey of cases) {
      await expect(journey.invoke()).resolves.toEqual({ entry_id: entryId, packed: true, version: 8, client_operation_id: opId });
      const [url, init] = fetcher.mock.calls.at(-1)!;
      expect(String(url)).toBe(`https://campkit.lan/api/mobile/v1/households/${householdId}${journey.path}`);
      expect(init?.method).toBe(journey.method);
      expect(JSON.parse(String(init?.body))).toEqual(journey.payload);
    }
  });
  it('blocks zero quantity at the client boundary while allowing the valid lower bound', async () => {
    const { api, fetcher } = setup();
    await expect(api.addEntry(bagId, '44444444-4444-4444-8444-444444444444', 0, opId)).rejects.toThrow(/quantity/i);
    expect(fetcher).not.toHaveBeenCalled();
    await api.addEntry(bagId, '44444444-4444-4444-8444-444444444444', 1, opId);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({ quantity: 1, client_operation_id: opId });
  });
  it('maps frozen bag error envelopes through real BagsApi methods', async () => {
    const cases: Array<{
      code: string;
      status: number;
      invoke: (api: BagsApi) => Promise<unknown>;
      expectsApiError: boolean;
      details: Record<string, unknown>;
    }> = [
      { code: 'invalid_request', status: 400, invoke: (api) => api.create({ name: 'Kit', tripId: null, clientOperationId: opId }), expectsApiError: true, details: { field: 'name' } },
      { code: 'unauthorized', status: 401, invoke: (api) => api.setPacked(bagId, entryId, { packed: true, baseVersion: 1, clientOperationId: opId }), expectsApiError: true, details: { scope: 'bags:write' } },
      { code: 'not_found', status: 404, invoke: (api) => api.remove(bagId, opId), expectsApiError: true, details: { resource: 'bag' } },
      { code: 'version_conflict', status: 409, invoke: (api) => api.updateEntry(bagId, entryId, 2, 3, opId), expectsApiError: true, details: { current_version: 4 } },
      { code: 'trip_read_only', status: 409, invoke: (api) => api.moveEntry(bagId, entryId, '55555555-5555-4555-8555-555555555555', 3, opId), expectsApiError: true, details: { reason: 'completed' } },
      { code: 'idempotency_key_reused', status: 409, invoke: (api) => api.addEntry(bagId, '44444444-4444-4444-8444-444444444444', 1, opId), expectsApiError: true, details: { client_operation_id: opId } },
      { code: 'operation_in_progress', status: 409, invoke: (api) => api.removeEntry(bagId, entryId, 3, opId), expectsApiError: true, details: { retry_after_seconds: 1 } },
      { code: 'future_error_code', status: 422, invoke: (api) => api.update(bagId, { name: 'Renamed', clientOperationId: opId }), expectsApiError: false, details: { field: 'name' } },
    ];

    for (const { code, status, invoke, expectsApiError, details } of cases) {
      const message = `Message for ${code}`;
      const envelope = { error: { code, message, ...details } };
      const response = { ok: false, status, json: async () => envelope } as Response;
      const client = {
        selectedHousehold: async () => householdId,
        request: async () => response,
      } as unknown as ApiClient;
      const api = new BagsApi(client);

      let thrown: unknown;
      try {
        await invoke(api);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(Error);
      expect(thrown).toHaveProperty('code', code);
      expect(thrown).toHaveProperty('status', status);
      expect(thrown).toHaveProperty('message', message);
      expect(thrown).toHaveProperty('details', envelope.error);
      expect(thrown instanceof ApiError).toBe(expectsApiError);
    }
  });
  it('refuses bag writes without a selected household before issuing network requests', async () => {
    const sessionStore = { load: async () => ({ memberId: 'member-a', accessToken: 'token', refreshToken: 'refresh', expiresAt: 0 }), save: async () => {}, clear: async () => {} };
    const fetcher = jest.fn<typeof fetch>(); const client = new ApiClient({ baseUrl: 'https://campkit.lan', sessionStore, selectionStore: { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }, fetcher: fetcher as typeof fetch, refresh: async () => { throw new Error('unused'); } });
    await expect(new BagsApi(client).list()).rejects.toThrow(/select a household/i);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
