import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import PartnerEventDraftAuthorityPanel from '../../src/partner-event-drafts/PartnerEventDraftAuthorityPanel';
const g=globalThis as any;
const uid=(n:number)=>'00112233-4455-4677-8899-'+String(n).padStart(12,'0');
const flags={capability:'OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1',stageCreationAuthorized:false,publishAuthorized:false,financialAuthority:false,globalAuthority:false};
const preparation={calendarOperationId:uid(1),calendarReceiptDigest:'a'.repeat(64),countryCode:'BY',seriesCode:'USD_BY',draftRevision:uid(2),policyDigest:'b'.repeat(64)};
const active={...flags,...preparation,status:'ACTIVE_DRAFT_ONLY',userId:'u1',operationId:uid(3),generation:1,previousOperationId:null,previousReceiptDigest:null,activationReleaseSha:'c'.repeat(40),receiptDigest:'d'.repeat(64),revokedSessionCount:2,replayed:false,releaseEnabled:false,currentDraftAuthority:'NOT_EVALUATED',preparation:null};
const flush=()=>act(async()=>{await new Promise(r=>setTimeout(r,10))});
export async function runPartnerVisibility(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const other={role:'JUDGE' as const,countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',revision:uid(2)};
 let current:any={...flags,status:'NONE',userId:'u1',releaseEnabled:false,preparation:null},reads=0,denials=0;
 g.__partnerVisibilityRequest=async(method:string,path:string)=>{assert.equal(method,'GET');assert.equal(path,'/competition-contexts/admin/regional-staff/users/u1/event-draft-authority');reads++;if(current===null)throw Object.assign(Error('forbidden'),{status:403});return current};
 const render=async(key:string)=>{await act(async()=>root.render(<PartnerEventDraftAuthorityPanel key={key} userId="u1" assignment={other} calendarState="revoked" disabled={false} refreshSerial={0} onBusyChange={()=>{}} onDenied={()=>denials++}/>));await flush()};
 try{
  await render('other-none');assert.equal(reads,1);assert.equal(host.querySelector('section'),null);
  current=active;await render('other-durable');assert.equal(reads,2);assert.match(host.textContent!,/Право записано в журнале/);assert.ok([...host.querySelectorAll('button')].some(b=>b.textContent?.trim()==='Отозвать право на предложения'));assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent?.trim()==='Разрешить собственные предложения'));
  current=null;await render('denied');assert.equal(denials,1);assert.equal(host.querySelector('section'),null);
 }finally{await act(async()=>root.unmount());host.remove();delete g.__partnerVisibilityRequest}
}
