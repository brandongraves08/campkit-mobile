import { describe, expect, it, jest } from '@jest/globals';
import { BagsService } from '../bags-service';
import { BagSnapshotInput, GEAR_CATEGORIES } from '../../storage/bags-repository';

const householdId='11111111-1111-4111-8111-111111111111';const bagId='33333333-3333-4333-8333-333333333333';const gearId='44444444-4444-4444-8444-444444444444';
const response={id:bagId,name:'Main duffel',trip:null,read_only:false,read_only_reason:null,entry_count:1,packed_count:0,packed_units:0,packed_weight_grams:{estimated_grams:0,confirmed_grams:0,total_grams:0},snapshot_at:'2026-12-06T12:00:00.000Z',entries:[{id:12,gear_item_id:gearId,name:'Synthetic stove',category:'Cookware',quantity:1,packed:false,version:1,weight_grams:null,total_weight_grams:null,verification_status:'estimated'}]};
function setup(){const repository={saveSnapshot:jest.fn(async(input:BagSnapshotInput)=>({...input,downloadedAt:'2026-12-06T12:00:00.000Z'})),listSnapshots:jest.fn(async()=>[]),getSnapshot:jest.fn(async(_id?:string)=>null),deleteSnapshot:jest.fn(async(_id:string)=>true),setPacked:jest.fn(async()=>{}),updateEntry:jest.fn(async()=>{})};const api={get:jest.fn(async(_id:string)=>response),list:jest.fn(async()=>({bags:[]})),create:jest.fn(async(_input:unknown)=>({bag:response})),update:jest.fn(async(..._args:unknown[])=>undefined),remove:jest.fn(async(..._args:unknown[])=>undefined),addEntry:jest.fn(async(..._args:unknown[])=>undefined),updateEntry:jest.fn(async(..._args:unknown[])=>undefined),removeEntry:jest.fn(async(..._args:unknown[])=>undefined),moveEntry:jest.fn(async(..._args:unknown[])=>undefined),setPacked:jest.fn(),gear:jest.fn()};const service=new BagsService({api:api as never,memberId:'member-a',householdId:async()=>householdId,repository:async()=>repository as never,operations:async()=>({} as never),trips:async()=>({} as never),online:async()=>true,id:()=> '66666666-6666-4666-8666-666666666666'});return{service,api,repository};}

