import {jest} from '@jest/globals';
import type {PrismaService} from '../prisma/prisma.service';
import {publishSportLinks} from './public-sport-links';

const document = 'legal-document-photoProfileConsent-example';
const legal = {legalApproved:true,legalVersion:'2',documents:{photoProfileConsent:{url:'/document',targetId:document}}};

it('links only profiles and garages published under the currently approved consent', async () => {
  const authorized = {isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@'+document};
  const source = [
    {...authorized,id:'public',publicationConsent:{identity:true,car:true}},
    {...authorized,id:'profile-only',publicationConsent:{identity:true,car:false}},
    {...authorized,id:'revoked',publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-replaced',publicationConsent:{identity:true,car:true}},
  ];
  const findMany = jest.fn(async () => source);
  const db = {siteSettings:{findUnique:async()=>({legal})},participant:{findMany}} as unknown as PrismaService;
  const rows = ['public','profile-only','revoked','merged'].map(id=>({
    participant:{id,isPublic:true,publicProfileAvailable:false},
    car:{id:id+'-car',isPublic:true,isActive:true,publicProfileAvailable:false},
  }));
  await publishSportLinks(db, rows);
  expect(findMany).toHaveBeenCalledTimes(1);
  expect(rows.map(row=>[row.participant.publicProfileAvailable,row.car.publicProfileAvailable])).toEqual([
    [true,true],[true,false],[false,false],[false,false],
  ]);
  expect(rows[0].participant).not.toHaveProperty('publicationConsent');
});
