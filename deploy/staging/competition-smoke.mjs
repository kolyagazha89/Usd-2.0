import assert from 'node:assert/strict';

assert.equal(process.env.USD_SYNTHETIC_CANDIDATE, 'true', 'only the isolated candidate lab is supported');
const sha = process.env.USD_EXPECTED_CANDIDATE;
assert.match(sha ?? '', /^[a-f0-9]{40}$/);
const base = 'http://stage-api:3000';
const origin = 'https://usd-staging.invalid';
const stage = '3a3fdd51-9cb8-4dcb-ae07-71afd3bdc645';
const klass = 'fd906bcf-83de-4355-928e-ba9d8382a435';

async function request(method, path, status, token, body) {
  const response = await fetch(base + path, {
    method,
    headers: {
      Origin: origin,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  });
  assert.equal(response.status, status, method + ' ' + path + ' returned an unexpected status');
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function login(type) {
  const password = process.env['USD_CANDIDATE_' + type.toUpperCase() + '_PASSWORD'];
  assert.ok(/^[a-f0-9]{48}$/.test(password ?? ''), 'missing generated smoke credential');
  const session = await request('POST', '/auth/login', 201, null, {
    email: 'candidate-' + type + '@example.invalid', password,
  });
  assert.equal(session.user.id, 'candidate-staff-' + type);
  assert.ok(session.accessToken);
  return session.accessToken;
}

assert.equal((await request('GET', '/release', 200)).revision, sha);
// Exercise the public approval boundary used by the browser intake wizard, not the raw DB flag.
const legal = (await request('GET', '/site-settings/public', 200)).settings.legal;
assert.equal(legal.legalApproved, true, 'synthetic public settings must expose the approved intake documents');
assert.equal(legal.legalVersion, 'synthetic-v1');
for (const key of ['privacyText', 'consentText', 'termsText']) assert.ok(legal[key], key + ' must be public');
assert.match(legal.documents.officialProtocolConsent.targetId, /^legal-document-officialProtocolConsent-/);
assert.equal(legal.documents.officialProtocolConsent.url, origin + '/fixture-only.docx');
const admin = await login('admin');
const role = await request('POST', '/auth/admin/roles', 201, admin, {
  key: 'synthetic-stage-judge', name: 'Synthetic Stage Judge',
  permissions: { stages: ['view'], classes: ['view'], participants: ['view'], registrations: ['create', 'view'], inspections: ['create', 'update', 'view'],
    results: ['create', 'view'] },
});
await request('PATCH', '/auth/admin/users/candidate-staff-judge/custom-role', 200, admin, { customRoleId: role.id });
const judge = await login('judge');

const profile = {
  firstName: 'Кандидат', lastName: 'Синтетический', brand: 'Lada', model: 'Granta',
  registrationCountry: 'RU', registrationNumber: 'А555ВС77', privacyConsent: true, termsAccepted: true,
};
await request('POST', '/registrations/on-site/profile', 401, null, profile);
const racer = await request('POST', '/registrations/on-site/profile', 201, judge, profile);
await request('POST', '/registrations/on-site/profile', 409, judge, profile);
const payload = {
  stageId: stage, participantId: racer.participantId, carId: racer.carId,
  classIds: [klass], source: 'ON_SITE', rulesAccepted: true,
  privacyConsent: true, termsAccepted: true, protocolConsent: true,
};
const registration = await request('POST', '/registrations', 201, judge, payload);
assert.equal(registration.source, 'ON_SITE');
assert.equal(registration.status, 'ACTIVE');
assert.ok(registration.participantNumber > 0);
assert.deepEqual(registration.classes.map(row => row.classId), [klass]);
await request('POST', '/registrations', 409, judge, payload);
const input = { registrationId: registration.id, registrationClassId: registration.classes[0].id,
  value: 151.125, confirmed: true };
await request('POST', '/results', 409, judge, input);
await request('POST', '/inspections', 400, judge, { registrationId: registration.id, status: 'FAILED' });
const decision = await request('POST', '/inspections', 201, judge, {
  registrationId: registration.id, status: 'FAILED', notes: 'Synthetic fixture correction needed',
});
await request('POST', '/results', 409, judge, input);
await request('PATCH', '/inspections/' + decision.id, 200, judge, {
  status: 'PASSED', notes: 'Synthetic fixture correction complete',
});
const result = await request('POST', '/results', 201, judge, input);
assert.equal(Number(result.value), 151.125);
await request('POST', '/results', 409, judge, input);
await request('PATCH', '/results/' + result.id, 403, judge, { value: 152.125 });
await request('GET', '/results/stage/' + stage, 404);
const publish = { published: true, confirmed: true };
await request('POST', '/stages/' + stage + '/results-publication', 403, judge, publish);
const edited = await request('PATCH', '/results/' + result.id, 200, admin, { value: 152.125 });
assert.equal(Number(edited.value), 152.125);
await request('POST', '/stages/' + stage + '/results-publication', 201, admin, publish);
const official = await request('GET', '/results/stage/' + stage, 200);
assert.deepEqual(official.map(row => [row.id, Number(row.value)]), [[result.id, 152.125]]);
assert.equal(Object.hasOwn(official[0].registration.car, 'registrationNumber'), false);
assert.equal(Object.hasOwn(official[0].registration.participant, 'phone'), false);
assert.ok(!JSON.stringify(official).includes('@example.invalid'));
const completedStage=await request('PATCH','/stages/'+stage,200,admin,{status:'COMPLETED'});
assert.equal(completedStage.status,'COMPLETED');
const seasonReportPath='/statistics/season-report/0c186039-4b2f-4fa2-91d2-8c919074ab53';
await request('GET',seasonReportPath+'?stages=2',403,judge);
const stageReport=await request('GET',seasonReportPath+'?stages=2',200,admin);
assert.deepEqual(stageReport.availableStages.map(row=>row.stageNumber),[2,3]);
assert.deepEqual(stageReport.report.stages.map(row=>[row.id,row.registered,row.actual]),[[stage,1,1]]);
assert.equal(stageReport.report.totals.registrations,1);
assert.equal(stageReport.report.totals.results,1);
assert.deepEqual(stageReport.report.stageTrends.frequency,{one:1,two:0,threePlus:0});
assert.equal(stageReport.report.stageTrends.averagePerStage,1);
const detail=stageReport.report.directions.flatMap(direction=>direction.classes).find(row=>row.id===klass)?.detail;
assert.deepEqual(detail,{
 stagesWithResults:1,averageAthletesPerStage:1,winningAppearances:1,best:[{unit:'DB',value:152.125}],bassRace:false,
});
const emptyStageReport=await request('GET',seasonReportPath+'?stages=3',200,admin);
assert.deepEqual(emptyStageReport.report.stages.map(row=>[row.stageNumber,row.registered,row.actual]),[[3,0,0]]);
assert.equal(emptyStageReport.report.totals.results,0);
assert.equal(emptyStageReport.report.stageTrends.averagePerStage,null);
await request('GET',seasonReportPath+'?stages=4',400,admin);
const sportDirection=stageReport.facets.directions[0];
assert.ok(sportDirection?.id);
const classFiltered=await request('GET',seasonReportPath+'?stages=2&direction='+encodeURIComponent(sportDirection.id)+'&class='+klass,200,admin);
assert.equal(classFiltered.appliedFilters.class.id,klass);
assert.equal(classFiltered.appliedFilters.direction.id,sportDirection.id);
assert.equal(classFiltered.report.totals.results,1);
await request('GET',seasonReportPath+'?stages=2&team=unknown-synthetic-team',400,admin);
assert.deepEqual(classFiltered.report.retention,{
 measuredAthletes:1,withPriorResult:0,withoutPriorResult:1,priorStageCount:1,priorStagesWithResults:1,
});
assert.equal(emptyStageReport.report.retention.withPriorResult,null);
const priorSeason='0c186039-4b2f-4fa2-91d2-8c919074ab54';
const priorStage='3a3fdd51-9cb8-4dcb-ae07-71afd3bdc647';
const priorClass='fd906bcf-83de-4355-928e-ba9d8382a436';
const priorPayload={...payload,stageId:priorStage,classIds:[priorClass]};
// The first event's provisional equipment was intentional. Prove the existing
// next-stage guard, then complete that registration through the real workflow.
const pending=await request('POST','/registrations',409,judge,priorPayload);
assert.equal(pending.code,'PREVIOUS_CONFIGURATION_REQUIRED');
assert.equal(pending.registrationId,registration.id);
const documented=await request('POST','/cars/'+racer.carId+'/configurations',201,admin,{
 name:'Synthetic cross-season equipment',
 headUnits:[],amplifiers:[],batteries:[],generators:[],
 audioComponents:[
  {brand:'Synthetic',model:'Subwoofer',type:'SUBWOOFER',direction:'SUB',quantity:1},
  {brand:'Synthetic',model:'Front speaker',type:'MIDBASS',direction:'FRONT',quantity:1},
 ],
});
const configurationVersionId=documented.versions[0].id;
const completion=await request('PATCH','/registrations/'+registration.id+'/configuration',200,admin,{configurationVersionId});
assert.equal(completion.configurationPending,false);
const preserved=await request('GET','/registrations/'+registration.id,200,admin);
assert.equal(preserved.configurationVersionId,registration.configurationVersionId,'completion does not rewrite the event-day version');
assert.equal(preserved.configurationSnapshot.postStageCompletion.versionId,configurationVersionId);
assert.equal(Number(preserved.results[0].value),152.125,'the earlier score is unchanged');
const priorRegistration=await request('POST','/registrations',201,judge,{...priorPayload,configurationVersionId});
await request('POST','/inspections',201,judge,{registrationId:priorRegistration.id,status:'PASSED'});
await request('POST','/results',201,judge,{
 registrationId:priorRegistration.id,registrationClassId:priorRegistration.classes[0].id,value:145.4,confirmed:true,
});
await request('PATCH','/stages/'+priorStage,200,admin,{status:'COMPLETED'});
const scope=await request('GET',seasonReportPath+'?stages=2&direction='+encodeURIComponent(sportDirection.id)+'&class='+klass,200,admin);
assert.deepEqual(scope.report.retention,{
 measuredAthletes:1,withPriorResult:1,withoutPriorResult:0,priorStageCount:2,priorStagesWithResults:2,
},'a prior result in another direction is still counted');
assert.ok(!JSON.stringify(scope.report.retention).includes(racer.participantId));
const compare=await request('GET',seasonReportPath+'?stages=2&compare='+priorSeason,200,admin);
assert.equal(compare.report.retention.withPriorResult,1);
assert.deepEqual(compare.comparison.baseline.retention,{
 measuredAthletes:1,withPriorResult:null,withoutPriorResult:null,priorStageCount:0,priorStagesWithResults:0,
},'oldest season with no earlier results does not invent a debut');


console.log('Synthetic season report acceptance: ADMIN stage filtering, empty stage and invalid stage verified.');
console.log('Synthetic competition acceptance: gate registration, inspection, judge score, admin correction and public privacy verified.');

// Disposable DB/RustFS only: owner publishes a real mixed article in one
// action, feed and article match, ADMIN can hide it without changing sport.
const garagePassword=process.env.USD_CANDIDATE_GARAGE_PASSWORD;
assert.match(garagePassword??'',/^[a-f0-9]{48}$/);
const member=(await request('POST','/auth/login',201,null,{email:'rehearsal@example.invalid',password:garagePassword})).accessToken;
assert.ok(member);
const journal='/garage-journal/cars/rehearsal-car';
assert.deepEqual((await request('GET',journal+'/public',200)).items,[]);
await request('GET',journal+'/mine',401);
await request('GET','/garage-journal/cars/'+racer.carId+'/mine',404,member);
const draftData={requestKey:'9c620775-30d3-4f82-b158-07e94dd04d06',title:'Synthetic enclosure',body:'Only a test owner’s comment.'};
const draft=await request('POST',journal+'/entries',201,member,draftData);
assert.equal(draft.status,'DRAFT');
const repeated=await request('POST',journal+'/entries',201,member,draftData);
assert.equal(repeated.id,draft.id);
assert.equal((await request('GET',journal+'/mine',200,member)).items.length,1);
const url=journal+'/entries/'+draft.id;
const targetId='garage-journal-'+draft.id+'-60cd026f-4e16-4b55-a14d-26db6a321fd3';
const media='/media/public-file/SITE_ASSET/'+targetId;
const upload=await request('POST','/media/prepare',201,member,{targetType:'SITE_ASSET',targetId,contentType:'image/png'});
assert.ok(upload.uploadToken);
assert.equal(Object.hasOwn(upload,'objectUrl'),false);
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
const stored=await fetch(base+'/media/upload',{method:'PUT',headers:{Origin:origin,Authorization:'Bearer '+member,
 'Content-Type':'image/png','X-Upload-Token':upload.uploadToken},body:bytes,signal:AbortSignal.timeout(10000)});
assert.equal(stored.status,200);
assert.equal((await stored.json()).targetId,targetId);
const file=async(path,status,token)=>{
 const result=await fetch(base+path,{headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{})},signal:AbortSignal.timeout(10000)});
 assert.equal(result.status,status,path);
 if(result.ok){assert.match(result.headers.get('cache-control')??'',/no-store/);assert.deepEqual(Buffer.from(await result.arrayBuffer()),bytes);}
};
await file('/media/private-file/SITE_ASSET/'+targetId,200,member);
await file(media,404);
const blocks=[{kind:'heading',text:'Enclosure and amplifier'}, {kind:'image',assetId:targetId,caption:'Synthetic image',alt:'Test pixel'},
 {kind:'paragraph',text:'No official measurement was updated.'},
 {kind:'list',items:['Test enclosure','Test amplifier']},{kind:'quote',text:'Synthetic observation'},
 {kind:'link',text:'Test source',href:'https://example.invalid/journal'}];
