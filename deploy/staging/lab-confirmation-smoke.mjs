import assert from 'node:assert/strict';

assert.equal(process.env.USD_SYNTHETIC_CANDIDATE,'true');
const base='http://stage-api:3000',origin='https://usd-staging.invalid';
const expected=process.env.USD_EXPECTED_CANDIDATE;
assert.match(expected??'',/^[a-f0-9]{40}$/);
async function request(method,path,status,token,body){
 const res=await fetch(base+path,{method,headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),
  ...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),
  signal:AbortSignal.timeout(10000),redirect:'error'});
 assert.equal(res.status,status,method+' '+path+' unexpected status');
 const text=await res.text();
 return text?JSON.parse(text):null;
}
assert.equal((await request('GET','/release',200)).revision,expected);
async function login(email,key){
 const password=process.env[key];assert.match(password??'',/^[a-f0-9]{48}$/);
 return (await request('POST','/auth/login',201,null,{email,password})).accessToken;
}
const admin=await login('candidate-admin@example.invalid','USD_CANDIDATE_ADMIN_PASSWORD');
const member=await login('rehearsal@example.invalid','USD_CANDIDATE_GARAGE_PASSWORD');
const judge=await login('candidate-judge@example.invalid','USD_CANDIDATE_JUDGE_PASSWORD');
const projects='/garage-journal/cars/rehearsal-car/project';
const draft={requestKey:'9c620775-30d3-4f82-b158-07e94dd04d98',title:'Synthetic confirmation trace',
 happenedOn:'2026-12-13',note:'Isolated instrument and fixture conditions',
 afterVersionId:'rehearsal-version',after:{unit:'DB',value:150,frequency:42,device:'Synthetic SPL meter',conditions:'Same fixture enclosure'}};
const step=await request('POST',projects,201,member,draft);
const route=projects+'/'+step.id+'/lab';
const input={version:step.version,side:'AFTER',evidenceUrl:'https://example.invalid/synthetic-measurement',
 note:'Synthetic link; no upload or visit.',acknowledged:true};
await request('GET',route,401);
await request('GET',route,404,judge);
await request('POST',route,400,member,{...input,acknowledged:false});
const pending=await request('POST',route,201,member,input);
assert.equal(pending.state,'PENDING');
assert.equal((await request('POST',route,201,member,input)).id,pending.id);
assert.equal((await request('GET',route,200,member)).items[0].reading.value,150);
await request('GET','/garage-journal/admin/lab',403,member);
const proof=(await request('GET','/garage-journal/admin/lab',200,admin)).items.find(row=>row.id===pending.id);
assert.equal(proof.systemLabel,step.afterVersionLabel);
const updated=await request('PATCH',projects+'/'+step.id,200,member,{title:draft.title,happenedOn:draft.happenedOn,note:draft.note,
 afterVersionId:draft.afterVersionId,after:{...draft.after,value:151},version:step.version});
await request('PATCH','/garage-journal/admin/lab/'+pending.id,409,admin,{state:'CONFIRMED',note:'Outdated revision.'});
assert.deepEqual((await request('GET',route,200,member)).items,[]);
const revised=await request('POST',route,201,member,{...input,version:updated.version});
await request('PATCH','/garage-journal/admin/lab/'+revised.id,200,admin,{state:'CONFIRMED',note:'Verified isolated measurement outside competition.'});
assert.equal((await request('GET',route,200,member)).items[0].state,'CONFIRMED');
const equipment=await request('GET','/equipment/candidate-equipment-model?unit=DB',200);
assert.deepEqual(equipment.results.map(row=>row.id),['rehearsal-result']);
console.log('Lab confirmation: owner opt-in, immutable private measurement snapshot, stale-version approval blocked, audited confirmation outside official results.');
