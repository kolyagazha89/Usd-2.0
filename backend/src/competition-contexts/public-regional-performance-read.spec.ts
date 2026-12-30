import {jest} from '@jest/globals';
import {publicPerformanceAllowed,readPublicRegionalPerformance,PUBLIC_PERFORMANCE_FORBIDDEN_NAME_CHARS} from './public-regional-performance-read';
const release='USD_PUBLIC_PERFORMANCE_RELEASE',allow='USD_PUBLIC_PERFORMANCE_SERIES_CODES',lan='USD_VENUE_LAN_MODE';
const keys=[release,allow,lan],saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
const gate='ISOLATED_PUBLIC_CONSENTED_PERFORMANCE_READ_V1',input={seriesCode:'USD_BY',seasonId:'season',stageId:'stage',page:1};
afterEach(()=>{for(const k of keys){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k]}});
describe('independent default-off public performance release',()=>{
 it('fails before any database query for closed gates, wildcard, aliases, RU and LAN',async()=>{
  const db={$transaction:jest.fn<any>()} as any;
  delete process.env[release];delete process.env[lan];
  await expect(readPublicRegionalPerformance(db,input,'RESULTS')).rejects.toMatchObject({status:404});
  process.env[release]=gate;
  for(const codes of [undefined,'','*','USD_BY, USD_KZ','USD_BY,USD_BY','RU,USD_BY','usd_by','KZ']){if(codes===undefined)delete process.env[allow];else process.env[allow]=codes;await expect(readPublicRegionalPerformance(db,input,'RESULTS')).rejects.toMatchObject({status:404});}
  process.env[allow]='USD_BY,INT';await expect(readPublicRegionalPerformance(db,{...input,page:21},'RESULTS')).rejects.toMatchObject({status:400});expect(publicPerformanceAllowed('USD_BY')).toBe(true);expect(publicPerformanceAllowed('INT')).toBe(true);expect(publicPerformanceAllowed('RU')).toBe(false);
  process.env[lan]='true';await expect(readPublicRegionalPerformance(db,input,'RESULTS')).rejects.toMatchObject({status:404});expect(db.$transaction).not.toHaveBeenCalled();
 });
 it('never sends raw personal, consent or PII fields; defensive consent check rejects revoked mock row',async()=>{
  process.env[release]=gate;process.env[allow]='USD_BY';delete process.env[lan];
  const version='publication-v2@legal-document-photoProfileConsent-example';
  const sql:string[]=[];
  const row={classCode:'SPL-1',className:'Class One',directionName:'SPL',value:'150.500',unit:'DB',place:1,isBest:true,
   firstName:'Synthetic',lastName:'Athlete',isPublic:true,publicationConsent:{identity:true,results:true,car:false},publicationConsentAt:new Date(),publicationConsentVersion:version,publicationRestrictions:null,participantId:'hidden',notes:'hidden',phone:'hidden'};
  const tx={$executeRaw:jest.fn<any>().mockResolvedValue(0),competitionSeries:{findUnique:jest.fn<any>().mockResolvedValue({code:'USD_BY',kind:'NATIONAL',countryCode:'BY',isEnabled:true,country:{code:'BY',isEnabled:true}})},siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({legal:{legalApproved:true,legalVersion:'2',documents:{photoProfileConsent:{url:'/test/consent',targetId:'legal-document-photoProfileConsent-example'}}}})},$queryRaw:jest.fn<any>().mockImplementation(q=>{const text=q.text??q.join?.('');sql.push(text);if(text.includes('FROM "Stage" st'))return Promise.resolve([{id:'stage'}]);if(text.includes('COUNT(*)'))throw Error('public count query forbidden');return Promise.resolve([row]);})};
  const db={$transaction:jest.fn<any>((fn,options)=>{expect(options.isolationLevel).toBe('RepeatableRead');return fn(tx)})} as any;
  const result=await readPublicRegionalPerformance(db,input,'RESULTS');
  expect(result).toMatchObject({complete:false,officialProtocol:false,publicActivationAuthorized:false,registrationAuthorized:false,items:[{classCode:'SPL-1',className:'Class One',directionName:'SPL',value:'150.500',unit:'DB',place:1,isBest:true,athlete:{firstName:'Synthetic',lastName:'Athlete'}}]});
  expect(JSON.stringify(result)).not.toMatch(/hidden|publicationConsent|publicationRestrictions|phone/);
  expect(sql.some(s=>s.includes('LIMIT')&&s.includes('ParticipantMergeRedirect')&&s.includes("->'identity'")&&s.includes("->'results'")&&s.includes('translate')&&s.includes('regexp_replace'))).toBe(true);
  expect(result.pagination).toEqual({page:1,limit:50,hasMore:false,windowLimitReached:false});
  expect(sql.some(s=>s.includes('COUNT(*)'))).toBe(false);
  row.publicationConsent.results=false;await expect(readPublicRegionalPerformance(db,input,'RESULTS')).rejects.toMatchObject({status:409});
 });
 it('SQL Unicode control/format table matches the exact Node Unicode property set',()=>{
  const actual=new Set([...PUBLIC_PERFORMANCE_FORBIDDEN_NAME_CHARS]);
  expect(actual.size).toBe([...PUBLIC_PERFORMANCE_FORBIDDEN_NAME_CHARS].length);
  for(let i=1;i<=0x10ffff;i++){
   const char=String.fromCodePoint(i);
   if(actual.has(char)!==/[\p{Cc}\p{Cf}]/u.test(char))throw Error('Unicode name exclusion mismatch at U+'+i.toString(16));
  }
 });

});