const editedStory=await request('PATCH',url,200,member,{action:'EDIT',version:draft.version,title:draftData.title,blocks});
const posted=await request('PATCH',url,200,member,{action:'PUBLISH',version:editedStory.version});
assert.equal(posted.status,'PUBLISHED');
const journalPublic=(await request('GET',journal+'/public/'+posted.id,200)).items;
assert.deepEqual(Object.keys(journalPublic[0]).sort(),['blocks','body','id','publishedAt','title']);
assert.deepEqual(journalPublic[0].blocks,blocks);
assert.equal((await request('GET','/garage-journal/public/feed',200)).items[0].id,posted.id);
const follow=journal+'/follow',followingFeed='/garage-journal/feed/following';
await request('GET',followingFeed,401);
const followCars=followingFeed+'/cars';
await request('GET',followCars,401);
await request('GET',follow,401);
await request('PUT','/garage-journal/cars/'+racer.carId+'/follow',404,judge,{});
assert.deepEqual((await request('GET',followingFeed,200,judge)).items,[]);
await Promise.all([request('PUT',follow,200,judge,{}),request('PUT',follow,200,judge,{})]);
assert.deepEqual(await request('GET',follow,200,judge),{following:true});
assert.deepEqual((await request('GET',followingFeed,200,judge)).items.map(item=>item.id),[posted.id]);
const carList=(await request('GET',followCars,200,judge)).items;
assert.deepEqual(carList.map(item=>item.id),['rehearsal-car']);
assert.deepEqual(Object.keys(carList[0]).sort(),['brand','id','model']);
assert.deepEqual((await request('GET',followCars,200,member)).items,[]);
await request('PATCH','/cars/rehearsal-car',200,member,{isPublic:false});
assert.deepEqual((await request('GET',followCars,200,judge)).items,[]);
assert.deepEqual((await request('GET',followingFeed,200,judge)).items,[]);
await request('GET',follow,404,judge);
await request('PATCH','/cars/rehearsal-car',200,member,{isPublic:true});
assert.deepEqual((await request('GET',followingFeed,200,judge)).items.map(item=>item.id),[posted.id]);

