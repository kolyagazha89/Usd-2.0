import {jest} from '@jest/globals';
import {assertCountryStageIntakeConfigured,assertCountryStageIntakeOpen,countryStageTerminalProof,readCountryStageConfiguredClasses} from './country-partner-stage-registration-proof';
import {countryFirstOfficialProtocolReceiptHash,type CountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import type {Prisma} from '../generated/prisma/client';
const tx=(rows:unknown[])=>{const query=jest.fn<(...args:unknown[])=>Promise<unknown>>();rows.forEach(x=>query.mockResolvedValueOnce(x));return {query,db:{$queryRaw:query} as unknown as Prisma.TransactionClient};};
const uuid=(n:number)=>'01234567-0123-4abc-8abc-'+String(n).padStart(12,'0');
const digest='a'.repeat(64),base:Omit<CountryFirstOfficialProtocolPublication,'receiptDigest'>={operationId:uuid(1),stageId:'stage',seasonId:'season',countryCode:'KZ',seriesCode:'KZ',closeOperationId:uuid(2),calendarPublicationOperationId:uuid(3),actorId:null,previousRevision:'2027-01-03T00:00:00.000Z',revision:'2027-01-04T00:00:00.000Z',grantOperationId:uuid(4),grantReceiptDigest:digest,legalEvidenceDigest:digest,policyDigest:digest,releaseSha:'b'.repeat(40),planDigest:digest,results:[{resultId:'result',registrationClassId:'class',measurementOperationId:uuid(5),receiptDigest:digest,admissionReceiptDigest:digest,place:1,recordId:'record'}]};
const receipt={...base,receiptDigest:countryFirstOfficialProtocolReceiptHash(base)};
const terminalRow={revision:receipt.revision,publicationOperationId:receipt.calendarPublicationOperationId,registrationStartsAt:'2027-01-01T00:00:00.000Z',registrationEndsAt:'2027-01-02T00:00:00.000Z',classes:[{classId:'spl',participantLimit:12}]};
describe('country terminal reader and unchanged operational boundary',()=>{
 it('does not trust audit-only publication if immutable receipt table is absent',async()=>{const {db,query}=tx([[{present:false}],[{present:false}],[{present:false}]]);expect(await countryStageTerminalProof(db,'stage')).toBeNull();expect(query).toHaveBeenCalledTimes(3);});
 it('requires an exact schema probe, rather than silently accepting a malformed response',async()=>{await expect(countryStageTerminalProof(tx([[{present:null}]]).db,'stage')).rejects.toMatchObject({status:409});});
 it('reads terminal record when exact immutable receipt and CLOSE stage lineage agree',async()=>{
  const {db,query}=tx([[{present:true}],[receipt],[terminalRow]]);
  expect(await countryStageTerminalProof(db,'stage')).toMatchObject({action:'CLOSE',officialProtocolPublishedAt:receipt.revision,classes:terminalRow.classes});
  expect(query).toHaveBeenCalledTimes(3);
  const statement=(query.mock.calls[2][0] as unknown as string[]).join('');
  expect(statement).toContain("s.status='COMPLETED'");expect(statement).toContain('c."previousRevision"=o.revision');expect(statement).toContain('CountryPartnerStageCalendarWithdrawal');
  expect(statement).not.toContain('JOIN "Result"');expect(statement).not.toContain('JOIN "User"');
 });
 it('rejects forged receipt hash and mismatched stage, or returns null for missing current closure lineage',async()=>{
  await expect(countryStageTerminalProof(tx([[{present:true}],[{...receipt,receiptDigest:'f'.repeat(64)}]]).db,'stage')).rejects.toMatchObject({status:409});
  await expect(countryStageTerminalProof(tx([[{present:true}],[receipt]]).db,'another')).rejects.toMatchObject({status:409});
  expect(await countryStageTerminalProof(tx([[{present:true}],[receipt],[]]).db,'stage')).toBeNull();
  expect(await countryStageTerminalProof(tx([[{present:true}],[receipt],[{...terminalRow,revision:receipt.previousRevision}]]).db,'stage')).toBeNull();
 });
 it('terminal state cannot confer admission or payment authority',async()=>{const {db,query}=tx([[{action:'CLOSE',safe:false}]]);await expect(assertCountryStageIntakeConfigured(db,'stage')).rejects.toMatchObject({status:409});expect(query).toHaveBeenCalledTimes(1);await expect(assertCountryStageIntakeOpen(tx([[{action:'CLOSE',safe:true}]]).db,'stage')).rejects.toMatchObject({status:409});});
 it('returns exact receipt classes, ordered without null conversion or duplicates',()=>expect(readCountryStageConfiguredClasses([{classId:'bass',participantLimit:null},{classId:'spl',participantLimit:12}])).toEqual([{classId:'bass',participantLimit:null},{classId:'spl',participantLimit:12}]));
 it.each([null,[],[{classId:'x',participantLimit:0}],[{classId:'x',participantLimit:null},{classId:'x',participantLimit:1}],[{classId:'x',participantLimit:null,other:'bad'}]])('rejects malformed or duplicate immutable configuration %p',v=>expect(()=>readCountryStageConfiguredClasses(v)).toThrow());
});
