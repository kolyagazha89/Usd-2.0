import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {accountLanding,hasAdminPanelAccess} from '../src/navigation/accountAccess.ts';

const source=path=>readFile(new URL(path,import.meta.url),'utf8');
const participant={id:'1',email:'a@example.invalid',role:'PARTICIPANT'};
const admin={...participant,role:'ADMIN'};
const judge={...participant,customRoleId:'judge',customRole:{id:'judge',name:'Судья',key:'judge',permissions:{results:['view','create']}}};

test('judge and admin can use personal cabinet and their distinct staff navigation',()=>{
 assert.equal(hasAdminPanelAccess(participant),false);
 assert.equal(hasAdminPanelAccess(admin),true);
 assert.equal(hasAdminPanelAccess(judge),true);
 assert.equal(hasAdminPanelAccess({...judge,customRole:{...judge.customRole,permissions:{assistant:['view']}}}),false);
 assert.equal(hasAdminPanelAccess({...judge,customRole:{...judge.customRole,permissions:{assistant:['view'],results:['view']}}}),true);
 assert.equal(hasAdminPanelAccess({...judge,customRole:{...judge.customRole,permissions:{results:['create']}}}),false);
 assert.equal(accountLanding(admin,'/participant?tab=cars'),'/participant?tab=cars');
 assert.equal(accountLanding(judge,'/participant/register?stageId=123'),'/participant/register?stageId=123');
 assert.equal(accountLanding(judge,'/admin/results'),'/admin/results');
 assert.equal(accountLanding(participant,'/admin/results'),'/participant');
 assert.equal(accountLanding(participant,'/market/desk'),'/market/desk');
 assert.equal(accountLanding(participant,'/market/desk/nope'),'/participant');
 assert.equal(accountLanding(judge,'//example.com'),'/participant');
 assert.equal(accountLanding(admin,null,true),'/admin');
 assert.equal(accountLanding(admin,null),'/admin');
 assert.equal(accountLanding(admin,'/participant'),'/participant');
 assert.equal(accountLanding(judge,null),'/participant');
});

test('public staff, member and admin navigation coexist, with independent buttons',async()=>{
 const [app,premium,navigation,adminShell,styles,onboarding]=await Promise.all([
  Promise.all([source('../src/App.tsx'),source('../src/StaffPortal.tsx')]).then(parts=>parts.join('\n')),source('../src/public/PremiumShell.tsx'),
  source('../src/navigation/PublicNavigation.tsx'),source('../src/admin/AdminShell.tsx'),
  source('../src/navigation/grouped-public-navigation.css'),
  source('../src/participant/FirstLoginOnboarding.tsx'),
 ]);
 assert.match(premium,/const account=user\?'\/participant':'\/login'/);
 assert.match(premium,/adminPath=\{adminPath\}/);
 assert.match(navigation,/Админ-панель/);
 assert.match(premium,/usd-header-admin-shortcut/);
 assert.match(app,/path\)\|\|\(path\.startsWith\('\/admin'\)&&!hasAdminPanelAccess\(user\)\)/);
 assert.match(app,/onGoAdmin=\{\(\)=>go\('\/admin'\)\}/);
 assert.match(app,/canAccessAdmin=\{hasAdminPanelAccess\(user\)\}/);
 assert.match(onboarding,/canAccessAdmin&&/);
 assert.match(onboarding,/onGoAdmin/);
 assert.match(onboarding,/Админ-панель/);
 assert.match(adminShell,/Вернуться на сайт/);
 assert.match(adminShell,/Мой кабинет/);
 assert.match(styles,/grouped-nav-admin/);
});