assert.deepEqual((await request('GET',followingFeed,200,member)).items,[],'another account must not inherit follows');
await request('DELETE',follow,200,judge);
await request('DELETE',follow,200,judge);
assert.deepEqual((await request('GET',followCars,200,judge)).items,[]);
assert.deepEqual((await request('GET',followingFeed,200,judge)).items,[]);
assert.equal((await request('GET','/garage-journal/public/feed',200)).items[0].id,posted.id);
await request('PUT',follow,200,judge,{});

await file(media,200);
await request('GET','/media/public/SITE_ASSET/'+targetId,403);
const discussion=journal+'/articles/'+posted.id;
await request('GET',discussion+'/discussion/me',401);
await request('PUT',discussion+'/reaction',401);
const commenterSession=await request('POST','/auth/login',201,null,{
 email:'candidate-commenter@example.invalid',password:process.env.USD_CANDIDATE_JUDGE_PASSWORD,
});
assert.equal(commenterSession.user.id,'candidate-commenter-user');
const commenter=commenterSession.accessToken;
assert.ok(commenter);
assert.equal((await request('GET','/participants/candidate-public-commenter',200)).id,'candidate-public-commenter');
assert.equal((await request('GET',discussion+'/discussion/me',200,commenter)).canComment,true);
await request('PUT',discussion+'/reaction',403,judge);
await Promise.all([request('PUT',discussion+'/reaction',200,commenter),request('PUT',discussion+'/reaction',200,commenter)]);
let reacted=await request('GET',discussion+'/discussion/me',200,commenter);
assert.equal(reacted.liked,true);
assert.equal(reacted.likes,1);
assert.equal((await request('GET',discussion+'/discussion/me',200,member)).liked,false);
await request('DELETE',discussion+'/reaction',200,commenter);
assert.equal((await request('GET',discussion+'/discussion',200)).likes,0);
const commentInput={requestKey:'390bd11b-81ba-45df-8a9e-c9224837cef1',body:'Synthetic discussion text'};
assert.equal((await request('GET',discussion+'/discussion/me',200,judge)).canComment,false);
await request('POST',discussion+'/comments',403,judge,commentInput);
await request('POST',discussion+'/comments',401,null,commentInput);
assert.equal((await request('GET',discussion+'/discussion/me',200,member)).canComment,true);
const comment=await request('POST',discussion+'/comments',201,commenter,commentInput);
assert.equal((await request('POST',discussion+'/comments',201,commenter,commentInput)).id,comment.id);
const commentPath=discussion+'/comments/'+comment.id;
await request('PATCH',commentPath,404,member,{action:'EDIT',version:comment.version,body:'Must not change'});
await request('PATCH',commentPath,200,commenter,{action:'EDIT',version:comment.version,body:'Updated discussion text'});
const publicDiscussion=await request('GET',discussion+'/discussion',200);
const publicCommentKeys=['author','authorParticipantId','body','createdAt','id','likes','replyCount','updatedAt'];
assert.equal(publicDiscussion.items.length,1);
assert.deepEqual(Object.keys(publicDiscussion.items[0]).sort(),publicCommentKeys);
assert.equal(publicDiscussion.items[0].author,'Commenter');
assert.equal(publicDiscussion.items[0].authorParticipantId,'candidate-public-commenter');
assert.equal(publicDiscussion.items[0].likes,0);
assert.equal(publicDiscussion.items[0].replyCount,0);
assert.equal((await request('GET',discussion+'/discussion/me',200,commenter)).items[0].mine,true);

