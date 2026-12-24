import { jest } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { AdminSearchController, adminSearchTerms } from './admin-search.controller';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
const admin={user:{sub:'admin',role:'ADMIN'}} as AuthenticatedRequest;
const person={user:{sub:'p',role:'PARTICIPANT'}} as AuthenticatedRequest;
describe('bounded global administrator search',()=>{
 const list=()=>jest.fn<() => Promise<any[]>>().mockResolvedValue([]);
 const db={participant:{findMany:list()},car:{findMany:list()},team:{findMany:list()},stage:{findMany:list()},registration:{findMany:list()}};
 const controller=new AdminSearchController(db as unknown as PrismaService);
 beforeEach(()=>jest.clearAllMocks());
 it('rejects delegated users and does not query any private data',async()=>{
  await expect(controller.search(person,'Иванов')).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.participant.findMany).not.toHaveBeenCalled();
 });
 it('handles exact numbered entries including separate BassRace numbers',async()=>{
  await controller.search(admin,'№35');
  expect(db.registration.findMany).toHaveBeenCalledWith(expect.objectContaining({take:10,where:expect.objectContaining({OR:[{participantNumber:35},{numbers:{some:{number:35}}}]})}));
  expect(db.participant.findMany).not.toHaveBeenCalled();
 });
 it('does not fetch unbounded results and only selects safe candidate fields',async()=>{
  await controller.search(admin,'Иванов Иван');
  for(const entry of Object.values(db))expect(entry.findMany).toHaveBeenCalledWith(expect.objectContaining({take:10,select:expect.any(Object)}));
  expect(JSON.stringify(db.participant.findMany.mock.calls)).not.toMatch(/phone|birthDate|email|publicationConsent/);
 });
 it('searches a complete USD ID within the administrator projection',async()=>{
  const token='a'.repeat(48);
  await controller.search(admin,token.toUpperCase());
  expect(db.participant.findMany).toHaveBeenCalledWith(expect.objectContaining({take:10,where:{
   mergeAsSource:{is:null},OR:[{id:token.toUpperCase()},{usdIdToken:token}],
  }}));
  const select=(db.participant.findMany.mock.calls[0] as unknown as [{select:Record<string,boolean>}])[0].select;
  expect(select).not.toHaveProperty('usdIdToken');
  expect(db.registration.findMany).not.toHaveBeenCalled();
 });
 it('rejects uninformative wildcard-only searches and maps mixed plates',()=>{
  expect(adminSearchTerms('%%%')).toEqual([]);
  expect(adminSearchTerms('Иванов Иван')).toEqual(['иванов','иван']);
  expect(adminSearchTerms('A123BC72')).toContain('a123bc72');
 });
});
