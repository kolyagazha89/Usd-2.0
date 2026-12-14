import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectionBrowserRoute, inspectionStage, inspectionClass, replacementClass } from './inspection-browser-routes.mjs';

const origin='https://usd-staging.invalid';
const id='fixture-registration';
const route=(method,path,body)=>inspectionBrowserRoute(method,new URL(path,origin),id,body);
test('synthetic browser relay permits only its scoped reads and exact expected decision',()=>{
 assert.equal(route('GET','/__staging_api/stages'),'/stages');
 assert.equal(route('GET','/__staging_api/registrations?stageId='+inspectionStage+'&status=ACTIVE'),
  '/registrations?stageId='+inspectionStage+'&status=ACTIVE');
 assert.equal(route('GET','/__staging_api/inspections/registration/'+id),'/inspections/registration/'+id);
 assert.equal(route('POST','/__staging_api/inspections',{registrationId:id,status:'PASSED'}),'/inspections');
 assert.equal(route('GET','/__staging_api/registrations?stageId=wrong&status=ACTIVE'),null);
 assert.equal(route('POST','/__staging_api/inspections',{registrationId:'other',status:'PASSED'}),null);
 assert.equal(route('POST','/__staging_api/inspections',{registrationId:id,status:'FAILED'}),null);
 assert.equal(route('POST','/__staging_api/inspections?other=1',{registrationId:id,status:'PASSED'}),null);
 assert.equal(route('POST','/__staging_api/inspections',{registrationId:id,status:'PASSED',notes:'unexpected'}),null);
 assert.equal(route('PATCH','/__staging_api/inspections/'+id),null);
 assert.equal(route('GET','/__staging_api/stages/'+inspectionStage+'/classes'),'/stages/'+inspectionStage+'/classes');
 const edit='/__staging_api/inspections/registration/'+id+'/classes';
 assert.equal(route('PATCH',edit,{classIds:[replacementClass]}),'/inspections/registration/'+id+'/classes');
 assert.equal(route('PATCH',edit,{classIds:[replacementClass,'other']}),null);
 assert.equal(route('PATCH',edit.replace(id,'different'),{classIds:[replacementClass]}),null);
 assert.equal(route('PATCH',edit+'?extra=1',{classIds:[replacementClass]}),null);
 assert.equal(route('POST','/__staging_api/results'),null);
 const score={registrationId:id,registrationClassId:'fixture-class',value:153.125,confirmed:true};
 const scoreRoute=(method,path,body)=>inspectionBrowserRoute(method,new URL(path,origin),id,body,'fixture-class');
 assert.equal(scoreRoute('POST','/__staging_api/results',score),'/results');
 assert.equal(scoreRoute('GET','/__staging_api/results/admin/stage/'+inspectionStage),'/results/admin/stage/'+inspectionStage);
 assert.equal(scoreRoute('POST','/__staging_api/results',{...score,registrationClassId:'other'}),null);
 assert.equal(scoreRoute('POST','/__staging_api/results',{...score,value:153.126}),null);
 assert.equal(scoreRoute('GET','/__staging_api/results/admin/stage/other'),null);
 assert.equal(route('GET','https://other.invalid/__staging_api/stages'),null);
});

test('intake relay permits only the synthetic profile, vehicle and exact consented stage registration',()=>{
 const fixture={participantId:'fixture-person',carId:'fixture-car'};
 const body={stageId:inspectionStage,...fixture,classIds:[inspectionClass],source:'ON_SITE',
  rulesAccepted:true,privacyConsent:true,termsAccepted:true,protocolConsent:true};
 const route=(method,path,payload)=>inspectionBrowserRoute(method,new URL(path,origin),'',payload,'',fixture);
 assert.equal(route('GET','/__staging_api/participants/lookup'),'/participants/lookup');
 assert.equal(route('GET','/__staging_api/participants/fixture-person/cars'),'/participants/fixture-person/cars');
 assert.equal(route('GET','/__staging_api/participants/other/cars'),null);
 assert.equal(route('POST','/__staging_api/registrations',body),'/registrations');
 assert.equal(route('POST','/__staging_api/registrations',{...body,carId:'other'}),null);
 assert.equal(route('POST','/__staging_api/registrations',{...body,privacyConsent:false}),null);
 assert.equal(route('POST','/__staging_api/registrations',{...body,source:'PRE_REGISTRATION'}),null);
 assert.equal(route('POST','/__staging_api/inspections',{registrationId:'',status:'PASSED'}),null);
});