const repliesPath=commentPath+'/replies';
assert.deepEqual((await request('GET',repliesPath,200)).items,[]);
await request('GET',repliesPath+'/me',401);
const replyInput={requestKey:'6d7f0b68-9247-486b-9a1f-5a72bbaff096',body:'Synthetic first reply',replyToId:comment.id};
const reply=await request('POST',discussion+'/comments',201,member,replyInput);
assert.equal((await request('POST',discussion+'/comments',201,member,replyInput)).id,reply.id);
await request('POST',discussion+'/comments',403,judge,{requestKey:'50ccfd93-86fb-4482-bc55-3f2667ba7e5d',body:'Denied unlinked reply',replyToId:reply.id});
const followUp=await request('POST',discussion+'/comments',201,commenter,{
 requestKey:'50ccfd93-86fb-4482-bc55-3f2667ba7e5d',body:'Synthetic reply to reply',replyToId:reply.id,
});
const commentReaction=discussion+'/comments/'+reply.id+'/reaction';
await request('PUT',commentReaction,401);
await request('PUT',commentReaction,403,judge);
assert.deepEqual(await request('PUT',commentReaction,200,commenter),{liked:true,likes:1});
assert.deepEqual(await request('PUT',commentReaction,200,commenter),{liked:true,likes:1});
const afterReply=await request('GET',discussion+'/discussion',200);
assert.equal(afterReply.likes,0,'reply reactions must not change article likes');
assert.deepEqual(afterReply.items.map(item=>[item.id,item.replyCount,item.likes]),[[comment.id,2,0]]);
const publicReplies=(await request('GET',repliesPath,200)).items;
assert.deepEqual(publicReplies.map(item=>[item.id,item.likes]),[[reply.id,1],[followUp.id,0]]);
assert.equal(publicReplies[0].replyToAuthor,'Commenter','the consenting public participant name is displayed');
for(const item of publicReplies)assert.deepEqual(Object.keys(item).sort(),[...publicCommentKeys,'replyToAuthor'].sort());
const judgeReplies=(await request('GET',repliesPath+'/me',200,judge)).items;
const commenterReplies=(await request('GET',repliesPath+'/me',200,commenter)).items;
const ownerReplies=(await request('GET',repliesPath+'/me',200,member)).items;
assert.equal(judgeReplies.find(item=>item.id===reply.id)?.liked,false);
assert.equal(commenterReplies.find(item=>item.id===reply.id)?.liked,true);
assert.equal(ownerReplies.find(item=>item.id===reply.id)?.liked,false);
assert.deepEqual(await request('DELETE',commentReaction,200,commenter),{liked:false,likes:0});

