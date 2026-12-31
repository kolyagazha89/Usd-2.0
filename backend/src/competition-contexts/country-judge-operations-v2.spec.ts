import {jest} from "@jest/globals";
import {readRegionalVehicleInspectionInput} from './country-judge-vehicle-inspection-v2';
import {readMeasurementInput,readCountryJudgeMeasurementReceipt} from './country-judge-measurement-v2';
import {requireCountryJudgeOperationsRelease,countryJudgeInspectionPolicyDigest} from './country-judge-operations-v2-authority';
import {judgeInspectionPolicyDigest} from './regional-judge-inspection-policy';
const op='11111111-1111-4111-8111-111111111111';
describe('country judge operations V2 boundary',()=>{
 it('default HOLD before target reads',()=>expect(()=>requireCountryJudgeOperationsRelease()).toThrow());
 it('strict exact operation and registration fields; no client scope or payment override',()=>{
  const body={operationId:op,registrationId:'reg',status:'PASSED',notes:null};
  expect(readRegionalVehicleInspectionInput(body)).toEqual(body);
  for(const extra of [{stageId:'other'},{countryCode:'RU'},{paid:true},{assignmentId:op}])expect(()=>readRegionalVehicleInspectionInput({...body,...extra})).toThrow();
  expect(()=>readRegionalVehicleInspectionInput({...body,status:'FAILED'})).toThrow();
 });
 it('private decimal result only, no publish/record flags',()=>{
  const body={operationId:op,registrationId:'reg',registrationClassId:'class',value:'160.1',confirmed:true};
  expect(readMeasurementInput(body)).toEqual({...body,value:'160.100'});
  expect(()=>readMeasurementInput({...body,publish:true})).toThrow();
  expect(()=>readMeasurementInput({...body,value:'160.1234'})).toThrow();
 });
 it('V1 free-stage policy hash never equals V2 settled-cycle policy',()=>{
  const p={countryCode:'KZ',seriesCode:'KZ',legalVersion:'a',protocolVersion:'b',rulesRevision:'c',legalEvidenceDigest:'d'.repeat(64),notificationMode:'PRIVATE_RECORD_ONLY_NO_EXTERNAL_DELIVERY' as const};
  expect(countryJudgeInspectionPolicyDigest(p)).not.toEqual(judgeInspectionPolicyDigest(p));
 });
 it('historical receipt requires digest integrity, malformed UUID cannot query',async()=>{
  const tx={$queryRaw:jest.fn().mockResolvedValue([{receiptDigest:'invalid'}])} as any;
  await expect(readCountryJudgeMeasurementReceipt(tx,'bad')).rejects.toThrow();expect(tx.$queryRaw).not.toHaveBeenCalled();
  await expect(readCountryJudgeMeasurementReceipt(tx,op)).rejects.toThrow();
 });
});
