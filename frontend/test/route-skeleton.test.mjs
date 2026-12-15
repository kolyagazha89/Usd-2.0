import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=p=>readFile(new URL('../src/'+p,import.meta.url),'utf8');

test('the public shell has no blocking splash and protected routes use a route skeleton',async()=>{
 const app=await source('App.tsx');
 assert.doesNotMatch(app,/<Splash\b/);
 assert.match(app,/<RouteBootSkeleton path=\{path\}/);
 assert.match(app,/fallback=\{<RouteBootSkeleton path=\{path\}/);
 assert.doesNotMatch(app,/fallback=\{<RouteBootSkeleton path=\{location/);
});
test('public calendar, results, records, detail, legal and community use content-specific skeletons',async()=>{
 const [app,community,teams,document]=await Promise.all(['PublicSite.tsx','public/PublicCommunity.tsx','public/PublicTeamsPage.tsx','public/PublicDocumentReader.tsx'].map(source));
 for(const layout of ['calendar','scoreboard','stage-detail','records','document'])assert.ok(app.includes('layout="'+layout+'"'),layout);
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
 const app=await source('StaffPortal.tsx');
 assert.match(app,/portalLoadedFor!==user\.participantId/);
 assert.match(app,/if\(portalInitialLoading[^\n]*\n\s*return <RouteBootSkeleton path=\{path\} navigation=\{<ParticipantNavigation/);
 assert.match(app,/<MemberDashboard\b/);
});
