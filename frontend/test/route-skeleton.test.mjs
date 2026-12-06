import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=p=>readFile(new URL('../src/'+p,import.meta.url),'utf8');

test('only the home page uses the branded splash; protected routes use a route skeleton',async()=>{
 const app=await source('App.tsx');
 assert.equal((app.match(/<Splash\b/g)??[]).length,1);
 assert.match(app,/<Splash fixedLogo\/>/);
 assert.match(app,/<RouteBootSkeleton path=\{path\}/);
 assert.match(app,/fallback=\{<PageSkeleton/);
});
test('public calendar, results, records, detail, legal and community use content-specific skeletons',async()=>{
 const [app,community,teams,document]=await Promise.all(['App.tsx','public/PublicCommunity.tsx','public/PublicTeamsPage.tsx','public/PublicDocumentReader.tsx'].map(source));
 for(const layout of ['calendar','scoreboard','stage-detail','records','member-pass','registration-detail','document'])assert.ok(app.includes('layout="'+layout+'"'),layout);
 assert.match(community,/<PageSkeleton/);
 assert.match(teams,/<PageSkeleton/);
 assert.match(document,/<PageSkeleton layout="document"/);
});
test('skeleton geometry is decorative, responsive and respects reduced motion',async()=>{
 const [component,css,admin]=await Promise.all(['ui/PageSkeleton.tsx','ui/page-skeleton.css','admin/AdminPrimitives.tsx'].map(source));
 assert.match(component,/role="status"/);
 assert.match(component,/aria-hidden="true"/);
 assert.match(css,/prefers-reduced-motion:\s*reduce/);
 assert.match(css,/max-width:\s*600px/);
 assert.match(admin,/<PageSkeleton/);
});
test('member initial load does not show false empty registrations or editable blank profile',async()=>{
 const app=await source('App.tsx');
 assert.match(app,/portalLoadedFor!==user\.participantId/);
 assert.match(app,/portalInitialLoading\?<PageSkeleton/);
 assert.match(app,/<MemberDashboard\b/);
});