// The real canonical consent action hides a previously published branch without
// deletion, denies reactions and restores only after an explicit fresh choice.
const consent=await request('GET','/participants/me/publication-consent',200,commenter);
assert.equal(consent.participantId,'candidate-public-commenter');
assert.equal(consent.publicProfileEnabled,true);
const closed=await request('PATCH','/participants/me/publication-consent',200,commenter,{choices:{...consent.choices,identity:false},identityVisibility:false,expectedVersion:consent.currentVersion,restrictions:''});
assert.equal(closed.publicProfileEnabled,false);
assert.deepEqual((await request('GET',discussion+'/discussion',200)).items,[]);
await request('GET',repliesPath,404);
await request('PUT',discussion+'/reaction',403,commenter);
await request('PATCH','/participants/me',200,commenter,{isPublic:true});
assert.deepEqual((await request('GET',discussion+'/discussion',200)).items,[]);
const reopened=await request('PATCH','/participants/me/publication-consent',200,commenter,{choices:consent.choices,identityVisibility:true,expectedVersion:consent.currentVersion,restrictions:''});
assert.equal(reopened.publicProfileEnabled,true);
assert.equal((await request('GET',discussion+'/discussion',200)).items[0].id,comment.id);
assert.equal((await request('GET',repliesPath,200)).items.length,2);

