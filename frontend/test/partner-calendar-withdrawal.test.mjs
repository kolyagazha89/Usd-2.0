import test from 'node:test';
import assert from 'node:assert/strict';
import {partnerCalendarWithdrawUiEnabled,calendarWithdrawalPath,parseWithdrawalPreview,withdrawalCommand,confirmsWithdrawalReceipt,confirmsWithdrawalReadback,withdrawalReason} from '../src/partner-calendar-withdrawal/partner-calendar-withdrawal-model.ts';
import {parsePublicationPreview} from '../src/partner-calendar-publication/partner-calendar-publication-model.ts';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),stageId='stage-kz',hash='a'.repeat(64),cancelHash='b'.repeat(64);
const flags={calendarOnly:true,registrationAuthorized:false,resultsAuthorized:false,financialAuthority:false,globalAuthority:false},revision='2026-12-31T08:30:00.001Z',newRevision='2026-12-31T08:30:00.002Z';
const previewRaw={...flags,stageId,status:'PUBLISHED',revision,publicationReceiptDigest:hash,withdrawAuthorized:true,blocker:null,withdrawal:null};
const receipt={...flags,stageId,operationId:uuid(1),revision:newRevision,status:'CANCELLED',publicationReceiptDigest:hash,reason:'Площадка закрыта',receiptDigest:cancelHash,replayed:false,registrationOpen:false};
test('withdrawal independent default-off and exact stage route',()=>{
 assert.equal(partnerCalendarWithdrawUiEnabled('partner-calendar-withdraw-v1',false),true);
 assert.equal(partnerCalendarWithdrawUiEnabled('partner-calendar-publish-v1',false),false);
 assert.equal(partnerCalendarWithdrawUiEnabled(undefined,false),false);
 assert.equal(partnerCalendarWithdrawUiEnabled('partner-calendar-withdraw-v1',true),false);
 assert.equal(calendarWithdrawalPath(stageId),'/competition-contexts/partner/stages/stage-kz/calendar-withdrawal');
 assert.throws(()=>calendarWithdrawalPath('../admin'));
});
test('fresh original publication proof required; protected, disabled and terminal remain read-only',()=>{
 assert.ok(parseWithdrawalPreview(previewRaw,stageId));
 for(const patch of [{stageId:'other'},{registrationAuthorized:true},{resultsAuthorized:true},{financialAuthority:true},{globalAuthority:true},{calendarOnly:false},{publicationReceiptDigest:null},{status:'DRAFT'},{blocker:'RELEASE_DISABLED'},{revision:uuid(4)},{extra:'forged'}])assert.equal(parseWithdrawalPreview({...previewRaw,...patch},stageId),null,JSON.stringify(patch));
 for(const blocker of ['RELEASE_DISABLED','STAGE_HISTORY_PROTECTED'])assert.ok(parseWithdrawalPreview({...previewRaw,withdrawAuthorized:false,blocker},stageId));
 const cancelled={...previewRaw,status:'CANCELLED',revision:newRevision,withdrawAuthorized:false,blocker:'ALREADY_WITHDRAWN',withdrawal:receipt};
 assert.ok(parseWithdrawalPreview(cancelled,stageId));
 for(const patch of [{...cancelled,withdrawal:null},{...cancelled,withdrawal:{...receipt,registrationOpen:true}},{...cancelled,withdrawal:{...receipt,publicationReceiptDigest:'c'.repeat(64)}},{...cancelled,withdrawAuthorized:true,blocker:null}])assert.equal(parseWithdrawalPreview(patch,stageId),null);
});
test('explicit reason canonicalized, 240 UTF-16 limit, controls and bidi denied; no restore command',()=>{
 const preview=parseWithdrawalPreview(previewRaw,stageId);
 const cmd=withdrawalCommand(preview,'  Площадка закрыта  ',uuid(1));
 assert.deepEqual(cmd,{operationId:uuid(1),expectedRevision:revision,publicationReceiptDigest:hash,reason:'Площадка закрыта'});
 assert.equal(withdrawalReason(' е\u0308 '),'ё');
 for(const reason of ['', ' ', '\nПлощадка','Тест\u202e','x'.repeat(241),'😀'.repeat(121)])assert.equal(withdrawalCommand(preview,reason,uuid(1)),null);
 assert.ok(withdrawalCommand(preview,'😀'.repeat(120),uuid(1)));
 assert.equal(withdrawalCommand({...preview,withdrawAuthorized:false},'Причина',uuid(1)),null);
});
test('exact receipt and readback after lost response bind reason, original publication and operation',()=>{
 const preview=parseWithdrawalPreview(previewRaw,stageId),cmd=withdrawalCommand(preview,'Площадка закрыта',uuid(1));
 const ack=confirmsWithdrawalReceipt(receipt,stageId,cmd);assert.ok(ack);
 for(const patch of [{operationId:uuid(3)},{revision},{status:'DRAFT'},{publicationReceiptDigest:'c'.repeat(64)},{reason:'Другая причина'},{registrationOpen:true},{replayed:true}])assert.equal(confirmsWithdrawalReceipt({...receipt,...patch},stageId,cmd),null);
 const next=parseWithdrawalPreview({...previewRaw,status:'CANCELLED',revision:newRevision,withdrawAuthorized:false,blocker:'ALREADY_WITHDRAWN',withdrawal:receipt},stageId);
 assert.ok(confirmsWithdrawalReadback(next,stageId,cmd,null));assert.ok(confirmsWithdrawalReadback(next,stageId,cmd,ack));assert.equal(confirmsWithdrawalReadback(next,stageId,{...cmd,operationId:uuid(9)},null),false);assert.equal(confirmsWithdrawalReadback(next,'other',cmd,null),false);
});
test('cancelled stage retains historical publication receipt and cannot republish',()=>{
 const publication={...flags,stageId,operationId:uuid(4),revision,status:'PUBLISHED',calendarDate:'2027-06-05',localTime:'10:00',timeZone:'Asia/Almaty',startsAt:'2027-06-05T05:00:00.000Z',zonePolicyRevision:uuid(2),receiptDigest:hash,replayed:false,registrationOpen:false};
 const raw={...flags,stageId,status:'CANCELLED',revision:newRevision,calendarDate:'2027-06-05',zonePolicyRevision:uuid(2),zones:['Asia/Almaty'],publishAuthorized:false,blocker:'ALREADY_WITHDRAWN',publication};
 assert.ok(parsePublicationPreview(raw,stageId));assert.equal(parsePublicationPreview({...raw,publishAuthorized:true,blocker:null},stageId),null);
});
