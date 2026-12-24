import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../src/'+p,import.meta.url),'utf8');
test('member loading has its own layout for every tab and profile subsection',async()=>{
 const [skeleton,app]=await Promise.all([read('ui/PageSkeleton.tsx'),read('StaffPortal.tsx')]);
 for(const name of ['member-registrations','member-garage','member-team','member-personal','member-consents','member-security','member-sessions','member-notifications','configuration-list','configuration-history','calendar','scoreboard','records','stage-detail'])assert.ok(skeleton.includes("'"+name+"'"),name);
 assert.match(app,/portalInitialLoading[\s\S]+?<RouteBootSkeleton path=\{path\}/);
 assert.match(skeleton,/memberSkeletonLayout\(query.get\('tab'\)/);
 assert.match(await read('PublicSite.tsx'),/layout="calendar"/);
 assert.match(await read('PublicSite.tsx'),/layout="scoreboard"/);
});
test('registration skeleton and live filters share geometry and cards keep their own border',async()=>{
 const [skeleton,app,css]=await Promise.all([read('ui/PageSkeleton.tsx'),read('StaffPortal.tsx'),read('participant/mobile-polish.css')]);
 assert.match(skeleton,/member-registration-filters/);
 assert.match(app,/member-registration-filters/);
 assert.match(skeleton,/participant-registration-number-group/);
 assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/member-registration-section\{[^}]*border:0!important/);
 assert.match(css,/aria-pressed="true"/);
});
test('configuration loading follows the list and history geometry rather than a document',async()=>{
 const s=await read('admin/ConfigurationsPage.tsx');
 assert.match(s,/layout="configuration-list"/);
 assert.match(s,/layout="configuration-history"/);
});
