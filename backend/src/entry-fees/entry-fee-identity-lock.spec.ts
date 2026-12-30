import {jest} from '@jest/globals';
import {lockEntryFeeIdentityRead,lockEntryFeeIdentityWrite,assertFreshFeeIdentityMergeAllowed,hasFeeIdentityHistory} from './entry-fee-identity-lock';
import {ProfileMergeService} from '../auth/profile-merge.service';
import {CarMergeService} from '../participants/car-merge.service';
const a='123e4567-e89b-42d3-a456-426614174001',b='123e4567-e89b-42d3-a456-426614174002',admin='123e4567-e89b-42d3-a456-426614174003';
const person=(id:string)=>({id,firstName:'Иван',lastName:'Иванов',middleName:null,birthDate:null,phone:null,photoUrl:null,city:null,team:null,legacyId:null,usdIdToken:null,isPublic:true,user:null,teamMembership:null,cars:[],registrations:[],stageInspections:[]});
function tx(){return {$executeRaw:jest.fn<any>(),entryFeeParticipationCycle:{findFirst:jest.fn<any>().mockResolvedValue(null)}} as any}
it('uses disjoint shared/exclusive identity mutex before admission or merge',async()=>{
 const outer=tx();await lockEntryFeeIdentityRead(outer);await lockEntryFeeIdentityWrite(outer);
 expect(String(outer.$executeRaw.mock.calls[0][0])).toContain('pg_advisory_xact_lock_shared');
 expect(String(outer.$executeRaw.mock.calls[0][0])).toContain('usd-entry-fee-identity-v1');
 expect(String(outer.$executeRaw.mock.calls[1][0])).not.toContain('lock_shared');
});
it('fresh independent snapshot finds a cycle frozen during exclusive mutex wait, never trusts the stale outer snapshot',async()=>{
 const outer=tx(),fresh=tx();fresh.entryFeeParticipationCycle.findFirst.mockResolvedValue({id:'newly-frozen'});
 const db={$transaction:jest.fn<any>(async fn=>fn(fresh))};
 await lockEntryFeeIdentityWrite(outer);
 await expect(assertFreshFeeIdentityMergeAllowed(db as any,outer,{participantIds:[a,b]})).rejects.toMatchObject({response:{code:'FEE_IDENTITY_MERGE_PROTECTED'}});
 expect(fresh.entryFeeParticipationCycle.findFirst).toHaveBeenCalledWith({where:{OR:[{registration:{participantId:{in:[a,b]}}},{registration:{car:{participantId:{in:[a,b]}}}}]},select:{id:true}});
 expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function),expect.objectContaining({isolationLevel:'ReadCommitted'}));
});
it('unpriced exact pair remains allowed and car lookup is tied to both frozen IDs',async()=>{
 const outer=tx(),fresh=tx();
 await expect(assertFreshFeeIdentityMergeAllowed({$transaction:async(fn:any)=>fn(fresh)} as any,outer,{carIds:[a,b]})).resolves.toBeUndefined();
 expect(fresh.entryFeeParticipationCycle.findFirst).toHaveBeenCalledWith({where:{carId:{in:[a,b]}},select:{id:true}});
 expect(await hasFeeIdentityHistory(outer,{carIds:[a,b]})).toBe(false);
});
it('actual profile merge rejects paid identity before owner/account/car/registration mutations',async()=>{
 const outer=Object.assign(tx(),{
  user:{findUnique:jest.fn<any>().mockResolvedValue({id:admin,role:'ADMIN',isActive:true,emailVerifiedAt:new Date()}),updateMany:jest.fn()},
  participantMergeRedirect:{findUnique:jest.fn<any>().mockResolvedValue(null),findMany:jest.fn<any>().mockResolvedValue([]),create:jest.fn()},
  participant:{findMany:jest.fn<any>().mockResolvedValue([person(a),person(b)]),update:jest.fn()},
  participantLegacyEmail:{findMany:jest.fn<any>().mockResolvedValue([])},
  profileLinkRequest:{findMany:jest.fn<any>().mockResolvedValue([])},
  record:{findMany:jest.fn<any>().mockResolvedValue([])},disqualification:{findMany:jest.fn<any>().mockResolvedValue([])},
  importRow:{findMany:jest.fn<any>().mockResolvedValue([])},mediaUpload:{findMany:jest.fn<any>().mockResolvedValue([])},
  car:{updateMany:jest.fn()},registration:{updateMany:jest.fn()},auditLog:{create:jest.fn()},
 });
 outer.entryFeeParticipationCycle.findFirst.mockResolvedValue({id:'paid-cycle'});
 const db={$transaction:jest.fn<any>(async fn=>fn(outer))};
 await expect(new ProfileMergeService(db as any).merge(a,b,admin,a.slice(0,8))).rejects.toMatchObject({response:{code:'FEE_IDENTITY_MERGE_PROTECTED'}});
 expect(String(outer.$executeRaw.mock.calls[0][0])).toContain('usd-entry-fee-identity-v1');
 expect(outer.car.updateMany).not.toHaveBeenCalled();expect(outer.registration.updateMany).not.toHaveBeenCalled();expect(outer.participant.update).not.toHaveBeenCalled();expect(outer.user.updateMany).not.toHaveBeenCalled();
});
it('actual car merge commit takes exclusive mutex before Car plan and refuses fee history even if old preview was clean',async()=>{
 const outer=Object.assign(tx(),{carConfiguration:{updateMany:jest.fn()},registration:{updateMany:jest.fn()},car:{delete:jest.fn()}});
 const fresh=tx();fresh.entryFeeParticipationCycle.findFirst.mockResolvedValue({id:'late-cycle'});
 const db={user:{findUnique:jest.fn<any>().mockResolvedValue({id:admin,role:'ADMIN',isActive:true})},$transaction:jest.fn<any>().mockImplementationOnce(async fn=>fn(outer)).mockImplementationOnce(async fn=>fn(fresh))};
 const svc=new CarMergeService(db as any);
 const plan=jest.fn<any>().mockResolvedValue({source:{id:a},target:{id:b},counts:{},conflicts:[],fingerprint:'fresh'});
 (svc as any).plan=plan;
 await expect(svc.commit(admin,{sourceId:a,targetId:b,fingerprint:'fresh',confirmation:'ПЕРЕНЕСТИ'})).rejects.toMatchObject({response:{code:'FEE_IDENTITY_MERGE_PROTECTED'}});
 expect(outer.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(plan.mock.invocationCallOrder[0]);
 expect(outer.carConfiguration.updateMany).not.toHaveBeenCalled();expect(outer.registration.updateMany).not.toHaveBeenCalled();expect(outer.car.delete).not.toHaveBeenCalled();
});