const reportInput={reason:'SPAM',commentId:comment.id,note:'Synthetic report'};
await request('POST',discussion+'/reports',201,member,reportInput);
await request('POST',discussion+'/reports',201,member,reportInput);
const reportQueue='/garage-journal/admin/reports';
await request('GET',reportQueue,403,member);
const openReports=(await request('GET',reportQueue,200,admin)).items;
assert.equal(openReports.length,1);
assert.equal(openReports[0].comment.body,'Updated discussion text');
assert.equal(Object.hasOwn(openReports[0],'userId'),false);
await request('PATCH',reportQueue+'/'+openReports[0].id,403,judge,{action:'HIDE',note:'Not allowed'});
await request('PATCH',reportQueue+'/'+openReports[0].id,200,admin,{action:'HIDE',note:'Synthetic moderator decision'});
assert.deepEqual((await request('GET',discussion+'/discussion',200)).items,[]);
await request('GET',repliesPath,404);
assert.deepEqual((await request('GET',reportQueue,200,admin)).items,[]);

await request('PATCH',url,409,member,{action:'WITHDRAW',version:editedStory.version});
await request('PATCH','/garage-journal/admin/'+posted.id,403,member,{action:'HIDE',version:posted.version,reason:'Synthetic complaint'});
assert.equal((await request('GET','/garage-journal/admin',200,admin)).items[0].id,posted.id);
await request('PATCH','/garage-journal/admin/'+posted.id,200,admin,{action:'HIDE',version:posted.version,reason:'Synthetic complaint'});
assert.deepEqual((await request('GET','/garage-journal/public/feed',200)).items,[]);
assert.deepEqual((await request('GET',followingFeed,200,judge)).items,[],'moderator removal also clears the personalized feed');
await request('GET',journal+'/public/'+posted.id,404);
await request('GET',discussion+'/discussion',404);
await request('POST',discussion+'/comments',404,judge,commentInput);
await file(media,404);
const project=journal+'/project';
await request('GET',project,401);
await request('GET',project+'/versions',404,judge);
await request('GET',project,404,judge);
await request('POST','/configurations/rehearsal-config/versions',201,member,{});
const versions=(await request('GET',project+'/versions',200,member)).items;
const earlier=versions.find(row=>row.id==='rehearsal-version');
const later=versions.find(row=>row.id!=='rehearsal-version');
assert.match(earlier.label,/версия 1$/);
assert.match(later.label,/версия 2$/);
const personalRead={unit:'DB',value:150.1,frequency:42,device:'Synthetic meter',conditions:'Doors shut; same position'};
const stepInput={requestKey:'76b58721-cec7-41e6-ab06-324374e406cc',title:'Synthetic build step',happenedOn:'2026-12-13',
 beforeVersionId:earlier.id,afterVersionId:later.id,before:personalRead,after:{...personalRead,value:152.31}};
