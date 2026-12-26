import test from 'node:test';
import assert from 'node:assert/strict';
import {adminRouteMatches,adminStageDetailId} from '../src/admin/admin-route-match.ts';

test('admin route matching respects segment boundaries and query strings',()=>{
 assert.ok(adminRouteMatches('/admin/cars?view=1','/admin/cars'));
 assert.ok(adminRouteMatches('/admin/cars/new','/admin/cars'));
 assert.ok(adminRouteMatches('/admin/cars/','/admin/cars'));
 assert.equal(adminRouteMatches('/admin/cars-experimental','/admin/cars'),false);
 assert.equal(adminRouteMatches('/admin/importers','/admin/import'),false);
});
test('stage detail distinguishes reserved paths, malformed encoding and valid IDs',()=>{
 assert.equal(adminStageDetailId('/admin/stages/stage1?tab=results'),'stage1');
 assert.equal(adminStageDetailId('/admin/stages/new'),null);
 assert.equal(adminStageDetailId('/admin/stages/%'),null);
 assert.equal(adminStageDetailId('/admin/stages/%2F'),null);
 assert.equal(adminStageDetailId('/admin/stages/a/b'),null);
 assert.equal(adminStageDetailId('/admin/stages/newcastle'),'newcastle');
});
