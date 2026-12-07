import { CampKitDatabase, assertPackingEntryId, assertUuid } from './database';

export const TRIP_STATES = ['planned', 'confirmed', 'completed', 'cancelled'] as const;
export const GEAR_CATEGORIES = ['Backpack', 'Shelter', 'Sleep system', 'Cookware', 'Kitchen', 'Water', 'Lighting', 'Navigation', 'Tools & repair', 'Clothing', 'Climbing', 'Safety', 'Food storage', 'Other'] as const;
export const VERIFICATION_STATES = ['estimated', 'confirmed'] as const;
export interface BagEntrySnapshot { id: string; gearItemId: string; name: string; category: typeof GEAR_CATEGORIES[number]; quantity: number; packed: boolean; version: number; weightGrams: number | null; totalWeightGrams: number | null; verificationStatus: typeof VERIFICATION_STATES[number] }
export interface BagSnapshotInput { id: string; householdId: string; name: string; trip: { id: string; name: string; status: typeof TRIP_STATES[number] } | null; readOnly: boolean; readOnlyReason: 'completed' | 'cancelled' | null; entryCount: number; packedCount: number; packedUnits: number; packedWeightGrams: { estimatedGrams: number; confirmedGrams: number; totalGrams: number }; snapshotAt: string; entries: BagEntrySnapshot[] }
export interface BagSnapshot extends Omit<BagSnapshotInput, 'householdId'> { downloadedAt: string }
export interface BagSummary extends Omit<BagSnapshot, 'entries' | 'readOnly' | 'readOnlyReason'> {}
interface BagRow { bag_id: string; member_id: string; household_id: string; name: string; trip_id: string | null; trip_name: string | null; trip_status: string | null; read_only: number; read_only_reason: string | null; entry_count: number; packed_count: number; packed_units: number; estimated_grams: number; confirmed_grams: number; total_grams: number; snapshot_at: string; downloaded_at: string }
interface EntryRow { entry_id: string; gear_item_id: string; name: string; category: string; quantity: number; packed: number; version: number; weight_grams: number | null; total_weight_grams: number | null; verification_status: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function invalid(): never { throw new Error('Invalid bag snapshot'); }
function obj(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid(); return value as Record<string, unknown>; }
function text(value: unknown, max = 500): string { if (typeof value !== 'string' || !value.trim() || value.length > max) return invalid(); return value; }
function integer(value: unknown, min = 0): number { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) return invalid(); return value; }
function nullableWeight(value: unknown): number | null { return value === null ? null : integer(value); }
function parseEntry(input: unknown): BagEntrySnapshot {
  const e = obj(input);
  if (!Object.keys(e).every((key) => ['id','gearItemId','name','category','quantity','packed','version','weightGrams','totalWeightGrams','verificationStatus'].includes(key))) return invalid();
  try { assertPackingEntryId(String(e.id), 'bag entry'); } catch { return invalid(); }
  if (typeof e.gearItemId !== 'string' || !UUID.test(e.gearItemId) || typeof e.category !== 'string' || !GEAR_CATEGORIES.includes(e.category as BagEntrySnapshot['category']) || typeof e.verificationStatus !== 'string' || !VERIFICATION_STATES.includes(e.verificationStatus as BagEntrySnapshot['verificationStatus']) || typeof e.packed !== 'boolean') return invalid();
  return { id: String(e.id), gearItemId: e.gearItemId, name: text(e.name), category: e.category as BagEntrySnapshot['category'], quantity: integer(e.quantity, 1), packed: e.packed, version: integer(e.version, 1), weightGrams: nullableWeight(e.weightGrams), totalWeightGrams: nullableWeight(e.totalWeightGrams), verificationStatus: e.verificationStatus as BagEntrySnapshot['verificationStatus'] };
}
function validate(input: BagSnapshotInput, householdId: string): BagSnapshotInput {
  const b = obj(input);
  if (!Object.keys(b).every((key) => ['id','householdId','name','trip','readOnly','readOnlyReason','entryCount','packedCount','packedUnits','packedWeightGrams','snapshotAt','entries'].includes(key))) return invalid();
  assertUuid(String(b.id), 'bag');
  if (b.householdId !== householdId) throw new Error('Bag snapshot household mismatch');
  if (typeof b.readOnly !== 'boolean' || !Array.isArray(b.entries) || b.entries.length > 1000 || (b.trip !== null && b.trip !== undefined && typeof b.trip !== 'object')) return invalid();
  const trip = b.trip === null ? null : (() => { const t = obj(b.trip); assertUuid(String(t.id), 'trip'); if (typeof t.status !== 'string' || !TRIP_STATES.includes(t.status as BagSnapshotInput['trip'] extends infer _ ? typeof TRIP_STATES[number] : never)) return invalid(); return { id: String(t.id), name: text(t.name), status: t.status as typeof TRIP_STATES[number] }; })();
  const reason = b.readOnlyReason;
  if (reason !== null && reason !== 'completed' && reason !== 'cancelled') return invalid();
  if ((b.readOnly && (!trip || reason !== trip.status)) || (!b.readOnly && reason !== null) || (!b.readOnly && trip && (trip.status === 'completed' || trip.status === 'cancelled'))) return invalid();
  const entries = b.entries.map(parseEntry);
  if (new Set(entries.map((e) => e.id)).size !== entries.length || new Set(entries.map((e) => e.gearItemId)).size !== entries.length) return invalid();
  const weights = obj(b.packedWeightGrams);
  const packedWeightGrams = { estimatedGrams: integer(weights.estimatedGrams), confirmedGrams: integer(weights.confirmedGrams), totalGrams: integer(weights.totalGrams) };
  if (packedWeightGrams.totalGrams !== packedWeightGrams.estimatedGrams + packedWeightGrams.confirmedGrams) return invalid();
  const entryCount = integer(b.entryCount); const packedCount = integer(b.packedCount); const packedUnits = integer(b.packedUnits);
  if (entryCount !== entries.length || packedCount !== entries.filter((e) => e.packed).length || packedUnits !== entries.filter((e) => e.packed).reduce((n,e) => n+e.quantity,0) || packedCount > entryCount) return invalid();
  return { id: String(b.id), householdId, name: text(b.name,160), trip, readOnly: b.readOnly, readOnlyReason: reason, entryCount, packedCount, packedUnits, packedWeightGrams, snapshotAt: text(b.snapshotAt,64), entries };
}
const BAG_COLS = 'bag_id, member_id, household_id, name, trip_id, trip_name, trip_status, read_only, read_only_reason, entry_count, packed_count, packed_units, estimated_grams, confirmed_grams, total_grams, snapshot_at, downloaded_at';
function toSnapshot(row: BagRow, entries: EntryRow[]): BagSnapshot {
  return { id: row.bag_id, name: row.name, trip: row.trip_id ? { id: row.trip_id, name: row.trip_name ?? '', status: row.trip_status as typeof TRIP_STATES[number] } : null, readOnly: row.read_only === 1, readOnlyReason: row.read_only_reason as BagSnapshot['readOnlyReason'], entryCount: row.entry_count, packedCount: row.packed_count, packedUnits: row.packed_units, packedWeightGrams: { estimatedGrams: row.estimated_grams, confirmedGrams: row.confirmed_grams, totalGrams: row.total_grams }, snapshotAt: row.snapshot_at, downloadedAt: row.downloaded_at, entries: entries.map((e) => ({ id: e.entry_id, gearItemId: e.gear_item_id, name: e.name, category: e.category as BagEntrySnapshot['category'], quantity: e.quantity, packed: e.packed === 1, version: e.version, weightGrams: e.weight_grams, totalWeightGrams: e.total_weight_grams, verificationStatus: e.verification_status as BagEntrySnapshot['verificationStatus'] })) };
}
export class BagsRepository {
  constructor(private readonly database: CampKitDatabase) {}
  async saveSnapshot(input: BagSnapshotInput): Promise<BagSnapshot> {
    const bag = validate(input, this.database.householdId); const { memberId, householdId } = this.database; const downloadedAt = new Date().toISOString();
    await this.database.transaction(async (s) => {
      await s.run(`INSERT INTO bags (${BAG_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(member_id,household_id,bag_id) DO UPDATE SET name=excluded.name,trip_id=excluded.trip_id,trip_name=excluded.trip_name,trip_status=excluded.trip_status,read_only=excluded.read_only,read_only_reason=excluded.read_only_reason,entry_count=excluded.entry_count,packed_count=excluded.packed_count,packed_units=excluded.packed_units,estimated_grams=excluded.estimated_grams,confirmed_grams=excluded.confirmed_grams,total_grams=excluded.total_grams,snapshot_at=excluded.snapshot_at,downloaded_at=excluded.downloaded_at`, [bag.id,memberId,householdId,bag.name,bag.trip?.id ?? null,bag.trip?.name ?? null,bag.trip?.status ?? null,bag.readOnly?1:0,bag.readOnlyReason,bag.entryCount,bag.packedCount,bag.packedUnits,bag.packedWeightGrams.estimatedGrams,bag.packedWeightGrams.confirmedGrams,bag.packedWeightGrams.totalGrams,bag.snapshotAt,downloadedAt]);
      await s.run('DELETE FROM bag_entries WHERE member_id=? AND household_id=? AND bag_id=?',[memberId,householdId,bag.id]);
      for (const [position,e] of bag.entries.entries()) await s.run('INSERT INTO bag_entries (member_id,household_id,bag_id,entry_id,gear_item_id,position,name,category,quantity,packed,version,weight_grams,total_weight_grams,verification_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[memberId,householdId,bag.id,e.id,e.gearItemId,position,e.name,e.category,e.quantity,e.packed?1:0,e.version,e.weightGrams,e.totalWeightGrams,e.verificationStatus]);
    });
    return { ...bag, downloadedAt };
  }
  private async row(id: string) { assertUuid(id,'bag'); return this.database.getFirst<BagRow>(`SELECT ${BAG_COLS} FROM bags WHERE member_id=? AND household_id=? AND bag_id=?`,[this.database.memberId,this.database.householdId,id]); }
  private async entries(id: string) { return this.database.getAll<EntryRow>('SELECT entry_id,gear_item_id,name,category,quantity,packed,version,weight_grams,total_weight_grams,verification_status FROM bag_entries WHERE member_id=? AND household_id=? AND bag_id=? ORDER BY position',[this.database.memberId,this.database.householdId,id]); }
  async getSnapshot(id: string): Promise<BagSnapshot | null> { const row = await this.row(id); return row ? toSnapshot(row,await this.entries(id)) : null; }
  async listSnapshots(): Promise<BagSummary[]> { const rows = await this.database.getAll<BagRow>(`SELECT ${BAG_COLS} FROM bags WHERE member_id=? AND household_id=? ORDER BY name,bag_id`,[this.database.memberId,this.database.householdId]); return rows.map((r) => { const { entries: _entries, readOnly: _ro, readOnlyReason: _reason, ...summary } = toSnapshot(r,[]); return summary; }); }
  private async recalculate(bagId:string){const rows=await this.database.getAll<{quantity:number;packed:number;total_weight_grams:number|null;verification_status:string}>('SELECT quantity,packed,total_weight_grams,verification_status FROM bag_entries WHERE member_id=? AND household_id=? AND bag_id=?',[this.database.memberId,this.database.householdId,bagId]);const packed=rows.filter(r=>r.packed===1);const estimated=packed.filter(r=>r.verification_status==='estimated').reduce((n,r)=>n+(r.total_weight_grams??0),0);const confirmed=packed.filter(r=>r.verification_status==='confirmed').reduce((n,r)=>n+(r.total_weight_grams??0),0);await this.database.run('UPDATE bags SET packed_count=?,packed_units=?,estimated_grams=?,confirmed_grams=?,total_grams=? WHERE member_id=? AND household_id=? AND bag_id=?',[packed.length,packed.reduce((n,r)=>n+r.quantity,0),estimated,confirmed,estimated+confirmed,this.database.memberId,this.database.householdId,bagId]);}
  async setPacked(bagId: string, entryId: string, packed: boolean): Promise<void> { assertUuid(bagId,'bag'); assertPackingEntryId(entryId,'bag entry'); if(typeof packed!=='boolean') invalid(); const result=await this.database.run('UPDATE bag_entries SET packed=? WHERE member_id=? AND household_id=? AND bag_id=? AND entry_id=?',[packed?1:0,this.database.memberId,this.database.householdId,bagId,entryId]); if(!result.changes) throw new Error('Bag entry is not available in this household snapshot'); await this.recalculate(bagId); }
  async updateEntry(bagId: string, entryId: string, packed: boolean, version: number): Promise<void> { assertUuid(bagId,'bag'); assertPackingEntryId(entryId,'bag entry'); if(typeof packed!=='boolean'||!Number.isSafeInteger(version)||version<1) invalid(); const r=await this.database.run('UPDATE bag_entries SET packed=?,version=? WHERE member_id=? AND household_id=? AND bag_id=? AND entry_id=?',[packed?1:0,version,this.database.memberId,this.database.householdId,bagId,entryId]); if(!r.changes) throw new Error('Bag entry is not available in this household snapshot'); await this.recalculate(bagId); }
  async deleteSnapshot(id: string): Promise<boolean> { assertUuid(id,'bag'); let removed=false; await this.database.transaction(async(s)=>{ await s.run('DELETE FROM bag_entries WHERE member_id=? AND household_id=? AND bag_id=?',[this.database.memberId,this.database.householdId,id]); const result=await s.run('DELETE FROM bags WHERE member_id=? AND household_id=? AND bag_id=?',[this.database.memberId,this.database.householdId,id]); removed=result.changes>0; }); return removed; }
}