describe('BagsService contract',()=>{
 it('strictly parses the downloaded bag snapshot before saving it to the household cache',async()=>{const{service,api,repository}=setup();await service.downloadBag(bagId);expect(repository.saveSnapshot).toHaveBeenCalledWith(expect.objectContaining({id:bagId,householdId,entries:[expect.objectContaining({id:'12',gearItemId:gearId,version:1})]}));api.get.mockResolvedValueOnce({...response,entries:[{...response.entries[0],version:0}]} as never);await expect(service.downloadBag(bagId)).rejects.toThrow(/bag snapshot/i);expect(repository.saveSnapshot).toHaveBeenCalledTimes(1);});
  it.each([
    ['zero quantity', { quantity: 0 }], ['negative quantity', { quantity: -1 }],
    ['fractional row version', { version: 1.5 }], ['negative row version', { version: -1 }],
  ])('rejects %s from a downloaded snapshot before cache replacement', async (_boundary, patch) => {
    const { service, api, repository } = setup();
    await service.downloadBag(bagId);
    api.get.mockResolvedValueOnce({ ...response, entries: [{ ...response.entries[0], ...patch }] } as never);
    await expect(service.downloadBag(bagId)).rejects.toThrow(/bag snapshot/i);
    expect(repository.saveSnapshot).toHaveBeenCalledTimes(1);
    await expect(repository.getSnapshot(bagId)).resolves.toBeNull();
  });
  it.each([
    ['unknown gear category', { entries: [{ ...response.entries[0], category: 'Mystery gear' }] }],
  ])('rejects %s before replacing the cached snapshot', async (_boundary, patch) => {
    const { service, api, repository } = setup();
    const cached = { id: bagId, name: 'Previously cached', householdId, entries: [] } as never;
    repository.getSnapshot.mockResolvedValue(cached);
    api.get.mockResolvedValueOnce({ ...response, ...patch } as never);

    await expect(service.downloadBag(bagId)).rejects.toThrow(/bag snapshot/i);
    expect(repository.saveSnapshot).not.toHaveBeenCalled();
    await expect(service.getSnapshot(bagId)).resolves.toBe(cached);
  });
  it('rejects a snapshot with an omitted read_only_reason without replacing the cached snapshot', async () => {
    const { service, api, repository } = setup();
    const cached = { id: bagId, name: 'Previously cached', householdId, entries: [] } as never;
    repository.getSnapshot.mockResolvedValue(cached);
    const malformed = { ...response } as Record<string, unknown>;
    delete malformed.read_only_reason;
    api.get.mockResolvedValueOnce(malformed as never);

    await expect(service.downloadBag(bagId)).rejects.toThrow(/bag snapshot/i);
    expect(repository.saveSnapshot).not.toHaveBeenCalled();
    await expect(service.getSnapshot(bagId)).resolves.toBe(cached);
  });
  it.each([
    ['unknown string', 'archived'],
    ['non-string value', 7],
  ])('rejects invalid read_only_reason (%s) before replacing the cached snapshot', async (_boundary, reason) => {
    const { service, api, repository } = setup();
    const cached = { id: bagId, name: 'Previously cached', householdId, entries: [] } as never;
    repository.getSnapshot.mockResolvedValue(cached);
    api.get.mockResolvedValueOnce({ ...response, read_only_reason: reason } as never);

    await expect(service.downloadBag(bagId)).rejects.toThrow(/bag snapshot/i);
    expect(repository.saveSnapshot).not.toHaveBeenCalled();
    await expect(service.getSnapshot(bagId)).resolves.toBe(cached);
  });
  it.each([
    ['null', response],
    ['completed', { ...response, read_only: true, read_only_reason: 'completed', trip: { id: '55555555-5555-4555-8555-555555555555', name: 'Trip', status: 'completed' } }],
    ['cancelled', { ...response, read_only: true, read_only_reason: 'cancelled', trip: { id: '55555555-5555-4555-8555-555555555555', name: 'Trip', status: 'cancelled' } }],
  ])('accepts valid read_only_reason %s', async (_reason, payload) => {
    const { service, api, repository } = setup();
    api.get.mockResolvedValueOnce(payload as never);

    await expect(service.downloadBag(bagId)).resolves.toMatchObject({ readOnlyReason: payload.read_only_reason ?? null });
    expect(repository.saveSnapshot).toHaveBeenCalledTimes(1);
  });
  it('pins the frozen gear category vocabulary', () => {
    expect(GEAR_CATEGORIES).toEqual([
      'Backpack', 'Shelter', 'Sleep system', 'Cookware', 'Kitchen', 'Water', 'Lighting',
      'Navigation', 'Tools & repair', 'Clothing', 'Climbing', 'Safety', 'Food storage', 'Other',
    ]);
  });
  it.each(GEAR_CATEGORIES)('accepts supported gear category %s', async (category) => {
    const { service, api, repository } = setup();
    api.get.mockResolvedValueOnce({ ...response, entries: [{ ...response.entries[0], category }] } as never);

    await expect(service.downloadBag(bagId)).resolves.toMatchObject({ entries: [{ category }] });
    expect(repository.saveSnapshot).toHaveBeenCalledTimes(1);
  });
  it('refuses structural writes offline with an explicit reconnect message and no request',async()=>{const{service,api}=setup();const offline=new BagsService({api:api as never,memberId:'member-a',householdId:async()=>householdId,repository:async()=>({} as never),operations:async()=>({} as never),trips:async()=>({} as never),online:async()=>false});await expect(offline.create('Main duffel')).rejects.toThrow(/connect to sync bag changes/i);expect(api.create).not.toHaveBeenCalled();await expect(service.create('')).resolves.toBeDefined();});
 it('rejects bag rows with unknown fields and malformed household gear identifiers',async()=>{const{service,api,repository}=setup();api.get.mockResolvedValueOnce({...response,entries:[{...response.entries[0],unexpected:'foreign payload'}]} as never);await expect(service.downloadBag(bagId)).rejects.toThrow(/invalid bag snapshot row/i);api.get.mockResolvedValueOnce({...response,entries:[{...response.entries[0],gear_item_id:'not-a-uuid'}]} as never);await expect(service.downloadBag(bagId)).rejects.toThrow(/invalid bag snapshot/i);expect(repository.saveSnapshot).not.toHaveBeenCalled();});
 it('rejects malformed bag-list rows and out-of-range packed progress',async()=>{const{service,api}=setup();api.list.mockResolvedValueOnce({bags:[{id:bagId,name:'Main',trip:null,entry_count:0,packed_count:1,packed_units:1,packed_weight_grams:{estimated_grams:0,confirmed_grams:0,total_grams:0},snapshot_at:'2026-12-06T12:00:00Z'}]} as never);await expect(service.refreshBags()).rejects.toThrow(/invalid bag list/i);api.list.mockResolvedValueOnce({bags:[{id:bagId,name:'Main',trip:null,entry_count:0,packed_count:0,packed_units:0,packed_weight_grams:{estimated_grams:0,confirmed_grams:0,total_grams:0},snapshot_at:'2026-12-06T12:00:00Z',unexpected:'mutable'}]} as never);await expect(service.refreshBags()).rejects.toThrow(/invalid bag list/i);});
 it('rejects snapshots whose packed progress disagrees with row values',async()=>{const{service,api,repository}=setup();api.get.mockResolvedValueOnce({...response,packed_count:1,packed_units:1} as never);await expect(service.downloadBag(bagId)).rejects.toThrow(/invalid bag snapshot/i);expect(repository.saveSnapshot).not.toHaveBeenCalled();});
 it('executes every structural journey online without consulting or adding to the offline queue',async()=>{
  const {api,repository}=setup();const operations=jest.fn(async()=>({enqueue:jest.fn(),list:jest.fn(async()=>[])} as never));
  const service=new BagsService({api:api as never,memberId:'member-a',householdId:async()=>householdId,repository:async()=>repository as never,operations,trips:async()=>({} as never),online:async()=>true,id:()=> '66666666-6666-4666-8666-666666666666'});
  const entry={id:'12',gearItemId:gearId,name:'Synthetic stove',category:'Cookware',quantity:1,packed:false,version:1,weightGrams:null,totalWeightGrams:null,verificationStatus:'estimated'} as never;
  await service.create('Weekend kit');await service.rename(bagId,'Weekend kit');await service.linkTrip(bagId,'55555555-5555-4555-8555-555555555555');await service.linkTrip(bagId,null);await service.delete(bagId);await service.add(bagId,gearId,2);await service.updateQuantity(bagId,entry,2);await service.removeEntry(bagId,entry);await service.move(bagId,entry,'55555555-5555-4555-8555-555555555555');
  expect(api.create).toHaveBeenCalledWith({name:'Weekend kit',tripId:null,clientOperationId:'66666666-6666-4666-8666-666666666666'});
  expect(api.update).toHaveBeenNthCalledWith(1,bagId,{name:'Weekend kit',clientOperationId:'66666666-6666-4666-8666-666666666666'});
  expect(api.update).toHaveBeenNthCalledWith(2,bagId,{tripId:'55555555-5555-4555-8555-555555555555',clientOperationId:'66666666-6666-4666-8666-666666666666'});
  expect(api.update).toHaveBeenNthCalledWith(3,bagId,{tripId:null,clientOperationId:'66666666-6666-4666-8666-666666666666'});
  expect(api.remove).toHaveBeenCalledWith(bagId,'66666666-6666-4666-8666-666666666666');expect(api.addEntry).toHaveBeenCalledWith(bagId,gearId,2,'66666666-6666-4666-8666-666666666666');
  expect(api.updateEntry).toHaveBeenCalledWith(bagId,'12',2,1,'66666666-6666-4666-8666-666666666666');expect(api.removeEntry).toHaveBeenCalledWith(bagId,'12',1,'66666666-6666-4666-8666-666666666666');expect(api.moveEntry).toHaveBeenCalledWith(bagId,'12','55555555-5555-4555-8555-555555555555',1,'66666666-6666-4666-8666-666666666666');
  expect(repository.deleteSnapshot).toHaveBeenCalledWith(bagId);expect(operations).not.toHaveBeenCalled();
 });
 it('refuses every structural journey offline without touching the API or queue',async()=>{
  const {api,repository}=setup();const operations=jest.fn(async()=>({enqueue:jest.fn(),list:jest.fn(async()=>[])} as never));
  const service=new BagsService({api:api as never,memberId:'member-a',householdId:async()=>householdId,repository:async()=>repository as never,operations,trips:async()=>({} as never),online:async()=>false});
  const entry={id:'12',gearItemId:gearId,name:'Synthetic stove',category:'Cookware',quantity:1,packed:false,version:1,weightGrams:null,totalWeightGrams:null,verificationStatus:'estimated'} as never;
  const writes=[()=>service.create('Weekend kit'),()=>service.rename(bagId,'Weekend kit'),()=>service.linkTrip(bagId,'55555555-5555-4555-8555-555555555555'),()=>service.linkTrip(bagId,null),()=>service.delete(bagId),()=>service.add(bagId,gearId,2),()=>service.updateQuantity(bagId,entry,2),()=>service.removeEntry(bagId,entry),()=>service.move(bagId,entry,'55555555-5555-4555-8555-555555555555')];
  for(const write of writes)await expect(write()).rejects.toThrow(/connect to sync bag changes/i);
  expect(api.create).not.toHaveBeenCalled();expect(api.update).not.toHaveBeenCalled();expect(api.remove).not.toHaveBeenCalled();expect(api.addEntry).not.toHaveBeenCalled();expect(api.updateEntry).not.toHaveBeenCalled();expect(api.removeEntry).not.toHaveBeenCalled();expect(api.moveEntry).not.toHaveBeenCalled();expect(operations).not.toHaveBeenCalled();
 });
 it('moves an entry by removing it from source and returning destination reset state',async()=>{
  const {service,api,repository}=setup();
  const source={...response,entry_count:0,packed_count:0,packed_units:0,entries:[]};const destination={...response,id:'55555555-5555-4555-8555-555555555555',entries:[{...response.entries[0],packed:false,version:1}],packed_count:0,packed_units:0};
  api.get.mockResolvedValueOnce(source as never).mockResolvedValueOnce(destination as never);
  const entry={id:'12',gearItemId:gearId,name:'Synthetic stove',category:'Cookware',quantity:1,packed:true,version:4,weightGrams:null,totalWeightGrams:null,verificationStatus:'estimated'} as never;
  await expect(service.move(bagId,entry,'55555555-5555-4555-8555-555555555555')).resolves.toMatchObject({id:'55555555-5555-4555-8555-555555555555',entries:[{id:'12',packed:false,version:1}]});
  expect(api.moveEntry).toHaveBeenCalledWith(bagId,'12','55555555-5555-4555-8555-555555555555',4,'66666666-6666-4666-8666-666666666666');
  expect(api.get).toHaveBeenNthCalledWith(1,bagId);expect(api.get).toHaveBeenNthCalledWith(2,'55555555-5555-4555-8555-555555555555');
  expect(repository.saveSnapshot).toHaveBeenCalledTimes(2);expect(repository.saveSnapshot).toHaveBeenNthCalledWith(1,expect.objectContaining({id:bagId,entries:[]}));expect(repository.saveSnapshot).toHaveBeenNthCalledWith(2,expect.objectContaining({id:'55555555-5555-4555-8555-555555555555',entries:[expect.objectContaining({packed:false,version:1})]}));
 });
});
