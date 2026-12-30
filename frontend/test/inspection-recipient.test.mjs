import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectionCapabilityPath,normalizeSticker,stickerLookupPath,parseInspectionCapability,parseInspectionTarget,inspectionCreateBody,parseInspectionReceipt,parseInspectionOperation,validInspectionNotes} from '../src/regional-inspection/inspection-recipient-model.ts';
const scope={countryCode:'BY',seriesCode:'USD_BY',stageId:'stage'};
const capability='NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',guard={globalAuthority:false,resultWriteAuthorized:false};
const own={...scope,...guard,capability,role:'JUDGE',inspectionCreateCapability:true,requiresExactTarget:true};
const raw={...guard,capability,stageId:scope.stageId,registrationId:'registration',snapshotOnly:true,canCreate:true,blocker:null,matchedNumber:125,participantNumber:122,car:{brand:'Lada',model:'Vesta'},inspection:null};
const id='00112233-4455-4677-8899-aabbccddeeff';
test('exact own capability and sticker-only lookup; no foreign or malformed projections',()=>{
 assert.ok(parseInspectionCapability(own,scope));for(const value of [{...own,role:'PARTNER'},{...own,stageId:'other'},{...own,resultWriteAuthorized:true},{...own,writeAuthorized:true}])assert.equal(parseInspectionCapability(value,scope),false);
 assert.equal(inspectionCapabilityPath,'/competition-contexts/regional-staff/judge/inspection-create-capability');assert.equal(stickerLookupPath(125),'/competition-contexts/regional-staff/judge/vehicle-inspections/number/125');
 for(const bad of ['0','0125','-1','1e3','1/2','1000001','', '12 5'])assert.equal(normalizeSticker(bad),null);
 assert.equal(normalizeSticker(' 125 '),125);assert.ok(parseInspectionTarget(raw,scope,125));
 for(const invalid of [{...raw,stageId:'other'},{...raw,matchedNumber:124},{...raw,car:{...raw.car,plate:'123'}},{...raw,canCreate:false},{...raw,inspection:{id:'old',status:'PASSED',checkedAt:'2026-12-30T21:40:00.000Z'}},{...raw,resultWriteAuthorized:true}])assert.equal(parseInspectionTarget(invalid,scope,125),null);
 const blocked={...raw,canCreate:false,blocker:'REGIONAL_JUDGE_CONSENT_REQUIRED',matchedNumber:null,participantNumber:null,car:null,inspection:null};
 assert.ok(parseInspectionTarget(blocked,scope,125));assert.equal(inspectionCreateBody(parseInspectionTarget(blocked,scope,125),'PASSED','',id),null);
});
test('create-once input validation and authoritative operation receipt exact binding',()=>{
 const target=parseInspectionTarget(raw,scope,125);const request=inspectionCreateBody(target,'FAILED','  Норма не соблюдена  ',id);
 assert.deepEqual(request,{operationId:id,registrationId:'registration',status:'FAILED',notes:'Норма не соблюдена'});
 assert.equal(inspectionCreateBody(target,'FAILED','  ',id),null);assert.equal(validInspectionNotes('PASSED','bad\u0000'),false);assert.equal(inspectionCreateBody(target,'PASSED','',id)?.notes,null);
 const receipt={...guard,capability,registrationId:'registration',stageId:'stage',inspectionId:'inspection',status:'FAILED',checkedAt:'2026-12-30T21:40:00.000Z',replayed:false,externalNotificationDelivered:false};
 assert.ok(parseInspectionReceipt(receipt,request,scope,false));assert.equal(parseInspectionReceipt({...receipt,externalNotificationDelivered:true},request,scope,false),null);
 const operation={status:'COMMITTED',operationId:id,capability,inspection:{...receipt,replayed:true}};assert.ok(parseInspectionOperation(operation,request,scope));
 assert.equal(parseInspectionOperation({...operation,inspection:{...operation.inspection,status:'PASSED'}},request,scope),null);assert.equal(parseInspectionOperation({...operation,operationId:'other'},request,scope),null);
 assert.deepEqual(parseInspectionOperation({status:'NOT_FOUND',operationId:id,capability},request,scope),{status:'NOT_FOUND'});
});
