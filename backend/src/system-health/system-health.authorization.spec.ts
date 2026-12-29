import { jest } from '@jest/globals';
import {ForbiddenException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {PrismaService} from '../prisma/prisma.service';
import type {MediaService} from '../media/media.service';
import {SystemHealthController} from './system-health.controller';
describe('technical center boundaries',()=>{
 const controller=new SystemHealthController({} as PrismaService,{} as MediaService);
 const admin={user:{sub:'a',role:'ADMIN'}} as AuthenticatedRequest;
 const judge={user:{sub:'j',role:'PARTICIPANT',customRoleId:'all'}} as AuthenticatedRequest;
 it('denies delegated roles and unauthenticated callers for both endpoints',async()=>{
  await expect(controller.get(judge)).rejects.toBeInstanceOf(ForbiddenException);
  expect(()=>controller.history(judge,'week')).toThrow(ForbiddenException);
  await expect(controller.get({} as AuthenticatedRequest)).rejects.toBeInstanceOf(ForbiddenException);
 });
 it('rejects diagnostics on LAN even for ADMIN',async()=>{
  const previous=process.env.USD_VENUE_LAN_MODE;
  process.env.USD_VENUE_LAN_MODE='true';
  try{await expect(controller.get(admin)).rejects.toBeInstanceOf(ForbiddenException);expect(()=>controller.history(admin,'week')).toThrow(ForbiddenException)}
  finally{if(previous===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=previous}
 });
 it('caps the number of returned history buckets',()=>{
  const h=controller.history(admin,'week');expect(h.minutes).toBe(10080);expect(h.points.length).toBeLessThanOrEqual(168);
  expect(controller.history(admin,'invalid').minutes).toBe(60);
 });
});

describe('technical center hung probes',()=>{
 beforeEach(() => { jest.useFakeTimers(); });
 afterEach(() => { jest.useRealTimers(); });
 it('does not queue new DB or push operations after their observers time out; recovers after rejection',async()=>{
  let rejectDb!:(error:Error)=>void;
  let rejectPush!:(error:Error)=>void;
  const query=jest.fn(()=>new Promise<unknown>((_,reject)=>{rejectDb=reject}));
  const groupBy=jest.fn(()=>new Promise<unknown>((_,reject)=>{rejectPush=reject}));
  const controller=new SystemHealthController({$queryRaw:query,pushDelivery:{groupBy}} as unknown as PrismaService,{} as MediaService);
  const probes=controller as unknown as {databaseHealth():Promise<{status:string}>;pushDiagnostics():Promise<unknown>};
  for(let n=0;n<10;n++){
   const database=probes.databaseHealth();
   const push=probes.pushDiagnostics();
   await jest.advanceTimersByTimeAsync(2500);
   expect((await database).status).toBe('unavailable');
   expect(await push).toBeNull();
   expect(jest.getTimerCount()).toBe(0);
  }
  expect(query).toHaveBeenCalledTimes(1);expect(groupBy).toHaveBeenCalledTimes(1);
  rejectDb(new Error('private database detail'));rejectPush(new Error('private push detail'));
  await jest.advanceTimersByTimeAsync(0);
  query.mockResolvedValueOnce([{value:1}]);
  groupBy.mockResolvedValueOnce([{status:'FAILED',lastStatusCode:410,_count:2}]);
  expect((await probes.databaseHealth()).status).toBe('ok');
  expect(await probes.pushDiagnostics()).toEqual({totals:[{status:'FAILED',count:2}],issues:[{status:'FAILED',code:410,count:2}]});
  expect(query).toHaveBeenCalledTimes(2);expect(groupBy).toHaveBeenCalledTimes(2);
  expect(jest.getTimerCount()).toBe(0);
 });
});
