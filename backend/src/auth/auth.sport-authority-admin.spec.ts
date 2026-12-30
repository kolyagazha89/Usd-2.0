import {jest} from '@jest/globals';
import {AuthService} from './auth.service';

describe('legacy administration cannot accidentally activate regional authority',()=>{
  const user={id:'regional-user',role:'PARTICIPANT',customRoleId:'legacy',sportAuthorityMode:'SCOPED'};
  let db:any,service:AuthService;
  beforeEach(()=>{
    db={user:{findUnique:jest.fn().mockResolvedValue(user),update:jest.fn()},role:{findUnique:jest.fn(),delete:jest.fn()},$transaction:jest.fn()};
    service=new AuthService(db,{} as never,{} as never);
  });
  it('rejects promoting a scoped account with a clear conflict rather than an invalid DB state',async()=>{
    await expect(service.adminSetRole(user.id,'ADMIN','admin')).rejects.toMatchObject({status:409});
    expect(db.user.update).not.toHaveBeenCalled();expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('rejects assigning a global custom role through the legacy form to a scoped account',async()=>{
    await expect(service.adminSetCustomRole(user.id,'new-global','admin')).rejects.toMatchObject({status:409});
    expect(db.role.findUnique).not.toHaveBeenCalled();expect(db.user.update).not.toHaveBeenCalled();
  });
  it('rejects legacy deletion of a role still held by regional or stage grants',async()=>{
    for(const count of [{users:0,seriesRoleGrants:1,stageRoleGrants:0},{users:0,seriesRoleGrants:0,stageRoleGrants:1}]){
      db.role.findUnique.mockResolvedValue({id:'role-1',isSystem:false,_count:count});
      await expect(service.adminDeleteRole('role-1','admin')).rejects.toMatchObject({status:409});
    }
    expect(db.role.delete).not.toHaveBeenCalled();
  });
});