await request('POST',project,400,member,{...stepInput,beforeVersionId:configurationVersionId});
const stepSaved=await request('POST',project,201,member,stepInput);
assert.equal(stepSaved.beforeVersionLabel,earlier.label);
assert.deepEqual(stepSaved.delta,{value:2.21,unit:'DB'});
assert.equal((await request('POST',project,201,member,stepInput)).id,stepSaved.id);
const stepList=(await request('GET',project,200,member)).items;
assert.equal(stepList.length,1);
assert.ok(!JSON.stringify(stepList).includes('candidate-staff'));
const {requestKey,...stepFields}=stepInput;
const stepPath=project+'/'+stepSaved.id;
await request('PATCH',stepPath,404,judge,{...stepFields,version:stepSaved.version});
await request('PATCH',stepPath,200,member,{...stepFields,version:stepSaved.version,after:{...personalRead,unit:'MPS',value:30}});
await request('PATCH',stepPath,409,member,{...stepFields,version:stepSaved.version});
assert.equal((await request('GET',project,200,member)).items[0].delta,null);
const priorHistoricalRegistration=await request('GET','/registrations/rehearsal-registration',200,admin);
assert.equal(priorHistoricalRegistration.configurationVersionId,earlier.id,'publishing a new system version does not rewrite a historical registration');
const officialHistory=await request('GET','/results/stage/rehearsal-stage',200);
assert.ok(officialHistory.some(row=>row.id==='rehearsal-result'&&Number(row.value)===154.12));
const equipmentPath='/equipment/candidate-equipment-model';
const catalog=await request('GET','/equipment?q=reference&category=SUBWOOFER',200);
assert.deepEqual(catalog.items.map(item=>item.id),['candidate-equipment-model']);
assert.equal((await request('GET',equipmentPath,200)).model.specs[0].value,'12 дюймов');
const modelPage=await request('GET',equipmentPath+'?unit=DB',200);
assert.deepEqual(modelPage.installations.map(item=>item.id),['rehearsal-car']);
assert.deepEqual(modelPage.results.map(item=>item.id),['rehearsal-result']);
assert.ok(!JSON.stringify(modelPage).includes('registrationNumber'));
assert.ok(!Object.hasOwn(modelPage.results[0],'snapshot'));
assert.deepEqual((await request('GET',equipmentPath+'?unit=MPS',200)).results,[]);
await request('PATCH','/cars/rehearsal-car',200,member,{isPublic:false});
const hiddenEquipment=await request('GET',equipmentPath,200);
assert.deepEqual(hiddenEquipment.installations,[]);assert.deepEqual(hiddenEquipment.results,[]);
await request('PATCH','/cars/rehearsal-car',200,member,{isPublic:true});
console.log('Public equipment smoke: one catalog identity, current open install, immutable event-day record, unit filter and revoked car visibility.');

