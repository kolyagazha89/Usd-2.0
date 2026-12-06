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
