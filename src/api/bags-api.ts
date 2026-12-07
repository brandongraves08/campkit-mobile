import { ApiClient, ApiError } from './http';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ENTRY = /^[1-9][0-9]*$/;
function assertUuid(value: string, label: string) { if (!UUID.test(value)) throw new Error(`Invalid ${label}`); }
function errorFromEnvelope(value: unknown, status: number): Error {
  const envelope = value && typeof value === 'object' ? (value as { error?: unknown }).error : null;
  if (envelope && typeof envelope === 'object') {
    const e = envelope as Record<string, unknown>; const code = typeof e.code === 'string' ? e.code : 'invalid_request'; const message = typeof e.message === 'string' ? e.message : 'Bag request failed';
    if (['invalid_request','unauthorized','not_found','version_conflict','trip_read_only','idempotency_key_reused','operation_in_progress'].includes(code)) return new ApiError(message, code as never, status, e);
    return Object.assign(new Error(message), { code, status, details: e });
  }
  return new Error(`Bag request failed (${status})`);
}
export interface PackedAck { entryId: string; packed: boolean; version: number; clientOperationId: string }
/** Additive mobile bags client. All paths are selected-household scoped and use ApiClient bearer auth. */
export class BagsApi {
  constructor(private readonly client: ApiClient) {}
  private async household() { const id = await this.client.selectedHousehold(); if (!id) throw new Error('Select a household before opening bags'); assertUuid(id, 'household ID'); return id; }
  private async request(path: string, method = 'GET', body?: unknown): Promise<unknown> {
    const response = await this.client.request(path, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
    const value = await response.json();
    if (!response.ok) throw errorFromEnvelope(value, response.status);
    return value;
  }
  async list(): Promise<unknown> { return this.request(`/households/${await this.household()}/bags/`); }
  async get(bagId: string): Promise<unknown> { assertUuid(bagId,'bag ID'); return this.request(`/households/${await this.household()}/bags/${bagId}/`); }
  async gear(): Promise<unknown> { return this.request(`/households/${await this.household()}/gear/`); }
  async create(input: { name: string; tripId: string | null; clientOperationId: string }): Promise<unknown> { if (input.tripId) assertUuid(input.tripId,'trip ID'); assertUuid(input.clientOperationId,'operation ID'); return this.request(`/households/${await this.household()}/bags/`,'POST',{ name: input.name, trip_id: input.tripId, client_operation_id: input.clientOperationId }); }
  async update(bagId: string, input: { name?: string; tripId?: string | null; clientOperationId: string }): Promise<unknown> { assertUuid(bagId,'bag ID'); assertUuid(input.clientOperationId,'operation ID'); return this.request(`/households/${await this.household()}/bags/${bagId}/`,'PATCH',{ ...(input.name === undefined ? {} : { name: input.name }), ...(input.tripId === undefined ? {} : { trip_id: input.tripId }), client_operation_id: input.clientOperationId }); }
  async remove(bagId: string, clientOperationId: string): Promise<unknown> { assertUuid(bagId,'bag ID'); assertUuid(clientOperationId,'operation ID'); return this.request(`/households/${await this.household()}/bags/${bagId}/`,'DELETE',{ client_operation_id: clientOperationId }); }
  async addEntry(bagId: string, gearItemId: string, quantity: number, clientOperationId: string): Promise<unknown> { assertUuid(bagId,'bag ID'); assertUuid(gearItemId,'gear ID'); assertUuid(clientOperationId,'operation ID'); if (!Number.isSafeInteger(quantity)||quantity<1) throw new Error('Invalid bag quantity'); return this.request(`/households/${await this.household()}/bags/${bagId}/entries/`,'POST',{ gear_item_id: gearItemId, quantity, client_operation_id: clientOperationId }); }
  async updateEntry(bagId: string, entryId: string, quantity: number, baseVersion: number, clientOperationId: string): Promise<unknown> { assertUuid(bagId,'bag ID'); if(!ENTRY.test(entryId)||!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(baseVersion)||baseVersion<1) throw new Error('Invalid bag entry update'); assertUuid(clientOperationId,'operation ID'); return this.request(`/households/${await this.household()}/bags/${bagId}/entries/${entryId}/`,'PATCH',{ quantity, base_version: baseVersion, client_operation_id: clientOperationId }); }
  async removeEntry(bagId: string, entryId: string, baseVersion: number, clientOperationId: string): Promise<unknown> { assertUuid(bagId,'bag ID'); if(!ENTRY.test(entryId)||!Number.isSafeInteger(baseVersion)||baseVersion<1) throw new Error('Invalid bag entry removal'); assertUuid(clientOperationId,'operation ID'); return this.request(`/households/${await this.household()}/bags/${bagId}/entries/${entryId}/`,'DELETE',{ base_version: baseVersion, client_operation_id: clientOperationId }); }
  async moveEntry(bagId: string, entryId: string, destinationBagId: string, baseVersion: number, clientOperationId: string): Promise<unknown> { assertUuid(bagId,'bag ID'); assertUuid(destinationBagId,'destination bag ID'); if(!ENTRY.test(entryId)||!Number.isSafeInteger(baseVersion)||baseVersion<1) throw new Error('Invalid bag entry move'); assertUuid(clientOperationId,'operation ID'); return this.request(`/households/${await this.household()}/bags/${bagId}/entries/${entryId}/move/`,'POST',{ destination_bag_id: destinationBagId, base_version: baseVersion, client_operation_id: clientOperationId }); }
  async setPacked(bagId: string, entryId: string, input: { packed: boolean; baseVersion: number; clientOperationId: string }): Promise<PackedAck> {
    assertUuid(bagId,'bag ID'); if(!ENTRY.test(entryId)||typeof input.packed!=='boolean'||!Number.isSafeInteger(input.baseVersion)||input.baseVersion<1) throw new Error('Invalid bag packing operation'); assertUuid(input.clientOperationId,'operation ID');
    const body = await this.request(`/households/${await this.household()}/bags/${bagId}/packing/${entryId}/`,'PUT',{ packed: input.packed, base_version: input.baseVersion, client_operation_id: input.clientOperationId }) as Record<string, unknown>;
    if(body.entry_id!==entryId||body.packed!==input.packed||!Number.isSafeInteger(body.version)||(body.version as number)<1||body.client_operation_id!==input.clientOperationId) throw new Error('Invalid bag packing acknowledgement');
    return { entryId, packed: input.packed, version: body.version as number, clientOperationId: input.clientOperationId };
  }
}