console.log('Synthetic Garage acceptance: mixed editor, private image, direct publication, private follow/unfollow feed, admin removal, isolated project and personal measurements, preserved sports history.');

const toolsApi='/audio-tools',carTools=toolsApi+'/cars/rehearsal-car/saved';
const toolRequest={kind:'energy',inputs:{outputWatts:1000,voltage:12.5,efficiencyPct:80,runHours:0.5}};
const computed=await request('POST',toolsApi+'/calculate',200,null,toolRequest);
assert.deepEqual(computed.values,{inputWatts:1250,currentAmps:100,energyWh:625,chargeAh:50});
await request('GET',carTools,401);
await request('GET',carTools,404,judge);
const saveCalculation={...toolRequest,title:'Synthetic power calculation',requestKey:'24dfe205-6ba2-474f-8870-89bb33430eaa'};
await request('POST',carTools,404,judge,saveCalculation);
const savedCalculation=await request('POST',carTools,201,member,saveCalculation);
assert.equal(savedCalculation.formulaVersion,'usd-audio-v1');
assert.deepEqual(savedCalculation.output,computed.values);
assert.equal((await request('POST',carTools,201,member,saveCalculation)).id,savedCalculation.id);
assert.deepEqual((await request('GET',carTools,200,member)).items.map(item=>item.id),[savedCalculation.id]);
await request('DELETE',carTools+'/'+savedCalculation.id,200,member);
assert.deepEqual((await request('GET',carTools,200,member)).items,[]);
console.log('Audio tools smoke: public calculation, private idempotent storage, ownership, and deletion.');
