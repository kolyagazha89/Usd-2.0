import test from 'node:test';
import assert from 'node:assert/strict';
import {getCandidateQaOptions,isCandidateParticipantFeeQuote} from './candidate-browser-qa-config.mjs';
test('default UI matrix stays intact and release axe pass can select bounded viewports',()=>{
 assert.deepEqual(getCandidateQaOptions({}),{widths:[1440,1024,390,320],axe:false});
 assert.deepEqual(getCandidateQaOptions({USD_CANDIDATE_QA_WIDTHS:'768,1920',USD_CANDIDATE_QA_AXE:'1'}),{widths:[768,1920],axe:true});
});
test('rejects invalid or duplicate viewport matrices rather than silently skipping acceptance',()=>{
 for(const widths of ['','0','NaN','768,768','768,','768.5','12345'])assert.throws(()=>getCandidateQaOptions({USD_CANDIDATE_QA_WIDTHS:widths}));
});

test('participant fee fixture accepts only exact owned car, class and registration page',()=>{
 const base='http://127.0.0.1:12345';
 const input={method:'POST',url:new URL('https://api.usd-russia.ru/registrations/me/fee-quote'),frameUrl:base+'/participant/register?stageId=stage1',base,role:'PARTICIPANT',body:{stageId:'stage1',carId:'car1',classIds:['class1']}};
 assert.equal(isCandidateParticipantFeeQuote(input),true);
 assert.equal(isCandidateParticipantFeeQuote({...input,frameUrl:input.frameUrl+'&resumeCar=car1'}),true);
 for(const row of [{role:null},{role:'ADMIN'},{role:'ONBOARDING'},{method:'GET'},{url:new URL(input.url+'?x=1')},{url:new URL('https://api.usd-russia.ru:444/registrations/me/fee-quote')},{url:new URL('https://other.invalid/registrations/me/fee-quote')},{url:new URL('https://api.usd-russia.ru/registrations/on-site/fee-quote')},{frameUrl:'https://other.invalid/participant/register?stageId=stage1'},{frameUrl:base+'/participant/register?stageId=other'},{frameUrl:base+'/participant/register?stageId=stage1&stageId=other'},{frameUrl:base+'/participant/register?stageId=stage1&resumeCar=other'},{frameUrl:base+'/participant/configurations?stageId=stage1'},{body:{...input.body,carId:'other'}},{body:{...input.body,classIds:['other']}},{body:{...input.body,classIds:['class1','class1']}},{body:{...input.body,stageId:'other'}},{body:{...input.body,participantId:'p1'}},{body:null},{body:[]},{body:{...input.body,feeQuoteDigest:'unexpected'}}])assert.equal(isCandidateParticipantFeeQuote({...input,...row}),false,JSON.stringify(row));
});
