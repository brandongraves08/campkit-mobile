import { describe, expect, it, jest } from '@jest/globals';
import { OperationsRepository } from '../operations-repository';

describe('operation resource classification',()=>{
 it('rejects unsupported resource types before writing the durable queue',async()=>{const run=jest.fn(async()=>({changes:1,lastInsertRowId:1}));const db={memberId:'member-a',householdId:'11111111-1111-4111-8111-111111111111',run,getAll:jest.fn(),getFirst:jest.fn(),transaction:jest.fn()};const repo=new OperationsRepository(db as never);await expect(repo.enqueue({id:'66666666-6666-4666-8666-666666666666',resourceType:'bag-sync' as never,tripId:'33333333-3333-4333-8333-333333333333',entryId:'12',packed:true,baseVersion:1})).rejects.toThrow(/resource type/i);expect(run).not.toHaveBeenCalled();});
 it('persists bag operation classification explicitly for dispatch',async()=>{let values:unknown[]=[];const run=jest.fn(async(_sql:string,params:unknown[]=[])=>{values=params;return{changes:1,lastInsertRowId:1};});const repo=new OperationsRepository({memberId:'member-a',householdId:'11111111-1111-4111-8111-111111111111',run} as never);await expect(repo.enqueue({id:'66666666-6666-4666-8666-666666666666',resourceType:'bag',tripId:'33333333-3333-4333-8333-333333333333',entryId:'12',packed:true,baseVersion:1})).resolves.toMatchObject({resourceType:'bag'});expect(values.at(-1)).toBe('bag');});
});
