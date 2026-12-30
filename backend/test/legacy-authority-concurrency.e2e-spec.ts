import {randomUUID,createHash} from 'node:crypto';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {AuthController} from '../src/auth/auth.controller';
import {PrismaService} from '../src/prisma/prisma.service';
import {AuthService} from '../src/auth/auth.service';
import {AdminDeletionService} from '../src/admin-deletion/admin-deletion.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import {lockLegacyAuthority,lockLegacyRole} from '../src/auth/legacy-authority-lock';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

// Explicit isolated native PG18 only; no repository/production DB access.
const integration=process.env.USD_LEGACY_AUTHORITY_TEST==='1'?describe:describe.skip;
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};};
const settled=<T>(promise:Promise<T>)=>promise.then(value=>({ok:true as const,value}),error=>({ok:false as const,error}));
integration('legacy authority lock protocol on native PostgreSQL',()=>{
 let db:PrismaService,service:AuthService,deletion:AdminDeletionService;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/usd_identity_legacy_authority')throw Error('Only isolated localhost usd_identity_legacy_authority database allowed');
  db=new PrismaService();await db.$connect();const server=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS "database", current_setting('server_version_num')::int AS version`;if(server.length!==1||server[0].database!=='usd_identity_legacy_authority'||server[0].version<180000||server[0].version>=190000)throw Error('Verified dedicated PostgreSQL 18 database required');if(await db.user.count()||await db.stage.count()||await db.season.count())throw Error('Isolated database must contain zero User, Stage and Season rows before fixture');service=new AuthService(db,new JwtService({secret:'isolated-native-session-test-only'}),{} as never);deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
 },15000);
 afterAll(async()=>{await db?.$disconnect()});
 const user=(role:'ADMIN'|'PARTICIPANT')=>db.user.create({data:{email:randomUUID()+'@legacy-authority.invalid',passwordHash:'unused',role,isActive:true,emailVerifiedAt:new Date()}});
 const role=()=>db.role.create({data:{key:'test-'+randomUUID(),name:'Legacy concurrency fixture',permissions:{stages:['view']}}});
 async function waitForLock(pattern:string){const deadline=Date.now()+2500;while(Date.now()<deadline){const rows=await db.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE ${pattern}) AS waiting`;if(rows[0]?.waiting)return;await new Promise(r=>setTimeout(r,25));}throw Error('Expected native lock waiter was not observed: '+pattern);}
 it('assignment commits while role deletion waits; fresh count rejects silent cascade',async()=>{
  const admin=await user('ADMIN'),target=await user('PARTICIPANT'),r=await role();const entered=deferred(),release=deferred();
  // Deliberately use raw existing FK behavior outside the service gate, so the
  // test proves the Role FOR UPDATE + later count, not only advisory locking.
  const holder=settled(db.$transaction(async tx=>{await tx.user.update({where:{id:target.id},data:{customRoleId:r.id}});entered.resolve();await release.promise;},{isolationLevel:'ReadCommitted',timeout:15000}));
  await entered.promise;const removing=settled(service.adminDeleteRole(r.id,admin.id));
  try{await waitForLock('%FROM "Role"%FOR UPDATE%');}finally{release.resolve();}
  expect((await holder).ok).toBe(true);const result=await removing;expect(result.ok).toBe(false);if(!result.ok)expect(result.error.status).toBe(409);
  expect((await db.user.findUniqueOrThrow({where:{id:target.id}})).customRoleId).toBe(r.id);expect(await db.role.findUnique({where:{id:r.id}})).not.toBeNull();
  expect(await db.auditLog.count({where:{action:'ROLE_DELETED',entityId:r.id}})).toBe(0);
 },20000);
 it('role deletion wins; waiting assignment does not resurrect or silently clear global role',async()=>{
  const admin=await user('ADMIN'),target=await user('PARTICIPANT'),r=await role();const entered=deferred(),release=deferred();
  // Hold a real role row deletion without the advisory gate, forcing
  // adminSetCustomRole to wait on its KEY SHARE instead of just the mutex.
  const holder=settled(db.$transaction(async tx=>{expect(await lockLegacyRole(tx,r.id,'EDIT_OR_DELETE')).toBe(true);await tx.role.delete({where:{id:r.id}});entered.resolve();await release.promise;},{isolationLevel:'ReadCommitted',timeout:15000}));
  await entered.promise;const assigning=settled(service.adminSetCustomRole(target.id,r.id,admin.id));try{await waitForLock('%FROM "Role"%FOR KEY SHARE%');}finally{release.resolve();}
  expect((await holder).ok).toBe(true);const result=await assigning;expect(result.ok).toBe(false);if(!result.ok)expect(result.error.status).toBe(404);
  expect((await db.user.findUniqueOrThrow({where:{id:target.id}})).customRoleId).toBeNull();expect(await db.role.findUnique({where:{id:r.id}})).toBeNull();expect(await db.auditLog.count({where:{action:'USER_CUSTOM_ROLE_CHANGED',entityId:target.id}})).toBe(0);
 },20000);
 it('simultaneous mutual deactivation/demotion permits only one current administrator action',async()=>{
  const a=await user('ADMIN'),b=await user('ADMIN');
  const outcomes=await Promise.all([settled(service.adminSetActive(b.id,false,a.id)),settled(service.adminSetRole(a.id,'PARTICIPANT',b.id))]);
  expect(outcomes.filter(x=>x.ok)).toHaveLength(1);const denied=outcomes.find(x=>!x.ok);if(denied&&!denied.ok)expect(denied.error.status).toBe(403);
  expect(await db.user.count({where:{id:{in:[a.id,b.id]},role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:{not:null}}})).toBe(1);
  expect(await db.auditLog.count({where:{entityId:{in:[a.id,b.id]},action:{in:['USER_DEACTIVATED','USER_ROLE_CHANGED']}}})).toBe(1);
 },20000);
 it('waits on the lower sorted User before taking higher actor row, compatible with wiki/studio multi-user locking',async()=>{
  const a=await user('ADMIN'),b=await user('ADMIN'),ordered=[a,b].sort((x,y)=>x.id<y.id?-1:1),target=ordered[0],actor=ordered[1];const entered=deferred(),continueHolder=deferred(),higherLocked=deferred(),release=deferred();
  const holder=settled(db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM "User" WHERE id=${target.id} FOR UPDATE`;entered.resolve();await continueHolder.promise;await tx.$queryRaw`SELECT id FROM "User" WHERE id=${actor.id} FOR UPDATE`;higherLocked.resolve();await release.promise;},{isolationLevel:'ReadCommitted',timeout:15000}));
  await entered.promise;const mutating=settled(service.adminSetActive(target.id,false,actor.id));
  let deadline:ReturnType<typeof setTimeout>|undefined;try{await waitForLock('%ORDER BY id FOR NO KEY UPDATE%');continueHolder.resolve();await Promise.race([higherLocked.promise,new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(Error('sorted holder could not lock higher User')),2000)})]);}finally{if(deadline)clearTimeout(deadline);continueHolder.resolve();release.resolve();}
  expect((await holder).ok).toBe(true);expect((await mutating).ok).toBe(true);expect((await db.user.findUniqueOrThrow({where:{id:target.id}})).isActive).toBe(false);
 },20000);
 it('actual refresh waits behind family while holding User SHARE; deactivation then revokes the committed successor',async()=>{
  const actor=await user('ADMIN'),target=await user('PARTICIPANT'),familyId=randomUUID(),token=randomUUID(),tokenHash=createHash('sha256').update(token).digest('hex');await db.refreshSession.create({data:{userId:target.id,familyId,tokenHash,expiresAt:new Date(Date.now()+60_000)}});
  const entered=deferred(),release=deferred();const holder=settled(db.$transaction(async tx=>{await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('USD_AUTH_SESSION_FAMILY'),hashtext(${familyId}))::text AS locked`;entered.resolve();await release.promise;},{isolationLevel:'ReadCommitted',timeout:15000}));await entered.promise;
  const rotating=settled(service.refresh(token));let deactivate:Promise<{ok:boolean}>|undefined;
  try{await waitForLock('%USD_AUTH_SESSION_FAMILY%');deactivate=settled(service.adminSetActive(target.id,false,actor.id));await waitForLock('%ORDER BY id FOR NO KEY UPDATE%');}finally{release.resolve();}
  expect((await holder).ok).toBe(true);const refreshed=await rotating;expect(refreshed.ok).toBe(true);expect((await deactivate!).ok).toBe(true);
  expect(await db.refreshSession.count({where:{userId:target.id,familyId}})).toBe(2);expect(await db.refreshSession.count({where:{userId:target.id,familyId,revokedAt:null}})).toBe(0);
  await service.adminSetActive(target.id,true,actor.id);if(refreshed.ok)await expect(service.refresh(refreshed.value.refreshToken)).rejects.toMatchObject({status:401});
 },20000);
 it('a stale ADMIN JWT is unusable after atomic role demotion, and any fresh family derives current PARTICIPANT authority',async()=>{
  const actor=await user('ADMIN'),target=await user('ADMIN'),jwt=new JwtService({secret:'isolated-legacy-authority-native-test-only'}),reflector=new Reflector();
  const guard=new JwtAuthGuard(jwt,reflector,db),roles=new RolesGuard(reflector,db);
  async function signedFamily(){const familyId=randomUUID();await db.refreshSession.create({data:{userId:target.id,familyId,tokenHash:randomUUID(),expiresAt:new Date(Date.now()+60_000)}});return {familyId,token:jwt.sign({sub:target.id,fid:familyId,role:'ADMIN',iss:process.env.JWT_ISSUER??'usd-2.0-api',aud:process.env.JWT_AUDIENCE??'usd-2.0-client'},{expiresIn:'15m'})};}
  const contextFor=(token:string)=>{const request={headers:{authorization:'Bearer '+token},method:'DELETE',path:'/auth/admin/roles/fixture',user:undefined as unknown};const context={getHandler:()=>Object.getOwnPropertyDescriptor(AuthController.prototype,'adminDeleteRole')!.value,getClass:()=>AuthController,switchToHttp:()=>({getRequest:()=>request})} as never;return {request,context};};
  const old=await signedFamily(),before=contextFor(old.token);await expect(guard.canActivate(before.context)).resolves.toBe(true);expect(before.request.user).toMatchObject({role:'ADMIN'});await expect(roles.canActivate(before.context)).resolves.toBe(true);
  await service.adminSetRole(target.id,'PARTICIPANT',actor.id);
  expect(await db.refreshSession.count({where:{userId:target.id,familyId:old.familyId,revokedAt:null}})).toBe(0);
  await expect(guard.canActivate(contextFor(old.token).context)).rejects.toMatchObject({status:401});
  // Deliberately sign a new valid family with an old ADMIN claim, proving
  // the actual guard ignores that claim and the admin route denies it.
  const newer=await signedFamily(),after=contextFor(newer.token);await expect(guard.canActivate(after.context)).resolves.toBe(true);expect(after.request.user).toMatchObject({sub:target.id,role:'PARTICIPANT'});await expect(roles.canActivate(after.context)).rejects.toMatchObject({status:403});
  await expect(service.adminDeleteRole('missing-role',target.id)).rejects.toMatchObject({status:403});
 },20000);
 it('permanent user deletion waiting behind authority demotion cannot use its stale SERIALIZABLE actor snapshot',async()=>{
  const a=await user('ADMIN'),target=await user('PARTICIPANT');const request={user:{sub:a.id,role:'ADMIN'},ip:'isolated-legacy-authority-test'} as AuthenticatedRequest;const p=await deletion.preview('user',target.id,request);
  const entered=deferred(),release=deferred();const holder=settled(db.$transaction(async tx=>{await lockLegacyAuthority(tx);await tx.user.update({where:{id:a.id},data:{role:'PARTICIPANT'}});entered.resolve();await release.promise;},{isolationLevel:'ReadCommitted',timeout:15000}));
  await entered.promise;const removing=settled(deletion.remove('user',target.id,{confirmation:p.label,fingerprint:p.fingerprint},request));try{await waitForLock('%USD_LEGACY_AUTHORITY_V1%');}finally{release.resolve();}
  expect((await holder).ok).toBe(true);const result=await removing;expect(result.ok).toBe(false);if(!result.ok)expect([403,409]).toContain(result.error.status);
  expect(await db.user.findUnique({where:{id:target.id}})).not.toBeNull();expect(await db.auditLog.count({where:{action:'PERMANENT_DELETE',entityId:target.id}})).toBe(0);
 },25000);
 it('fresh authorized permanent user deletion succeeds with exact preview, verified neighbour and durable audit',async()=>{
  const actor=await user('ADMIN'),target=await user('ADMIN'),neighbour=await user('PARTICIPANT');const request={user:{sub:actor.id,role:'ADMIN'},ip:'isolated-legacy-authority-test'} as AuthenticatedRequest;
  await db.refreshSession.create({data:{userId:target.id,familyId:randomUUID(),tokenHash:randomUUID(),expiresAt:new Date(Date.now()+60_000)}});
  const preview=await deletion.preview('user',target.id,request);expect(preview.counts.sessions).toBe(1);expect(preview.label).toBe(target.email);
  await expect(deletion.remove('user',target.id,{confirmation:preview.label,fingerprint:'0'.repeat(64)},request)).rejects.toMatchObject({status:409});expect(await db.user.findUnique({where:{id:target.id}})).not.toBeNull();
  const result=await deletion.remove('user',target.id,{confirmation:preview.label,fingerprint:preview.fingerprint},request);expect(result).toMatchObject({success:true,kind:'user',id:target.id,counts:{accounts:1,sessions:1},storageCleanupPending:false});
  expect(await db.user.findUnique({where:{id:target.id}})).toBeNull();expect(await db.refreshSession.count({where:{userId:target.id}})).toBe(0);
  expect((await db.user.findUniqueOrThrow({where:{id:actor.id}})).role).toBe('ADMIN');expect(await db.user.findUnique({where:{id:neighbour.id}})).not.toBeNull();
  const logs=await db.auditLog.findMany({where:{action:'PERMANENT_DELETE',entity:'user',entityId:target.id}});expect(logs).toHaveLength(1);expect(logs[0]).toMatchObject({userId:actor.id,metadata:{counts:{accounts:1,sessions:1},storageCleanupPending:false}});
 },25000);

});
