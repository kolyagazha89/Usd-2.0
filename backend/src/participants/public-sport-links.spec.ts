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
  const db = {siteSettings:{findUnique:async()=>({legal})},participant:{findMany},car:{findMany:async()=>[{id:'public-car',participantId:'public'}]}} as unknown as PrismaService;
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

it('redacts individual metadata, rejects mismatched current car owner, and fails closed on missing legal',async()=>{
 const person={id:'p',isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v2@'+document,
   publicationConsent:{identity:true,city:false,team:true,profilePhoto:false,car:true,carPhoto:false}};
 const row=()=>({participant:{id:'p',isPublic:true,firstName:'Official',city:'Private',team:'Team',photoUrl:'/portrait'},
   car:{id:'c',isPublic:true,isActive:true,brand:'Brand',model:'Model',color:'Red',photoUrl:'/car'}});
 const db={siteSettings:{findUnique:async()=>({legal})},participant:{findMany:async()=>[person]},
   car:{findMany:async()=>[{id:'c',participantId:'p'}]}} as unknown as PrismaService;
 const visible=row();await publishSportLinks(db,[visible]);
 expect(visible.participant).toMatchObject({firstName:'Official',city:null,team:'Team',photoUrl:null,publicProfileAvailable:true});
 expect(visible.car).toMatchObject({brand:'Brand',photoUrl:null,publicProfileAvailable:true});
 const mismatched=row();await publishSportLinks({...db,car:{findMany:async()=>[{id:'c',participantId:'other'}]}} as unknown as PrismaService,[mismatched]);
 expect(mismatched.car).toMatchObject({brand:'Автомобиль скрыт',model:'',color:null,photoUrl:null,publicProfileAvailable:false});
 const absent=row();await publishSportLinks({...db,siteSettings:{findUnique:async()=>null}} as unknown as PrismaService,[absent]);
 expect(absent.participant).toMatchObject({firstName:'Official',city:null,team:null,photoUrl:null,publicProfileAvailable:false});
 expect(absent.car).toMatchObject({brand:'Автомобиль скрыт',photoUrl:null,publicProfileAvailable:false});
});
