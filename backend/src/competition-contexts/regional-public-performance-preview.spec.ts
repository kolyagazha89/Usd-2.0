import {jest} from '@jest/globals';
import {readPerformancePreviewInput,readRegionalPerformancePreview} from './regional-public-performance-preview';
const valid={seriesCode:'USD_BY',seasonId:'season-by',stageId:'stage-by',page:1};
const actor={sub:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
const gate='USD_PUBLIC_SCOPE_PREVIEW_RELEASE';
const original=process.env[gate];
afterEach(()=>{if(original===undefined)delete process.env[gate];else process.env[gate]=original;});
describe('regional public performance preview boundary',()=>{
 it('requires an exact scope and strict canonical page, including rejection of aliases and accessor/proxy objects',()=>{
  expect(readPerformancePreviewInput(valid)).toEqual(valid);
  expect(readPerformancePreviewInput({...valid,page:'12'})).toEqual({...valid,page:12});
  for(const input of [{...valid,seriesCode:'by'},{...valid,stageId:'../s'},{...valid,page:'01'},{...valid,page:['1']},{...valid,page:0},{...valid,page:100001},{...valid,scope:'RU'},{...valid,seasonId:undefined}])expect(()=>readPerformancePreviewInput(input)).toThrow();
  let called=0;
  const hostile=Object.defineProperty({...valid},'stageId',{get(){called++;return 'stage-by'},enumerable:true});expect(()=>readPerformancePreviewInput(hostile)).toThrow();
  const proxy=new Proxy(valid,{get(){called++;throw Error('trap')},getPrototypeOf(){called++;throw Error('trap')}});expect(()=>readPerformancePreviewInput(proxy)).toThrow();
  expect(called).toBe(0);
 });
 it('does not open a DB transaction unless explicit preview capability and a central ADMIN claim exist',async()=>{
  const db={$transaction:jest.fn<any>()} as any;
  delete process.env[gate];
  await expect(readRegionalPerformancePreview(db,actor,valid,'RESULTS')).rejects.toMatchObject({status:404});
  process.env[gate]='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1';
  await expect(readRegionalPerformancePreview(db,{...actor,role:'PARTICIPANT'} as any,valid,'RESULTS')).rejects.toMatchObject({status:403});
  await expect(readRegionalPerformancePreview(db,{...actor,sportAuthorityMode:'SCOPED'} as any,valid,'RECORDS')).rejects.toMatchObject({status:403});
  await expect(readRegionalPerformancePreview(db,actor,{...valid,page:'01'},'RESULTS')).rejects.toMatchObject({status:400});expect(db.$transaction).not.toHaveBeenCalled();
 });
 it.each([{code:'USD_ZZ',kind:'NATIONAL',countryCode:'ZZ',isEnabled:true,country:{code:'ZZ',isEnabled:true}},{code:'KZ',kind:'INTERNATIONAL',countryCode:null,isEnabled:true,country:null},{code:'OTHER_INT',kind:'INTERNATIONAL',countryCode:null,isEnabled:true,country:null}])('shares the exact validated registry with calendar before any score query %j',async row=>{
  process.env[gate]='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1';
  const tx={$executeRaw:jest.fn<any>().mockResolvedValue(0),user:{findUnique:jest.fn<any>().mockResolvedValue({id:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date()})},competitionSeries:{findUnique:jest.fn<any>().mockResolvedValue(row)},$queryRaw:jest.fn<any>()};
  const db={$transaction:jest.fn<any>(fn=>fn(tx))} as any;
  await expect(readRegionalPerformancePreview(db,actor,{...valid,seriesCode:row.code},'RESULTS')).rejects.toMatchObject({status:404});
  expect(tx.$queryRaw).not.toHaveBeenCalled();
 });
 it('uses a read-only repeatable snapshot and explicit anonymous allowlist (never serializes raw unexpected keys)',async()=>{
  process.env[gate]='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1';
  const sql:string[]=[];
  const tx={$executeRaw:jest.fn<any>().mockResolvedValue(0),user:{findUnique:jest.fn<any>().mockResolvedValue({id:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date()})},
   competitionSeries:{findUnique:jest.fn<any>().mockResolvedValue({code:'USD_BY',kind:'NATIONAL',countryCode:'BY',isEnabled:true,country:{code:'BY',isEnabled:true}})},
   $queryRaw:jest.fn<any>().mockImplementation(q=>{const text=q.text??q.join?.('');sql.push(text);if(text.includes('FROM "Stage" st'))return Promise.resolve([{id:'stage-by'}]);if(text.includes('COUNT(*)'))return Promise.resolve([{count:1}]);return Promise.resolve([{classCode:'SPL-1',className:'Class One',directionName:'SPL',value:'150.500',unit:'DB',place:1,isBest:true,participantId:'hidden',registrationId:'hidden',notes:'hidden'}]);})};
  const db={$transaction:jest.fn<any>((fn,options)=>{expect(options.isolationLevel).toBe('RepeatableRead');return fn(tx);})} as any;
  const res=await readRegionalPerformancePreview(db,actor,valid,'RESULTS');
  expect(res).toMatchObject({activationAuthorized:false,readOnly:true,items:[{classCode:'SPL-1',className:'Class One',directionName:'SPL',value:'150.500',unit:'DB',place:1,isBest:true}],pagination:{page:1,total:1}});
  expect(JSON.stringify(res)).not.toContain('hidden');
  expect(tx.$executeRaw.mock.calls[0][0].join('')).toContain('SET TRANSACTION READ ONLY');
  expect(sql.some(s=>s.includes('rc."registrationId"=reg.id')&&s.includes('rn."registrationId"=reg.id')&&s.includes('rn."stageId"=reg."stageId"'))).toBe(true);
 });
});
