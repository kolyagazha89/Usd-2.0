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
const modelId='market-qa-equipment-review-synthetic',title='Synthetic brand';
const cfg=(await request('GET','/site-settings',200,admin)).settings.catalogs;
await request('PATCH','/site-settings',200,admin,{catalogs:{_revision:cfg._revision,
 componentBrands:[...(cfg.componentBrands??[]),{id:'review-synthetic-brand',name:title,category:'SUBWOOFER',isActive:true}],
 componentModels:[...(cfg.componentModels??[]),{id:modelId,brand:title,model:'Synthetic model',category:'SUBWOOFER',isActive:true},
  {id:'candidate-power-device',brand:'Synthetic power',model:'Synthetic alternator',category:'GENERATOR',isActive:true}],
}});
const pub='/equipment/'+modelId+'/reviews',my=pub+'/me',moderate='/equipment/admin/reviews';
const text={rating:4,body:'Synthetic installation account for equipment moderation.',consent:true};
assert.equal((await request('GET',pub,200)).count,0);
await request('PUT',my,401,null,text);
await request('PUT',my,400,member,{...text,consent:false});
const inserted=await request('PUT',my,200,member,text);
assert.equal(inserted.state,'PENDING');
assert.equal((await request('GET',my,200,judge)).review,null);
assert.equal((await request('GET',pub,200)).count,0);
await request('GET',moderate,403,member);
const queue=(await request('GET',moderate,200,admin)).items.find(row=>row.id===inserted.id);
assert.equal(queue.modelName,'Synthetic brand Synthetic model');
const edited=await request('PUT',my,200,member,{...text,rating:5});
assert.equal(edited.id,inserted.id);
await request('PATCH',moderate+'/'+edited.id,409,admin,{action:'PUBLISH',revision:queue.revision});
await request('PATCH',moderate+'/'+edited.id,200,admin,{action:'PUBLISH',revision:edited.revision});
const shown=await request('GET',pub,200);
assert.equal(shown.count,1);assert.equal(shown.average,5);
assert.deepEqual(Object.keys(shown.items[0]).sort(),['body','id','publishedAt','rating']);
const owner=(await request('GET',my,200,member)).review;
await request('PATCH',moderate+'/'+edited.id,200,admin,{action:'HIDE',revision:owner.revision,reason:'Synthetic moderation'});
assert.equal((await request('GET',pub,200)).count,0);
assert.equal((await request('GET',my,200,member)).review.decisionReason,'Synthetic moderation');
await request('DELETE',my,200,judge);
assert.equal((await request('GET',my,200,member)).review.state,'HIDDEN');
await request('DELETE',my,200,member);
assert.equal((await request('GET',my,200,member)).review,null);
console.log('Equipment review pilot: owner-only drafts, edit-vs-approval race protection, no public identifiers, only published ratings, audited moderation and owner removal.');

const brands=await request('GET','/equipment/brands?q=Synthetic',200);
assert.ok(brands.items.some(row=>row.name==='Synthetic audio'));
const brandCatalog=await request('GET','/equipment?brand=Synthetic%20audio',200);
assert.ok(brandCatalog.items.length>0&&brandCatalog.items.every(row=>row.brand==='Synthetic audio'));
const beforeStudio=(await request('GET','/site-settings',200,admin)).settings;
const profile={city:'Synthetic City',services:['Synthetic installation'],verifiedOn:'2026-12-11',
 contactUrl:'https://example.invalid/contact',portfolioUrl:'https://example.invalid/portfolio',internal:'do not expose'};
const studio={id:'isolated-pro-studio',name:'Synthetic studio',tier:'STUDIO',studioPlacement:'BOTH',isActive:true,isPublished:false,studioProfile:profile};
// This historical fixture was seeded only in the isolated lab DB. A fresh
// card must now be admitted through an owner application, never by CMS PATCH.
assert.deepEqual(beforeStudio.partners.find(row=>row.id===studio.id),studio);
await request('PATCH','/site-settings',400,admin,{_partnersRevision:beforeStudio._partnersRevision,
 partners:[...beforeStudio.partners,{...studio,id:'isolated-unowned-new-studio',name:'Synthetic rejected studio'}]});
