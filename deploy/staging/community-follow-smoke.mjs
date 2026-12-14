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
const feed='/garage-journal/feed/following',athlete='/garage-journal/community/athletes/rehearsal-athlete/follow';
const journal='/garage-journal/cars/rehearsal-car/entries';
const originalMode=(await request('GET','/teams/mode',200)).fullManagement;
const fresh=await request('POST',journal,201,member,{requestKey:'9c620775-30d3-4f82-b158-07e94dd04d99',
 title:'Synthetic athlete follow test',body:'Public fixture story from an opted-in athlete.'});
const story=await request('PATCH',journal+'/'+fresh.id,200,member,{version:fresh.version,action:'PUBLISH'});
await request('DELETE','/garage-journal/cars/rehearsal-car/follow',200,judge);
await request('GET',athlete,401);
assert.equal((await request('PUT',athlete,200,judge,{})).following,true);
assert.equal((await request('PUT',athlete,200,judge,{})).following,true);
assert.equal((await request('GET',athlete,200,member)).following,false);
assert.ok((await request('GET',feed,200,judge)).items.some(item=>item.id===story.id));
await request('PATCH','/cars/rehearsal-car',200,member,{isPublic:false});
assert.ok(!(await request('GET',feed,200,judge)).items.some(item=>item.id===story.id));
await request('PATCH','/cars/rehearsal-car',200,member,{isPublic:true});
await request('DELETE',athlete,200,judge);
assert.ok(!(await request('GET',feed,200,judge)).items.some(item=>item.id===story.id));
await request('PATCH','/teams/mode',200,admin,{fullManagement:true});
const team=await request('POST','/teams',201,admin,{name:'Synthetic followed team',description:'Fixture only'});
const follow='/garage-journal/community/teams/'+team.id+'/follow';
await request('PUT',follow,200,judge,{});
const teamDraft=await request('POST','/teams/'+team.id+'/posts',201,admin,
 {kind:'NEWS',title:'Synthetic team update',body:'A public update for the isolated pilot.',status:'IN_REVIEW'});
assert.ok(!(await request('GET',feed+'/teams',200,judge)).items.some(item=>item.id===teamDraft.id));
await request('POST','/teams/'+team.id+'/posts/'+teamDraft.id+'/approve',201,admin,{reviewedAt:teamDraft.updatedAt});
const update=(await request('GET',feed+'/teams',200,judge)).items.find(item=>item.id===teamDraft.id);
assert.ok(update);
assert.equal(update.team.name,'Synthetic followed team');
assert.equal((await request('GET',feed+'/teams',200,member)).items.length,0);
assert.deepEqual(Object.keys(update).sort(),['excerpt','id','kind','publishedAt','team','title']);
await request('PATCH','/teams/mode',200,admin,{fullManagement:false});
assert.equal((await request('GET',feed+'/teams',200,judge)).enabled,false);
await request('GET',follow,404,judge);
await request('DELETE',follow,200,judge);
await request('PATCH','/teams/mode',200,admin,{fullManagement:originalMode});
console.log('Community follows: private account scopes, athlete stories respecting car visibility, team posts only after editorial approval and full team mode, no draft exposure.');
