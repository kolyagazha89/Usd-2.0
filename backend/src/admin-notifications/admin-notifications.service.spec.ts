import {jest} from '@jest/globals';
import {ForbiddenException} from '@nestjs/common';
import {AdminNotificationsService} from './admin-notifications.service';

describe('administrative inbox',()=>{
 const fixture=()=>{
  const db:any={user:{findUnique:jest.fn(async()=>({role:'ADMIN',isActive:true,emailVerifiedAt:new Date()}))},
   adminNotification:{findMany:jest.fn(async()=>[{id:'notice',title:'USD',reads:[],completedAt:null}]),count:jest.fn(async()=>1),groupBy:jest.fn(async()=>[]),findUnique:jest.fn(async()=>({id:'notice',completedAt:null})),updateMany:jest.fn(async()=>({count:1})),createMany:jest.fn(async()=>({count:1}))},
   adminNotificationRead:{upsert:jest.fn(async()=>({})),createMany:jest.fn(async()=>({count:1}))},auditLog:{create:jest.fn(async()=>({})),findMany:jest.fn(async()=>[])},
   componentCatalogRequest:{findMany:jest.fn(async()=>[])},profileLinkRequest:{findMany:jest.fn(async()=>[])},
  };
  db.$queryRaw=jest.fn(async()=>[]);db.$executeRaw=jest.fn(async()=>0);
  db.$transaction=async(fn:any)=>fn(db);
  return {db,service:new AdminNotificationsService(db)};
 };
 it.each(['PARTICIPANT','JUDGE'])('denies %s even when a custom role grants notifications permission',async role=>{
  const {db,service}=fixture();db.user.findUnique.mockResolvedValueOnce({role,isActive:true,emailVerifiedAt:new Date()});
  await expect(service.list('judge')).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.adminNotification.findMany).not.toHaveBeenCalled();
 });
 it('read filtering and count use the requesting administrator, never another user',async()=>{
  const {db,service}=fixture();
  const result=await service.list('admin-one','unread');
  expect(result.items[0].status).toBe('UNREAD');
  expect(db.adminNotification.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{completedAt:null,reads:{none:{userId:'admin-one'}}},include:{reads:{where:{userId:'admin-one'},select:{readAt:true}}}}));
  expect(JSON.stringify(result.items)).not.toContain('reads');
 });
 it('recovers missing sources beyond a full page of existing notifications, without rescanning their rows',async()=>{
  const {db,service}=fixture();const keys=['catalog-request:','profile-link-request:','profile-linked:','studio-application:','wiki-forum-report:'];
  const materialized=new Set(keys.flatMap(prefix=>Array.from({length:500},(_,i)=>prefix+'existing-'+i)));
  const rows=Array.from({length:1001},(_,i)=>({id:i<500?'existing-'+i:'missing-'+i,createdAt:new Date(1000+i)}));
  db.$queryRaw.mockImplementation(async(parts:TemplateStringsArray)=>{
   const sql=parts.join('?');const prefix=keys.find(key=>sql.includes("'"+key+"'"))!;
   expect(sql).toContain('NOT EXISTS');expect(sql).toContain('n."eventKey"');
   expect(sql).toContain('ORDER BY s."createdAt",s.id LIMIT 500');
   return rows.filter(row=>!materialized.has(prefix+row.id)).slice(0,500);
  });
  db.adminNotification.createMany.mockImplementation(async({data}:any)=>{for(const row of data)materialized.add(row.eventKey);return {count:data.length}});
  await service.syncSources();await service.syncSources();await service.syncSources();
  expect(db.adminNotification.createMany.mock.calls.map(([call]:any[])=>call.data.length)).toEqual([2500,5]);
  expect(db.adminNotification.createMany).toHaveBeenCalledWith(expect.objectContaining({skipDuplicates:true}));
  expect(keys.every(prefix=>materialized.has(prefix+'missing-1000'))).toBe(true);
 });
 it('marking read is idempotent and cannot reset shared completion',async()=>{
  const {db,service}=fixture();await service.update('admin-one','notice','READ');
  expect(db.adminNotificationRead.upsert).toHaveBeenCalledWith(expect.objectContaining({where:{notificationId_userId:{notificationId:'notice',userId:'admin-one'}},update:{}}));
  expect(db.adminNotification.updateMany).not.toHaveBeenCalled();
 });
 it('completion uses a guarded write and only audits the winning transition',async()=>{
  const {db,service}=fixture();await service.update('admin-one','notice','DONE');
  expect(db.adminNotification.updateMany).toHaveBeenCalledWith({where:{id:'notice',completedAt:null},data:{completedAt:expect.any(Date),completedByUserId:'admin-one'}});
  expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  db.adminNotification.updateMany.mockResolvedValueOnce({count:0});
  await service.update('admin-one','notice','DONE');
  expect(db.auditLog.create).toHaveBeenCalledTimes(1);
 });
 it('aggregates all unread once by exact kind, separates studio and partner destinations, preserves unknown total',async()=>{
  const {db,service}=fixture();
  db.adminNotification.groupBy.mockResolvedValueOnce([
   {kind:'CATALOG_REQUEST',_count:{_all:2}},{kind:'PROFILE_LINK_REQUEST',_count:{_all:3}},
   {kind:'PROFILE_LINKED',_count:{_all:1}},{kind:'STUDIO_APPLICATION',_count:{_all:4}},
   {kind:'WIKI_REVIEW',_count:{_all:2}},{kind:'WIKI_FORUM_REPORT',_count:{_all:1}},
   {kind:'UNRECOGNIZED',_count:{_all:3}},
  ]);
  expect(await service.summary('admin-one')).toEqual({unread:16,bySection:{
   '/admin/components':2,'/admin/profile-links':3,'/admin/participants':1,'/admin/partners?section=usd-pro':4,'/admin/wiki?tab=moderation':2,'/admin/wiki?tab=forum':1,
  }});
  expect(db.adminNotification.groupBy).toHaveBeenCalledTimes(1);
  expect(db.adminNotification.groupBy).toHaveBeenCalledWith({by:['kind'],where:{completedAt:null,reads:{none:{userId:'admin-one'}}},_count:{_all:true}});
  expect(db.adminNotification.count).not.toHaveBeenCalled();
 });
 it('projects only canonical destinations and never follows a stored arbitrary path',async()=>{
  const {db,service}=fixture();
  db.adminNotification.findMany.mockResolvedValueOnce([
   {id:'one',kind:'STUDIO_APPLICATION',path:'https://evil.invalid',reads:[],completedAt:null},
   {id:'two',kind:'UNRECOGNIZED',path:'/admin/users',reads:[],completedAt:null},
   {id:'three',kind:'WIKI_REVIEW',path:'/admin/news?section=wiki',reads:[],completedAt:null},
   {id:'four',kind:'WIKI_FORUM_REPORT',path:'/admin/wiki-forum',reads:[],completedAt:null},
  ]);
  const items=(await service.list('admin-one')).items;
  expect(items[0]).toMatchObject({path:'/admin/partners?section=usd-pro',section:'/admin/partners?section=usd-pro'});
  expect(items[1]).toMatchObject({path:null,section:null});
  expect(items[2]).toMatchObject({path:'/admin/news?section=wiki',section:'/admin/wiki?tab=moderation'});
  // Even the new persisted canonical URL keeps the compatibility alias on the old wire contract.
  db.adminNotification.findMany.mockResolvedValueOnce([{id:'five',kind:'WIKI_REVIEW',path:'/admin/wiki?tab=moderation',reads:[],completedAt:null}]);
  expect((await service.list('admin-one')).items[0]).toMatchObject({path:'/admin/news?section=wiki',section:'/admin/wiki?tab=moderation'});
  expect(items[3]).toMatchObject({path:'/admin/wiki?tab=forum',section:'/admin/wiki?tab=forum'});
 });
 it('marks only explicit, existing ids per admin, with no shared completion write',async()=>{
  const {db,service}=fixture();const first='cbda9e2a-0b2f-4a80-b8f8-e280b2e9466b',missing='aff6ba7c-3865-4562-b5a3-48df652d1ba3';
  db.adminNotification.findMany.mockResolvedValueOnce([{id:first}]);
  db.$queryRaw.mockResolvedValueOnce([{unread:2n,read:1n,done:1n,total:4n}]);
  expect((await service.readMany('admin-one',[first,missing])).readIds).toEqual([first]);
  expect(db.adminNotification.findMany).toHaveBeenCalledWith({where:{id:{in:[first,missing]}},select:{id:true}});
  expect(db.adminNotificationRead.createMany).toHaveBeenCalledWith({data:[{notificationId:first,userId:'admin-one'}],skipDuplicates:true});
  expect(db.adminNotification.updateMany).not.toHaveBeenCalled();
  expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  expect(db.$queryRaw.mock.calls[0][0].join('?')).toContain('COUNT(*) FILTER');
  expect(db.$queryRaw.mock.calls[0][1]).toBe('admin-one');
  expect(db.adminNotification.count).not.toHaveBeenCalled();
  await expect(service.readMany('admin-one',[first,first])).rejects.toThrow('Недопустимый список');
  db.user.findUnique.mockResolvedValueOnce({role:'PARTICIPANT',isActive:true,emailVerifiedAt:new Date()});
  await expect(service.readMany('participant',[first])).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.adminNotificationRead.createMany).toHaveBeenCalledTimes(1);
 });

});
