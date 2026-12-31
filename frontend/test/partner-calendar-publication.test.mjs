import test from 'node:test';
import assert from 'node:assert/strict';
import {partnerCalendarZonePolicyUiEnabled,partnerCalendarPublishUiEnabled,calendarPublicationPath,parsePublicationPreview,publicationOptionsBody,parsePublicationOptions,publicationCommand,confirmsPublicationReceipt,parseZonePolicy,zonePolicyCommand,confirmsZonePolicy,formatUtcOffset} from '../src/partner-calendar-publication/partner-calendar-publication-model.ts';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),hash='a'.repeat(64),stageId='stage-kz',scope={countryCode:'KZ',seriesCode:'USD_KZ'};
const flags={calendarOnly:true,registrationAuthorized:false,resultsAuthorized:false,financialAuthority:false,globalAuthority:false};
const revision='2026-12-31T08:30:00.001Z',calendarDate='2027-06-05';
const raw={...flags,stageId,status:'DRAFT',revision,calendarDate,zonePolicyRevision:uuid(1),zones:['Asia/Almaty','Asia/Aqtobe'],publishAuthorized:true,blocker:null,publication:null};
const localTime='10:00',timeZone='Asia/Almaty';
const correct={startsAt:calendarDate+'T10:00:00+05:00',utcInstant:calendarDate+'T05:00:00.000Z',utcOffsetSeconds:18000};
const options={...flags,stageId,revision,zonePolicyRevision:uuid(1),timeZone,calendarDate,localTime,options:[correct]};
const published={...flags,stageId,operationId:uuid(2),revision:'2026-12-31T08:30:00.002Z',status:'PUBLISHED',calendarDate,localTime,timeZone,startsAt:correct.utcInstant,zonePolicyRevision:uuid(1),receiptDigest:hash,replayed:false,registrationOpen:false};

