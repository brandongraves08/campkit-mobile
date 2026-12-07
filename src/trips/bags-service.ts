import * as Crypto from 'expo-crypto';
import * as Network from 'expo-network';
import { BagsApi } from '../api/bags-api';
import { AccountVault } from '../storage/account-vault';
import { BagSnapshotInput, BagSnapshot, BagSummary, BagEntrySnapshot, BagsRepository, GEAR_CATEGORIES, TRIP_STATES, VERIFICATION_STATES } from '../storage/bags-repository';
import { OperationsRepository } from '../storage/operations-repository';
import { TripsRepository } from '../storage/trips-repository';
import { SyncEngine } from '../sync/sync-engine';

function record(v: unknown): Record<string, unknown> { if(!v||typeof v!=='object'||Array.isArray(v)) throw new Error('Invalid bag snapshot'); return v as Record<string,unknown>; }
function text(v: unknown, max=500): string { if(typeof v!=='string'||!v.trim()||v.length>max) throw new Error('Invalid bag snapshot'); return v; }
function int(v: unknown,min=0): number { if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min) throw new Error('Invalid bag snapshot'); return v; }
function nullableInt(v: unknown): number|null { return v===null?null:int(v); }
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function requireUuid(v:unknown):string{if(typeof v!=='string'||!UUID.test(v))throw new Error('Invalid bag snapshot');return v;}
function parseEntry(v: unknown): BagEntrySnapshot {
 const e=record(v); const weight= e.weight_grams === null || e.weight_grams===undefined ? null : int(e.weight_grams); const total=e.total_weight_grams===null||e.total_weight_grams===undefined?null:int(e.total_weight_grams);
 if(!Object.keys(e).every(k=>['id','gear_item_id','name','category','quantity','packed','version','weight_grams','total_weight_grams','verification_status'].includes(k))||typeof e.id!=='number'||!Number.isSafeInteger(e.id)||e.id<1||typeof e.packed!=='boolean'||typeof e.category!=='string'||!GEAR_CATEGORIES.includes(e.category as never)||typeof e.verification_status!=='string'||!VERIFICATION_STATES.includes(e.verification_status as never)) throw new Error('Invalid bag snapshot row');
 return { id:String(e.id), gearItemId:requireUuid(e.gear_item_id), name:text(e.name), category:e.category as BagEntrySnapshot['category'], quantity:int(e.quantity,1), packed:e.packed, version:int(e.version,1), weightGrams:weight,totalWeightGrams:total,verificationStatus:e.verification_status as BagEntrySnapshot['verificationStatus'] };
}
function parseBag(v: unknown, householdId: string): BagSnapshotInput {
 const outer=record(v); const raw=outer.bag??v; const b=record(raw); const tripValue=b.trip;
 let trip: BagSnapshotInput['trip']=null;
 if(tripValue!==null&&tripValue!==undefined){const t=record(tripValue); if(!Object.keys(t).every(k=>['id','name','status'].includes(k))||typeof t.id!=='string'||typeof t.status!=='string'||!TRIP_STATES.includes(t.status as never)) throw new Error('Invalid bag snapshot'); trip={id:requireUuid(t.id),name:text(t.name),status:t.status as never};}
 const weights=record(b.packed_weight_grams); if(!Object.keys(weights).every(k=>['estimated_grams','confirmed_grams','total_grams'].includes(k)))throw new Error('Invalid bag snapshot'); const entries=Array.isArray(b.entries)?b.entries.map(parseEntry):(()=>{throw new Error('Invalid bag snapshot');})();
 const entryCount=int(b.entry_count); const packedCount=int(b.packed_count); const packedUnits=int(b.packed_units); const estimated=int(weights.estimated_grams); const confirmed=int(weights.confirmed_grams); const total=int(weights.total_grams);
 if(typeof b.read_only!=='boolean'||entryCount!==entries.length||packedCount!==entries.filter(e=>e.packed).length||packedUnits!==entries.filter(e=>e.packed).reduce((n,e)=>n+e.quantity,0)||packedCount>entryCount||total!==estimated+confirmed||!Object.keys(b).every(k=>['id','name','trip','read_only','read_only_reason','entry_count','packed_count','packed_units','packed_weight_grams','snapshot_at','entries'].includes(k))) throw new Error('Invalid bag snapshot');
 const reason=b.read_only_reason; if(!Object.prototype.hasOwnProperty.call(b,'read_only_reason')||(reason!==null&&reason!=='completed'&&reason!=='cancelled')) throw new Error('Invalid bag snapshot'); if((b.read_only&&(!trip||reason!==trip.status))||(!b.read_only&&reason!==null)||(trip&&(trip.status==='completed'||trip.status==='cancelled')&&!b.read_only)) throw new Error('Invalid bag snapshot');
 return { id:requireUuid(b.id),householdId,name:text(b.name,160),trip,readOnly:b.read_only,readOnlyReason:reason as BagSnapshotInput['readOnlyReason'],entryCount,packedCount,packedUnits,packedWeightGrams:{estimatedGrams:estimated,confirmedGrams:confirmed,totalGrams:total},snapshotAt:text(b.snapshot_at,64),entries };
}
function parseList(v:unknown):BagSummary[]{const body=record(v);if(!Array.isArray(body.bags)||body.bags.length>1000)throw new Error('Invalid bag list response');return body.bags.map(v=>{const b=record(v);if(!Object.keys(b).every(k=>['id','name','trip','entry_count','packed_count','packed_units','packed_weight_grams','snapshot_at'].includes(k)))throw new Error('Invalid bag list response');let trip:BagSnapshot['trip']=null;if(b.trip!==null&&b.trip!==undefined){const t=record(b.trip);if(!Object.keys(t).every(k=>['id','name','status'].includes(k))||typeof t.id!=='string'||typeof t.status!=='string'||!TRIP_STATES.includes(t.status as never))throw new Error('Invalid bag list response');trip={id:requireUuid(t.id),name:text(t.name),status:t.status as never};}const w=record(b.packed_weight_grams);if(!Object.keys(w).every(k=>['estimated_grams','confirmed_grams','total_grams'].includes(k)))throw new Error('Invalid bag list response');const entryCount=int(b.entry_count);const packedCount=int(b.packed_count);const packedUnits=int(b.packed_units);const estimatedGrams=int(w.estimated_grams);const confirmedGrams=int(w.confirmed_grams);const totalGrams=int(w.total_grams);if(packedCount>entryCount||totalGrams!==estimatedGrams+confirmedGrams)throw new Error('Invalid bag list response');return{id:requireUuid(b.id),name:text(b.name,160),trip,entryCount,packedCount,packedUnits,packedWeightGrams:{estimatedGrams,confirmedGrams,totalGrams},snapshotAt:text(b.snapshot_at,64),downloadedAt:''};});}
type Options={ api:BagsApi; memberId:string; householdId:()=>Promise<string|null>; repository:(id:string)=>Promise<BagsRepository>; operations:(id:string)=>Promise<OperationsRepository>; trips:(id:string)=>Promise<TripsRepository>; online?:()=>Promise<boolean>; id?:()=>string };
export class BagsService {
 private readonly makeId:()=>string;
 constructor(private readonly options:Options){this.makeId=options.id??(()=>Crypto.randomUUID());}
 private async household(){const id=await this.options.householdId();if(!id)throw new Error('Select a household before opening bags');return id;}
 private async engine(){const householdId=await this.household();const bags=await this.options.repository(householdId);const operations=await this.options.operations(householdId);const trips=await this.options.trips(householdId);return new SyncEngine({memberId:this.options.memberId,householdId,bags,operations,trips,transport:async()=>{throw new Error('Unexpected trip operation in bag engine');},transportBag:(op)=>this.options.api.setPacked(op.tripId,op.entryId,{packed:op.packed,baseVersion:op.baseVersion,clientOperationId:op.id})});}
 private async requireOnline(){if(this.options.online&&!(await this.options.online()))throw new Error('Connect to sync bag changes while offline.');}
 async refreshBags():Promise<BagSummary[]>{try{return parseList(await this.options.api.list());}catch(error){const e=error as {code?:string};if(e.code!=='network_error')throw error;return(await(await this.options.repository(await this.household())).listSnapshots());}}
 async getDownloadedBags(){return (await this.options.repository(await this.household())).listSnapshots();}
 async getSnapshot(id:string){return (await this.options.repository(await this.household())).getSnapshot(id);}
 async downloadBag(id:string){const household=await this.household();const snapshot=parseBag(await this.options.api.get(id),household);return (await this.options.repository(household)).saveSnapshot(snapshot);}
 async setPacked(id:string,entry:string,packed:boolean){return (await this.engine()).setBagPackedState(id,entry,packed);}
 async syncPendingOperations(){return (await this.engine()).syncPendingOperations();}
 async listOperations(){return (await this.options.operations(await this.household())).list();}
 private async persistResponse(response:unknown, bagId?:string){const household=await this.household();const parsed=parseBag(response,household);const saved=await (await this.options.repository(household)).saveSnapshot(parsed);return bagId&&saved.id!==bagId?this.downloadBag(bagId):saved;}
 async create(name:string,tripId:string|null=null){await this.requireOnline();return this.persistResponse(await this.options.api.create({name,tripId,clientOperationId:this.makeId()}));}
 async rename(id:string,name:string){await this.requireOnline();await this.options.api.update(id,{name,clientOperationId:this.makeId()});return this.downloadBag(id);}
 async linkTrip(id:string,tripId:string|null){await this.requireOnline();await this.options.api.update(id,{tripId,clientOperationId:this.makeId()});return this.downloadBag(id);}
 async delete(id:string){await this.requireOnline();await this.options.api.remove(id,this.makeId());return (await this.options.repository(await this.household())).deleteSnapshot(id);}
 async add(id:string,gearId:string,quantity:number){await this.requireOnline();await this.options.api.addEntry(id,gearId,quantity,this.makeId());return this.downloadBag(id);}
 async updateQuantity(id:string,entry:BagEntrySnapshot,quantity:number){await this.requireOnline();await this.options.api.updateEntry(id,entry.id,quantity,entry.version,this.makeId());return this.downloadBag(id);}
 async removeEntry(id:string,entry:BagEntrySnapshot){await this.requireOnline();await this.options.api.removeEntry(id,entry.id,entry.version,this.makeId());return this.downloadBag(id);}
 async move(id:string,entry:BagEntrySnapshot,destination:string){await this.requireOnline();await this.options.api.moveEntry(id,entry.id,destination,entry.version,this.makeId());await this.downloadBag(id);return this.downloadBag(destination);}
 async listGear(){return this.options.api.gear();}
}
const vault=new AccountVault();
export function createBagsService(api:BagsApi,memberId:string,householdId:()=>Promise<string|null>):BagsService{return new BagsService({api,memberId,householdId,online:async()=>(await Network.getNetworkStateAsync()).isConnected===true,repository:async(h)=>(await vault.openAccount(memberId,h)).bags,operations:async(h)=>(await vault.openAccount(memberId,h)).operations,trips:async(h)=>(await vault.openAccount(memberId,h)).trips});}
export async function clearBagsForSignOut(memberId:string){await vault.clearAccount(memberId);}