const draftStudio=(await request('GET','/site-settings',200,admin)).settings;
assert.deepEqual(draftStudio.partners,beforeStudio.partners);
assert.equal(draftStudio._partnersRevision,beforeStudio._partnersRevision);
assert.ok(!(await request('GET','/site-settings/public',200)).settings.partners.some(row=>row.id===studio.id));
await request('PATCH','/site-settings',200,admin,{_partnersRevision:draftStudio._partnersRevision,
 partners:draftStudio.partners.map(row=>row.id===studio.id?{...row,isPublished:true}:row)});
const publishedStudio=(await request('GET','/site-settings/public',200)).settings.partners.find(row=>row.id===studio.id);
// A legacy mixed partner card retains its partner placement, not an anonymous studio.
assert.ok(publishedStudio);assert.equal(publishedStudio.studioPlacement,'PARTNERS');
assert.equal('studioProfile' in publishedStudio,false);
assert.equal((await request('GET','/studios/public/'+studio.id,200)).item,null);
console.log('Brands and partner logos: an ownerless mixed CMS card remains a partner only, never a public studio.');

const applicationPath='/studio-applications/me',applicationDesk='/studio-applications/admin';
const application={name:'Synthetic application studio',city:'Synthetic City',services:['Synthetic wiring'],
 contactUrl:'https://example.invalid/application/contact',portfolioUrl:'https://example.invalid/application/portfolio',description:'Synthetic application; do not contact.',acknowledged:true};
await request('POST',applicationPath,401,null,application);
await request('POST',applicationPath,400,member,{...application,acknowledged:false});
const applicationId=(await request('POST',applicationPath,201,member,application)).id;
const cabinetPath=applicationPath+'/cabinet';
await request('GET',cabinetPath,401);
assert.deepEqual((await request('GET',cabinetPath,200,member)).items,[]);
assert.equal((await request('POST',applicationPath,201,member,application)).id,applicationId);
assert.deepEqual((await request('GET',applicationPath,200,judge)).items,[]);
await request('GET',applicationDesk,403,member);
const reviewed=(await request('PATCH',applicationDesk+'/'+applicationId,200,admin,{action:'ACCEPT',reason:'Synthetic contact reviewed.'}));
assert.equal(reviewed.state,'ACCEPTED');assert.ok(reviewed.partnerId);
await request('PATCH',applicationDesk+'/'+applicationId,409,admin,{action:'ACCEPT',reason:'No duplicate draft.'});
const adminApplication=(await request('GET','/site-settings',200,admin)).settings.partners.find(row=>row.id===reviewed.partnerId);
assert.equal(adminApplication.isPublished,true);
assert.equal(adminApplication.studioPlacement,'USD_PRO');
const publicAccepted=(await request('GET','/site-settings/public',200)).settings.partners.find(row=>row.id===reviewed.partnerId);
assert.ok(publicAccepted);assert.deepEqual(Object.keys(publicAccepted.studioProfile).sort(),['city','contactUrl','portfolioUrl','services','verifiedOn']);
assert.equal((await request('GET','/studios/public/'+reviewed.partnerId,200)).item.id,reviewed.partnerId);
const cabinet=(await request('GET',cabinetPath,200,member)).items.find(row=>row.id===reviewed.partnerId);
assert.equal(cabinet.name,application.name);
assert.deepEqual(cabinet.profile.services,application.services);
const works=[{id:'fb669ec8-2405-443c-a91a-eb47a37b574c',title:'Synthetic installation project',
 description:'First measurement.\n\nFinal tuning.',url:'https://example.invalid/application/project'}];
await request('PATCH',cabinetPath+'/'+reviewed.partnerId,200,member,{description:application.description,services:application.services,works});
const applicationStudio=(await request('GET','/site-settings/public',200)).settings.partners.find(row=>row.id===reviewed.partnerId);
assert.equal(applicationStudio.studioPlacement,'USD_PRO');
assert.deepEqual(applicationStudio.studioProfile.works,works);
assert.equal('internal' in applicationStudio.studioProfile,false);
console.log('Studio applications: private history, idempotent approval into USD Pro only, owner cabinet and published portfolio.');

const generators=await request('GET','/equipment?category=GENERATOR',200);
assert.ok(generators.items.some(row=>row.id==='candidate-power-device'));
const power=await request('GET','/equipment/candidate-power-device',200);
assert.equal(power.evidenceScope,'CATALOG_ONLY');
assert.deepEqual(power.installations,[]);assert.deepEqual(power.results,[]);
console.log('Full equipment catalog: normalized existing categories; no implied installations or official results from power free text.');
