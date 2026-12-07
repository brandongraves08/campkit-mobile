import { describe, expect, it, jest } from '@jest/globals';
import { SyncEngine } from '../sync-engine';
import { PendingOperation } from '../../storage/operations-repository';

const bagId = '33333333-3333-4333-8333-333333333333';
const opId = '66666666-6666-4666-8666-666666666666';
const row = { id: '14', packed: false, version: 4 };

describe('bag packed-state sync', () => {
  it('enqueues a household-scoped bag desired state before changing the cached row', async () => {
    const order: string[] = [];
    const pending: PendingOperation = { id: opId, resourceType: 'bag', memberId: 'member-a', householdId: '11111111-1111-4111-8111-111111111111', tripId: bagId, entryId: row.id, packed: true, baseVersion: 4, status: 'pending', createdAt: '2026-12-06T00:00:00.000Z', errorCode: null };
    const operations = { enqueue: jest.fn(async () => { order.push('enqueue'); return pending; }), list: jest.fn(async () => [pending]), get: jest.fn(async () => pending), updateStatus: jest.fn(async (_id: string, _status: PendingOperation['status'], _code?: PendingOperation['errorCode']) => {}), remove: jest.fn(async () => true) };
    const trips = { getSnapshot: jest.fn(async () => null), setPacked: jest.fn(async () => {}), updatePacking: jest.fn(async () => {}) };
    const bags = { getSnapshot: jest.fn(async (_bagId: string) => ({ entries: [row] })), setPacked: jest.fn(async (_bagId: string, _entryId: string, _packed: boolean) => { order.push('optimistic'); }), updateEntry: jest.fn(async (_bagId: string, _entryId: string, _packed: boolean, _version: number) => {}) };
    const transportBag = jest.fn(async (_operation: PendingOperation) => ({ entryId: row.id, packed: true, version: 5, clientOperationId: opId }));
    const engine = new SyncEngine({ memberId: 'member-a', householdId: pending.householdId, operations: operations as never, trips: trips as never, bags: bags as never, transport: jest.fn(async () => { throw new Error('wrong transport'); }), transportBag, id: () => opId });
    await engine.setBagPackedState(bagId, row.id, true);
    expect(order).toEqual(['enqueue', 'optimistic']);
    const summary = await engine.syncPendingOperations();
    expect(summary.synced).toBe(1);
    expect(transportBag).toHaveBeenCalledWith(pending);
    expect(bags.updateEntry).toHaveBeenCalledWith(bagId, row.id, true, 5);
    expect(trips.updatePacking).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5])('retains queued work and the cached row when an acknowledgement version is %s', async (version) => {
    const pending: PendingOperation = { id: opId, resourceType: 'bag', memberId: 'member-a', householdId: '11111111-1111-4111-8111-111111111111', tripId: bagId, entryId: row.id, packed: true, baseVersion: 4, status: 'pending', createdAt: '2026-12-06T00:00:00.000Z', errorCode: null };
    const remove = jest.fn(async (_id: string) => true);
    const operations = { enqueue: jest.fn(), list: jest.fn(async () => [pending]), get: jest.fn(), updateStatus: jest.fn(), remove };
    const cached = { entries: [{ ...row }] };
    const bags = { getSnapshot: jest.fn(async () => cached), setPacked: jest.fn(), updateEntry: jest.fn(async (_bagId: string, _entryId: string, packed: boolean, nextVersion: number) => { Object.assign(cached.entries[0], { packed, version: nextVersion }); }) };
    const transportBag = jest.fn(async () => ({ entryId: row.id, packed: true, version, clientOperationId: opId }));
    const engine = new SyncEngine({ memberId: pending.memberId, householdId: pending.householdId, operations: operations as never, trips: {} as never, bags: bags as never, transport: jest.fn(async () => ({ entryId: row.id, packed: true, version: 1, clientOperationId: opId })), transportBag });
    expect(await engine.syncPendingOperations()).toMatchObject({ paused: true, synced: 0 });
    expect(remove).not.toHaveBeenCalled();
    expect(bags.updateEntry).not.toHaveBeenCalled();
    expect(cached.entries[0]).toEqual(row);
  });
  it('accepts a version-1 acknowledgement and removes the queued operation', async () => {
    const pending: PendingOperation = { id: opId, resourceType: 'bag', memberId: 'member-a', householdId: '11111111-1111-4111-8111-111111111111', tripId: bagId, entryId: row.id, packed: true, baseVersion: 1, status: 'pending', createdAt: '2026-12-06T00:00:00.000Z', errorCode: null };
    const remove = jest.fn(async (_id: string) => true);
    const operations = { enqueue: jest.fn(), list: jest.fn(async () => [pending]), get: jest.fn(), updateStatus: jest.fn(), remove };
    const bags = { getSnapshot: jest.fn(async () => ({ entries: [row] })), setPacked: jest.fn(), updateEntry: jest.fn(async (_bagId: string, _entryId: string, _packed: boolean, _version: number) => {}) };
    const transportBag = jest.fn(async () => ({ entryId: row.id, packed: true, version: 1, clientOperationId: opId }));
    const engine = new SyncEngine({ memberId: pending.memberId, householdId: pending.householdId, operations: operations as never, trips: {} as never, bags: bags as never, transport: jest.fn(async () => ({ entryId: row.id, packed: true, version: 1, clientOperationId: opId })), transportBag });
    expect(await engine.syncPendingOperations()).toMatchObject({ synced: 1, paused: false });
    expect(remove).toHaveBeenCalledWith(opId);
    expect(bags.updateEntry).toHaveBeenCalledWith(bagId, row.id, true, 1);
  });
  it.each([0, -1, 1.5])('retains queued work and cached canonical state when a conflict version is %s', async (version) => {
    const pending: PendingOperation = { id: opId, resourceType: 'bag', memberId: 'member-a', householdId: '11111111-1111-4111-8111-111111111111', tripId: bagId, entryId: row.id, packed: true, baseVersion: 4, status: 'pending', createdAt: '2026-12-06T00:00:00.000Z', errorCode: null };
    const remove = jest.fn(async (_id: string) => true);
    const updateStatus = jest.fn(async (_id: string, _status: PendingOperation['status'], _code?: PendingOperation['errorCode']) => {});
    const operations = { enqueue: jest.fn(), list: jest.fn(async () => [pending]), get: jest.fn(), updateStatus, remove };
    const cached = { entries: [{ ...row }] };
    const bags = { getSnapshot: jest.fn(async () => cached), setPacked: jest.fn(), updateEntry: jest.fn(async (_bagId: string, _entryId: string, packed: boolean, nextVersion: number) => { Object.assign(cached.entries[0], { packed, version: nextVersion }); }) };
    const transportBag = jest.fn(async () => { throw Object.assign(new Error('stale'), { code: 'version_conflict', packed: true, version }); });
    const engine = new SyncEngine({ memberId: pending.memberId, householdId: pending.householdId, operations: operations as never, trips: {} as never, bags: bags as never, transport: jest.fn(async () => ({ entryId: row.id, packed: true, version: 1, clientOperationId: opId })), transportBag });
    expect(await engine.syncPendingOperations()).toMatchObject({ conflicts: 1, synced: 0 });
    expect(updateStatus).toHaveBeenCalledWith(opId, 'conflict', 'version_conflict');
    expect(remove).not.toHaveBeenCalled();
    expect(bags.updateEntry).not.toHaveBeenCalled();
    expect(cached.entries[0]).toEqual(row);
  });
  it('applies a version-1 canonical conflict and retains its queued operation', async () => {
    const pending: PendingOperation = { id: opId, resourceType: 'bag', memberId: 'member-a', householdId: '11111111-1111-4111-8111-111111111111', tripId: bagId, entryId: row.id, packed: true, baseVersion: 4, status: 'pending', createdAt: '2026-12-06T00:00:00.000Z', errorCode: null };
    const operations = { enqueue: jest.fn(), list: jest.fn(async () => [pending]), get: jest.fn(), updateStatus: jest.fn(async (_id: string, _status: PendingOperation['status'], _code?: PendingOperation['errorCode']) => {}), remove: jest.fn(async (_id: string) => true) };
    const bags = { getSnapshot: jest.fn(async () => ({ entries: [row] })), setPacked: jest.fn(), updateEntry: jest.fn(async (_bagId: string, _entryId: string, _packed: boolean, _version: number) => {}) };
    const transportBag = jest.fn(async () => { throw Object.assign(new Error('stale'), { code: 'version_conflict', packed: false, version: 1 }); });
    const engine = new SyncEngine({ memberId: pending.memberId, householdId: pending.householdId, operations: operations as never, trips: {} as never, bags: bags as never, transport: jest.fn(async () => ({ entryId: row.id, packed: true, version: 1, clientOperationId: opId })), transportBag });
    expect(await engine.syncPendingOperations()).toMatchObject({ conflicts: 1, synced: 0 });
    expect(operations.updateStatus).toHaveBeenCalledWith(opId, 'conflict', 'version_conflict');
    expect(operations.remove).not.toHaveBeenCalled();
    expect(bags.updateEntry).toHaveBeenCalledWith(bagId, row.id, false, 1);
  });

  it('rejects an unsafe integer acknowledgement version without deleting the queued operation', async () => {
    const pending: PendingOperation = { id: opId, resourceType: 'bag', memberId: 'member-a', householdId: '11111111-1111-4111-8111-111111111111', tripId: bagId, entryId: row.id, packed: true, baseVersion: 4, status: 'pending', createdAt: '2026-12-06T00:00:00.000Z', errorCode: null };
    const remove = jest.fn(async (_id: string) => true); const operations = { enqueue: jest.fn(), list: jest.fn(async () => [pending]), get: jest.fn(), updateStatus: jest.fn(), remove };
    const bags = { getSnapshot: jest.fn(), setPacked: jest.fn(), updateEntry: jest.fn(async (_bagId: string, _entryId: string, _packed: boolean, _version: number) => {}) };
    const transportBag = jest.fn(async () => ({ entryId: row.id, packed: true, version: Number.MAX_SAFE_INTEGER + 1, clientOperationId: opId }));
    const engine = new SyncEngine({ memberId: pending.memberId, householdId: pending.householdId, operations: operations as never, trips: {} as never, bags: bags as never, transport: jest.fn(async () => ({ entryId: row.id, packed: true, version: 5, clientOperationId: opId })), transportBag });
    expect(await engine.syncPendingOperations()).toMatchObject({ paused: true, synced: 0 });
    expect(remove).not.toHaveBeenCalled();
    expect(bags.updateEntry).not.toHaveBeenCalled();
  });
  it('does not apply a conflict acknowledgement with an unsafe row version', async () => {
    const pending: PendingOperation = { id: opId, resourceType: 'bag', memberId: 'member-a', householdId: '11111111-1111-4111-8111-111111111111', tripId: bagId, entryId: row.id, packed: true, baseVersion: 4, status: 'pending', createdAt: '2026-12-06T00:00:00.000Z', errorCode: null };
    const operations = { enqueue: jest.fn(), list: jest.fn(async () => [pending]), get: jest.fn(), updateStatus: jest.fn(async (_id: string, _status: PendingOperation['status'], _code: PendingOperation['errorCode']) => {}), remove: jest.fn(async (_id: string) => true) };
    const bags = { getSnapshot: jest.fn(async () => ({ entries: [row] })), setPacked: jest.fn(async () => {}), updateEntry: jest.fn(async (_bagId: string, _entryId: string, _packed: boolean, _version: number) => {}) };
    const transportBag = jest.fn(async () => { throw Object.assign(new Error('stale'), { code: 'version_conflict', packed: false, version: Number.MAX_SAFE_INTEGER + 1 }); });
    const engine = new SyncEngine({ memberId: pending.memberId, householdId: pending.householdId, operations: operations as never, trips: {} as never, bags: bags as never, transport: jest.fn(async () => ({ entryId: row.id, packed: true, version: 5, clientOperationId: opId })), transportBag });
    expect(await engine.syncPendingOperations()).toMatchObject({ conflicts: 1, synced: 0 });
    expect(operations.updateStatus).toHaveBeenCalledWith(opId, 'conflict', 'version_conflict');
    expect(bags.updateEntry).not.toHaveBeenCalled();
  });

  it('keeps a bag row queued as a conflict and applies the canonical server state', async () => {
    const pending: PendingOperation = { id: opId, resourceType: 'bag', memberId: 'member-a', householdId: '11111111-1111-4111-8111-111111111111', tripId: bagId, entryId: row.id, packed: true, baseVersion: 4, status: 'pending', createdAt: '2026-12-06T00:00:00.000Z', errorCode: null };
    const operations = { enqueue: jest.fn(), list: jest.fn(async () => [pending]), get: jest.fn(), updateStatus: jest.fn(async (_id: string, _status: PendingOperation['status'], _code: PendingOperation['errorCode']) => {}), remove: jest.fn(async (_id: string) => true) };
    const bags = { getSnapshot: jest.fn(async (_bagId: string) => ({ entries: [row] })), setPacked: jest.fn(async (_bagId: string, _entryId: string, _packed: boolean) => {}), updateEntry: jest.fn(async (_bagId: string, _entryId: string, _packed: boolean, _version: number) => {}) };
    const transportBag = jest.fn(async () => { throw Object.assign(new Error('stale'), { code: 'version_conflict', packed: false, version: 8 }); });
    const engine = new SyncEngine({ memberId: pending.memberId, householdId: pending.householdId, operations: operations as never, trips: {} as never, bags: bags as never, transport: jest.fn(async () => ({ entryId: row.id, packed: true, version: 5, clientOperationId: opId })), transportBag });
    expect(await engine.syncPendingOperations()).toMatchObject({ conflicts: 1, synced: 0 });
    expect(operations.updateStatus).toHaveBeenCalledWith(opId, 'conflict', 'version_conflict');
    expect(bags.updateEntry).toHaveBeenCalledWith(bagId, row.id, false, 8);
  });
});