test('independent default-off publication gate and exact stage route',()=>{
 assert.equal(partnerCalendarPublishUiEnabled('partner-calendar-publish-v1',false),true);
 assert.equal(partnerCalendarPublishUiEnabled(undefined,false),false);
 assert.equal(partnerCalendarPublishUiEnabled('partner-national-stage-admin-v1',false),false);
 assert.equal(partnerCalendarPublishUiEnabled('partner-calendar-publish-v1',true),false);
 assert.equal(partnerCalendarZonePolicyUiEnabled('partner-calendar-zone-policy-v1',false),true);assert.equal(partnerCalendarZonePolicyUiEnabled('partner-calendar-publish-v1',false),false);assert.equal(partnerCalendarZonePolicyUiEnabled('partner-calendar-zone-policy-v1',true),false);
 assert.equal(calendarPublicationPath(stageId),'/competition-contexts/partner/stages/stage-kz/calendar-publication');
 assert.throws(()=>calendarPublicationPath('../admin'));
});
test('read-only exact publication capability, explicit blocker, no implicit authority from draft status',()=>{
 const preview=parsePublicationPreview(raw,stageId);assert.ok(preview);
 for(const change of [{stageId:'other'},{registrationAuthorized:true},{resultsAuthorized:true},{financialAuthority:true},{globalAuthority:true},{calendarOnly:false},{zonePolicyRevision:null},{zones:[]},{zones:['Asia/Almaty','Asia/Almaty']},{zones:['+05:00']},{zones:['KZT']},{blocker:'RELEASE_DISABLED'},{calendarDate:'2027-02-29'},{revision:uuid(3)},{extra:'forged'}])assert.equal(parsePublicationPreview({...raw,...change},stageId),null,JSON.stringify(change));
 for(const blocker of ['RELEASE_DISABLED','STAGE_HISTORY_PROTECTED','COUNTRY_ZONE_POLICY_UNAVAILABLE'])assert.ok(parsePublicationPreview({...raw,publishAuthorized:false,blocker},stageId));
 assert.ok(parsePublicationPreview({...raw,publishAuthorized:false,blocker:'ALREADY_PUBLISHED',status:'PUBLISHED',revision:published.revision,publication:published},stageId));
 assert.equal(parsePublicationPreview({...raw,publishAuthorized:false,blocker:'ALREADY_PUBLISHED',status:'PUBLISHED',revision:published.revision,publication:{...published,registrationOpen:true}},stageId),null);
});
test('server timezone options bound revision, zone, local time and exact instant independent of browser tzdb',()=>{
 const preview=parsePublicationPreview(raw,stageId);
 const body=publicationOptionsBody(preview,timeZone,localTime);assert.deepEqual(body,{expectedRevision:revision,zonePolicyRevision:uuid(1),timeZone,localTime});
 assert.equal(publicationOptionsBody(preview,'Europe/Moscow',localTime),null);assert.equal(publicationOptionsBody(preview,timeZone,'24:00'),null);
 const parsed=parsePublicationOptions(options,preview,body);assert.ok(parsed);
 assert.deepEqual(parsed.options,[correct]);
 for(const change of [{revision:published.revision},{zonePolicyRevision:uuid(3)},{timeZone:'Europe/Moscow'},{localTime:'11:00'},{options:[{...correct,utcOffsetSeconds:21600}]},{options:[{...correct,startsAt:calendarDate+'T10:00:00+06:00'}]},{options:[{...correct,utcInstant:calendarDate+'T04:00:00.000Z'}]},{options:[{...correct,startsAt:calendarDate+'T11:00:00+05:00'}]},{options:[correct,correct]}])assert.equal(parsePublicationOptions({...options,...change},preview,body),null);
 assert.deepEqual(parsePublicationOptions({...options,options:[]},preview,body)?.options,[]);
 const fold={startsAt:calendarDate+'T10:00:00+06:00',utcInstant:calendarDate+'T04:00:00.000Z',utcOffsetSeconds:21600};
 const ambiguous=parsePublicationOptions({...options,options:[fold,correct]},preview,body);assert.equal(ambiguous.options.length,2);
 assert.equal(formatUtcOffset(-12600),'UTC−03:30');assert.equal(formatUtcOffset(0),'UTC+00:00');
});
test('publish only selected exact server option, CAS and operation receipt; no publication inference',()=>{
 const preview=parsePublicationPreview(raw,stageId),body=publicationOptionsBody(preview,timeZone,localTime),parsed=parsePublicationOptions(options,preview,body);
 const cmd=publicationCommand(preview,parsed,correct.startsAt,uuid(2));assert.deepEqual(cmd,{...body,operationId:uuid(2),startsAt:correct.startsAt});
 assert.equal(publicationCommand(preview,parsed,calendarDate+'T10:00:00+06:00',uuid(2)),null);
 assert.ok(confirmsPublicationReceipt(published,stageId,cmd,preview));
 for(const change of [{operationId:uuid(8)},{revision},{status:'DRAFT'},{registrationOpen:true},{startsAt:calendarDate+'T04:00:00.000Z'},{timeZone:'Europe/Moscow'},{zonePolicyRevision:uuid(9)}])assert.equal(confirmsPublicationReceipt({...published,...change},stageId,cmd,preview),null);
 assert.equal(publicationCommand({...preview,publishAuthorized:false},parsed,correct.startsAt,uuid(2)),null);
});
test('central country policy is explicit exact scope CAS, empty zones intentional disable and no numeric timezone guess',()=>{
 const initial={...scope,revision:null,receiptDigest:null,generation:0,zones:[],releaseEnabled:true,calendarPublicationEnabled:false,replayed:false};
 const policy=parseZonePolicy(initial,scope,'GET');assert.ok(policy);
 const command=zonePolicyCommand(policy,['Asia/Aqtobe','Asia/Almaty'],uuid(4));assert.deepEqual(command,{operationId:uuid(4),expectedRevision:null,expectedReceiptDigest:null,zones:['Asia/Almaty','Asia/Aqtobe']});
 const saved={...initial,revision:uuid(5),receiptDigest:hash,generation:1,zones:command.zones};
 assert.ok(confirmsZonePolicy(parseZonePolicy(saved,scope,'POST'),policy,command));
 assert.equal(parseZonePolicy({...saved,countryCode:'RU'},scope,'GET'),null);
 assert.equal(parseZonePolicy({...saved,zones:['+05:00']},scope,'GET'),null);
 const current=parseZonePolicy(saved,scope,'GET');
 assert.deepEqual(zonePolicyCommand(current,[],uuid(6)),{operationId:uuid(6),expectedRevision:saved.revision,expectedReceiptDigest:hash,zones:[]});
 assert.equal(zonePolicyCommand(current,current.zones,uuid(6)),null);
 assert.equal(zonePolicyCommand(current,['Asia/Almaty','Asia/Almaty'],uuid(6)),null);
});