test('participant registration uses self-scoped routes even for custom staff roles',async()=>{
 const [app,controller]=await Promise.all([source('../src/StaffPortal.tsx'),source('../../backend/src/registrations/registrations.controller.ts')]);
 assert.match(app,/apiPost\('\/registrations\/me'/);
 assert.ok(app.includes("apiDelete('/registrations/me/'+encodeURIComponent(registrationToCancel.id))"));
 assert.match(controller,/@Post\('me'\)/);
 assert.match(controller,/@Delete\('me\/:id'\)/);
 assert.match(controller,/participantId: request\.user\.participantId/);
 assert.match(controller,/this\.asParticipant\(request\)/);
});

test('login returns only to the Garage public routes used by the follow flow',()=>{
 const user={role:'PARTICIPANT'};
 for(const route of ['/cars/car1','/cars/car1?journal=story','/news?feed=garage&view=following']){
  assert.equal(accountLanding(user,route),route);
 }
 for(const route of ['/cars/../admin','/cars/%2e%2e','/cars/car1?journal=x&next=//outside.test','/news?next=//outside.test']){
  assert.equal(accountLanding(user,route),'/participant');
 }
});

test('calculator sign-in restores only the known tool and optional car key',()=>{
 const user={role:'PARTICIPANT'};
 assert.equal(accountLanding(user,'/tools?tool=box-volume&car=car1'),'/tools?tool=box-volume&car=car1');
 assert.equal(accountLanding(user,'/tools?tool=port'),'/tools?tool=port');
 assert.equal(accountLanding(user,'/tools?tool=port&car=//elsewhere.test'),'/participant');
 assert.equal(accountLanding(user,'/tools?tool=port&next=/admin'),'/participant');
});

test('Studio cabinet sign-in accepts its exact path, not a malformed catalog or cabinet query',()=>{
 const cabinet='/usd-pro?view=studios&cabinet=1';
 assert.equal(accountLanding(participant,cabinet),cabinet);
 for(const route of ['/usd-pro','/usd-pro?view=studios','/usd-pro?view=studios&apply=0',
  '/usd-pro?cabinet=1&view=studios',cabinet+'&city=Tyumen',cabinet+'#works',cabinet+'0']){
  assert.equal(accountLanding(participant,route),'/participant');
 }
});

test('sign-in returns only to a canonical public studio work, without extra URL components',()=>{
 const work='/usd-pro/studio-620a890e-da82-4c28-a7a2-306a05bacfba/works/02ac70f8-8846-4564-9ed0-9f737704d1a1';
 const knownLegacy='/usd-pro/partner-catalog-id/works/project-1';
 for(const route of [work,knownLegacy]){
  assert.equal(accountLanding(participant,route),route);
  assert.equal(accountLanding(judge,route),route);
 }
 for(const route of [
  'https://other.invalid'+work,'//other.invalid'+work,'/'+work,
  work+'?next=/admin',work+'#also',work+'/edit',work+'%2fother',work+'\n',
  '/usd-pro/a%2Fb/works/project-1','/usd-pro/a.b/works/project-1','/usd-pro/a\\b/works/project-1',
  '/usd-pro/../works/project-1','/usd-pro/a/works/project-9','/usd-pro/a/works/not-a-known-work-id',
  '/usd-pro/a/works/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaag','/usd-pro/a/works/project-0',
  '/usd-pro/'+('a'.repeat(129))+'/works/project-1','/partners/a/works/project-1',
 ]){
  assert.equal(accountLanding(participant,route),'/participant',route);
 }
});

test('staff landing never advertises dead configuration/car/team-only sections',()=>{
 const staff=permissions=>({...judge,customRole:{...judge.customRole,permissions}});
 for(const permissions of [{configurations:['view']},{cars:['*']},{teams:['*']}]){
  const user=staff(permissions);
  assert.equal(hasAdminPanelAccess(user),false);
  assert.equal(accountLanding(user,'/admin',true),'/participant');
 }
 const staffWithResult=staff({results:['view'],teams:['*'],cars:['view']});
 assert.equal(hasAdminPanelAccess(staffWithResult),true);
 assert.equal(accountLanding(staffWithResult,'/admin/teams'),'/admin/results');
 assert.equal(accountLanding(staffWithResult,'/admin/cars'),'/admin/results');
 assert.equal(accountLanding(staffWithResult,'/admin/cars/configurations?carId=x'),'/admin/results');
 assert.equal(accountLanding(admin,'/admin/teams'),'/admin/teams');
});


test('Wiki sign-in returns to canonical local composer or discussion, never arbitrary query',()=>{
 const write='/wiki?view=write',forum='/wiki?view=forum',id='02ac70f8-8846-4564-9ed0-9f737704d1a1';
 for(const path of [write,write+'&new=1',write+'&article='+id,forum,forum+'&new=1',forum+'&new=1&category=subwoofers',forum+'&thread='+id])
  {assert.equal(accountLanding(participant,path),path);assert.equal(accountLanding(participant,path.replace('/wiki?','/news?feed=wiki&')),path);}
 for(const path of [write+'&next=/admin',write+'&article=bad',write+'\n',forum+'&thread='+id+'#fragment',forum+'&new=1&category=//foreign.invalid',forum+'&new=1&other=1'])
  assert.equal(accountLanding(participant,path),'/participant');
});
