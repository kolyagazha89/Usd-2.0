import {readInternationalFinalRepresentationLinkEvidence} from './final-representation-link-evidence';
import type {Prisma} from '../generated/prisma/client';

const final={stageId:'final',seasonId:'int-season',seriesCode:'INT',countryCode:null,hostCountryCode:'RU',year:2027};
const source={stageId:'source',seasonId:'national-season',seriesCode:'KZ',countryCode:'KZ',hostCountryCode:'KZ',year:2027};
const request={final,source,finalRegistrationId:'final-registration',sourceRegistrationId:'source-registration'};
const noTransaction=new Proxy({},{get:()=>{throw Error('Malformed input must never touch transaction');}}) as Prisma.TransactionClient;
const rejectsInput=(input:unknown)=>expect(readInternationalFinalRepresentationLinkEvidence(noTransaction,input)).rejects.toMatchObject({status:400});

describe('private international final representation pair shape',()=>{
 it('refuses arbitrary authorization flags, prototype/accessor/proxy values without reading them',async()=>{
  let reads=0;
  const outer=Object.defineProperty({...request},'final',{enumerable:true,get(){reads++;return final;}});
  const inner=Object.defineProperty({...source},'countryCode',{enumerable:true,get(){reads++;return 'KZ';}});
  const proxy=new Proxy({...final},{get(){reads++;throw Error('proxy access');},ownKeys(){reads++;throw Error('proxy keys');}});
  for(const input of [null,[],Object.create(request),{...request,qualificationAuthorized:true},{...request,[Symbol()]:true},outer,{...request,source:inner},{...request,final:proxy}])await rejectsInput(input);
  expect(reads).toBe(0);
 });
 it('requires an exact international final, an exact national context and distinct registration and stage IDs',async()=>{
  for(const input of [
   {...request,final:{...final,countryCode:'RU'}},{...request,final:{...final,seriesCode:'KZ'}},{...request,final:{...final,hostCountryCode:'ZZ'}},
   {...request,source:{...source,seriesCode:'INT',countryCode:null}},{...request,source:{...source,seriesCode:'RU'}},{...request,source:{...source,hostCountryCode:'BY'}},
   {...request,source:{...source,year:2027.1}},{...request,source:{...source,year:Infinity}},{...request,source:{...source,stageId:final.stageId}},
   {...request,source:{...source,seasonId:final.seasonId}},{...request,finalRegistrationId:request.sourceRegistrationId},{...request,sourceRegistrationId:'../../forged'},
  ])await rejectsInput(input);
 });
 it('holds a parsed request in a writable or read-committed transaction before any roster read',async()=>{
  for(const mode of [{readOnly:'off',isolation:'repeatable read'},{readOnly:'on',isolation:'read committed'}]){
   const tx={$queryRaw:async()=>[mode]} as unknown as Prisma.TransactionClient;
   await expect(readInternationalFinalRepresentationLinkEvidence(tx,request)).rejects.toMatchObject({status:409});
  }
 });
});
