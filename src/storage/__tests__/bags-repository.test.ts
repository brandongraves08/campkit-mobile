import { describe, expect, it } from '@jest/globals';
import { BagsRepository, BagSnapshotInput } from '../bags-repository';
import { migrateDatabase } from '../migrations';
import { TestSqliteDatabase } from './sqlite-test-harness';

const memberId = 'member-a';
const householdA = '11111111-1111-4111-8111-111111111111';
const householdB = '22222222-2222-4222-8222-222222222222';
const bagId = '33333333-3333-4333-8333-333333333333';
const gearId = '44444444-4444-4444-8444-444444444444';
const snapshot: BagSnapshotInput = {
  id: bagId, householdId: householdA, name: 'Main duffel', readOnly: false, readOnlyReason: null,
  trip: null, entryCount: 1, packedCount: 0, packedUnits: 0,
  packedWeightGrams: { estimatedGrams: 0, confirmedGrams: 0, totalGrams: 0 }, snapshotAt: '2026-12-06T12:00:00.000Z',
  entries: [{ id: '12', gearItemId: gearId, name: 'Synthetic stove', category: 'Cookware', quantity: 1, packed: false, version: 1, weightGrams: 350, totalWeightGrams: 350, verificationStatus: 'estimated' }],
};

async function database(householdId: string) {
  const native = new TestSqliteDatabase(':memory:', { requiresKey: false }) as any;
  const db = { execute: (sql: string) => native.execAsync(sql), run: (sql: string, params?: unknown[]) => native.runAsync(sql, params), getAll: (sql: string, params?: unknown[]) => native.getAllAsync(sql, params), getFirst: (sql: string, params?: unknown[]) => native.getFirstAsync(sql, params), transaction: async (task: (s: any) => Promise<unknown>) => native.withExclusiveTransactionAsync((tx: any) => task({ execute: (sql: string) => tx.execAsync(sql), run: (sql: string, params?: unknown[]) => tx.runAsync(sql, params), getAll: (sql: string, params?: unknown[]) => tx.getAllAsync(sql, params), getFirst: (sql: string, params?: unknown[]) => tx.getFirstAsync(sql, params) })), memberId, householdId };
  await migrateDatabase(db);
  return { db: native, repository: new BagsRepository(db as never) };
}

describe('encrypted household-scoped bag snapshots', () => {
  it('stores and lists only snapshots for the repository member+household scope', async () => {
    const a = await database(householdA); const b = await database(householdB);
    await a.repository.saveSnapshot(snapshot);
    expect(await a.repository.listSnapshots()).toHaveLength(1);
    expect(await b.repository.listSnapshots()).toEqual([]);
    await a.db.closeAsync(); await b.db.closeAsync();
  });

  it.each([
    ['malformed entry ID', { id: '0' }],
    ['zero row version', { version: 0 }],
    ['zero quantity', { quantity: 0 }],
    ['negative quantity', { quantity: -1 }],
    ['fractional row version', { version: 1.5 }],
    ['negative row version', { version: -1 }],
    ['fractional quantity', { quantity: 1.5 }],
    ['non-boolean packed state', { packed: 1 }],
    ['unknown verification status', { verificationStatus: 'maybe' }],
    ['negative weight', { weightGrams: -1 }],
  ])('rejects %s before replacing the valid cached snapshot', async (_rule, patch) => {
    const { db, repository } = await database(householdA);
    await repository.saveSnapshot(snapshot);
    const invalid = { ...snapshot, entries: [{ ...snapshot.entries[0], ...patch } as never] };
    await expect(repository.saveSnapshot(invalid)).rejects.toThrow(/invalid bag snapshot/i);
    await expect(repository.getSnapshot(bagId)).resolves.toMatchObject({ name: snapshot.name, entries: snapshot.entries });
    await db.closeAsync();
  });

  it('accepts the valid lower bound of quantity and row version', async () => {
    const { db, repository } = await database(householdA);
    await repository.saveSnapshot({ ...snapshot, entries: [{ ...snapshot.entries[0], quantity: 1, version: 1 }] });
    await expect(repository.getSnapshot(bagId)).resolves.toMatchObject({ entries: [{ quantity: 1, version: 1 }] });
    await db.closeAsync();
  });

  it('rejects a snapshot routed to another household without persisting it', async () => {
    const { db, repository } = await database(householdA);
    await expect(repository.saveSnapshot({ ...snapshot, householdId: householdB })).rejects.toThrow(/household/i);
    await expect(repository.listSnapshots()).resolves.toEqual([]);
    await db.closeAsync();
  });

  it('keeps completed and cancelled linked bags read-only in cached snapshots', async () => {
    const { db, repository } = await database(householdA);
    for (const status of ['completed', 'cancelled'] as const) {
      const id = status === 'completed' ? '55555555-5555-4555-8555-555555555555' : '77777777-7777-4777-8777-777777777777';
      await repository.saveSnapshot({ ...snapshot, id, trip: { id: '88888888-8888-4888-8888-888888888888', name: 'Synthetic trip', status }, readOnly: true, readOnlyReason: status });
      await expect(repository.getSnapshot(id)).resolves.toMatchObject({ readOnly: true, readOnlyReason: status });
    }
    await expect(repository.saveSnapshot({ ...snapshot, trip: { id: '88888888-8888-4888-8888-888888888888', name: 'Synthetic trip', status: 'completed' }, readOnly: false, readOnlyReason: null })).rejects.toThrow(/invalid bag snapshot/i);
    await db.closeAsync();
  });

  it('keeps same gear packed state independent in each cached bag', async () => {
    const { db, repository } = await database(householdA);
    const second = { ...snapshot, id: '55555555-5555-4555-8555-555555555555', name: 'Day pack', entries: [{ ...snapshot.entries[0], id: '13' }] };
    await repository.saveSnapshot(snapshot); await repository.saveSnapshot(second);
    await repository.setPacked(bagId, '12', true);
    expect((await repository.getSnapshot(bagId))?.entries[0].packed).toBe(true);
    expect((await repository.getSnapshot(bagId))?.packedWeightGrams).toEqual({ estimatedGrams: 350, confirmedGrams: 0, totalGrams: 350 });
    expect((await repository.getSnapshot(second.id))?.entries[0].packed).toBe(false);
    await db.closeAsync();
  });
});
