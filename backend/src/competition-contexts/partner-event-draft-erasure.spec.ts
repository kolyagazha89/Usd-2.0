import {jest} from '@jest/globals';
import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_GATE_VALUE} from './country-partner-admin-authority';
import {assertNoCountryPartnerStageOperations} from './partner-event-draft-erasure';

describe('direct stage immutable journal preflight',()=>{
 const original=process.env[COUNTRY_PARTNER_ADMIN_GATE];
 const mock=()=>jest.fn<(...args:unknown[])=>Promise<unknown>>();
 const tx=(query:ReturnType<typeof mock>)=>({$queryRaw:query} as unknown as Pick<Prisma.TransactionClient,'$queryRaw'>);
 const stageId='synthetic-stage';
 beforeEach(()=>{delete process.env[COUNTRY_PARTNER_ADMIN_GATE];});
 afterAll(()=>{if(original===undefined)delete process.env[COUNTRY_PARTNER_ADMIN_GATE];else process.env[COUNTRY_PARTNER_ADMIN_GATE]=original;});
 it('permits historical pinned schema only with both tables absent and direct mode off',async()=>{
  const query=mock().mockResolvedValueOnce([{authority:false,operations:false}]);
  await expect(assertNoCountryPartnerStageOperations(tx(query),stageId)).resolves.toBeUndefined();
  expect(query).toHaveBeenCalledTimes(1);
 });
 it.each([[true,false],[false,true]])('blocks a partial direct journal: authority=%s operations=%s',async(authority,operations)=>{
  const query=mock().mockResolvedValueOnce([{authority,operations}]);
  await expect(assertNoCountryPartnerStageOperations(tx(query),stageId)).rejects.toBeInstanceOf(ConflictException);
  expect(query).toHaveBeenCalledTimes(1);
 });
 it('blocks absent journal when direct mode selected',async()=>{
  process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;
  const query=mock().mockResolvedValueOnce([{authority:false,operations:false}]);
  await expect(assertNoCountryPartnerStageOperations(tx(query),stageId)).rejects.toBeInstanceOf(ConflictException);
  expect(query).toHaveBeenCalledTimes(1);
 });
 it.each([null,[],[null],[{}],[{authority:true,operations:true},{authority:true,operations:true}],[{authority:1,operations:true}]])('fails closed malformed schema %j',async(schema)=>{
  await expect(assertNoCountryPartnerStageOperations(tx(mock().mockResolvedValueOnce(schema)),stageId)).rejects.toBeInstanceOf(ConflictException);
 });
 it('permits an unrelated stage when complete journal has no matching receipt, using bound stage ID',async()=>{
  const query=mock().mockResolvedValueOnce([{authority:true,operations:true}]).mockResolvedValueOnce([{blocked:false}]);
  await expect(assertNoCountryPartnerStageOperations(tx(query),stageId)).resolves.toBeUndefined();
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[1][0]).toEqual(expect.arrayContaining([expect.stringContaining('WHERE "stageId"=')]));
  expect(query.mock.calls[1][1]).toBe(stageId);
 });
 it.each([false,true])('blocks retained history independently of active mode (%s)',async(selected)=>{
  if(selected)process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;
  const query=mock().mockResolvedValueOnce([{authority:true,operations:true}]).mockResolvedValueOnce([{blocked:true}]);
  await expect(assertNoCountryPartnerStageOperations(tx(query),stageId)).rejects.toMatchObject({status:409,message:expect.stringContaining('неизменяемым журналом')});
 });
 it.each([null,[],[null],[{}],[{blocked:'false'}],[{blocked:false},{blocked:false}]])('fails closed malformed receipt lookup %j',async(rows)=>{
  const query=mock().mockResolvedValueOnce([{authority:true,operations:true}]).mockResolvedValueOnce(rows);
  await expect(assertNoCountryPartnerStageOperations(tx(query),stageId)).rejects.toMatchObject({status:409});
 });
 it('fails closed on database probe or direct receipt query failure',async()=>{
  const probeError=mock().mockRejectedValueOnce(new Error('database lookup failure'));
  const receiptError=mock().mockResolvedValueOnce([{authority:true,operations:true}]).mockRejectedValueOnce(new Error('database lookup failure'));
  for(const query of [probeError,receiptError])await expect(assertNoCountryPartnerStageOperations(tx(query),stageId)).rejects.toMatchObject({status:409});
 });
});
