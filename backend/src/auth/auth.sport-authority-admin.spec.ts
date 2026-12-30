import {jest} from '@jest/globals';
import {AuthService} from './auth.service';

describe('legacy administration cannot accidentally activate regional authority',()=>{
  const user={id:'regional-user',role:'PARTICIPANT',customRoleId:'legacy',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:new Date()};
  const actor={id:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date()};
  let db:any,service:AuthService;
  beforeEach(()=>{
    const tx={$queryRaw:jest.fn(async(sql:TemplateStringsArray,...values:unknown[])=>sql.join('').includes('USD_LEGACY_AUTHORITY_V1')?[{locked:''}]:values.map(id=>({id}))),$executeRaw:jest.fn(async()=>0),user:{findUnique:jest.fn(async(input:any)=>input.where.id==='admin'?actor:user),update:jest.fn()},role:{findUnique:jest.fn<()=>Promise<unknown>>().mockResolvedValue({id:'new-global'}),delete:jest.fn()},refreshSession:{updateMany:jest.fn()},auditLog:{create:jest.fn()}};
    db={...tx,$transaction:jest.fn(async(fn:any)=>fn(tx))};
    service=new AuthService(db,{} as never,{} as never);
  });
  it('rejects promoting a scoped account with a clear conflict rather than an invalid DB state',async()=>{
    await expect(service.adminSetRole(user.id,'ADMIN','admin')).rejects.toMatchObject({status:409});
    expect(db.user.update).not.toHaveBeenCalled();expect(db.refreshSession.updateMany).not.toHaveBeenCalled();expect(db.auditLog.create).not.toHaveBeenCalled();
  });
  it('rejects assigning a global custom role through the legacy form to a scoped account',async()=>{
    await expect(service.adminSetCustomRole(user.id,'new-global','admin')).rejects.toMatchObject({status:409});
    // Candidate Role is now locked before taking the target User lock. The
    // decisive scoped-mode check is still fresh and precedes every mutation.
    expect(db.user.update).not.toHaveBeenCalled();expect(db.refreshSession.updateMany).not.toHaveBeenCalled();expect(db.auditLog.create).not.toHaveBeenCalled();
  });
  it('rejects legacy deletion of a role still held by regional or stage grants',async()=>{
    for(const count of [{users:0,seriesRoleGrants:1,stageRoleGrants:0},{users:0,seriesRoleGrants:0,stageRoleGrants:1}]){
      db.role.findUnique.mockResolvedValue({id:'role-1',isSystem:false,_count:count});
      await expect(service.adminDeleteRole('role-1','admin')).rejects.toMatchObject({status:409});
    }
    expect(db.role.delete).not.toHaveBeenCalled();expect(db.auditLog.create).not.toHaveBeenCalled();
  });
});
