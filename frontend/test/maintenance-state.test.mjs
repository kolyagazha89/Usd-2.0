import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');

test('planned maintenance is a distinct marker, never a generic 503 handler',()=>{
 const nginx=read('../nginx.conf');
 assert.match(nginx,/if \(-f \/run\/usd-public-maintenance\/active\)/);
 assert.match(nginx,/error_page 418 =503 \/usd\/maintenance\.html/);
 assert.doesNotMatch(nginx,/error_page 503[^;]*maintenance/);
 assert.match(nginx,/\/usd-maintenance-status "no-store"/);
 assert.match(nginx,/\/usd-maintenance-ready "no-store"/);
 assert.match(nginx,/\/usd\/maintenance\.html "no-store"/);
 assert.match(nginx,/add_header Retry-After \$usd_maintenance_retry always/);
 assert.match(nginx,/location = \/usd\/maintenance\.html \{ internal;/);
 assert.match(nginx,/proxy_pass_request_headers off/);
 assert.match(nginx,/proxy_hide_header Set-Cookie/);
});
test('online PWA and offline desk never cache a maintenance placeholder',()=>{
 const push=read('../public/usd-push-sw.js'), offline=read('../scripts/offline-worker.template.js'), generate=read('../scripts/generate-offline-worker.mjs');
 assert.doesNotMatch(push,/addEventListener\(['"]fetch['"]/);
 assert.match(offline,/if\(url\.pathname!==['"]\/offline-event['"]/);
 assert.match(offline,/if\(!STATIC\.has\(url\.pathname\)\)return/);
 assert.doesNotMatch(generate,/maintenance\.html|usd-maintenance-status|usd-maintenance-ready/);
 assert.match(read('../index.html'),/\/usd\/maintenance\.js/);
 assert.match(read('../market-shell.html'),/\/usd\/maintenance\.js/);
});
test('explicit status, readiness and draft-safe recovery are distinct gates',()=>{
 const js=read('../public/usd/maintenance.js');
 assert.match(js,/response\.status === 503 && flag === 'planned'/);
 assert.match(js,/response\.status === 204 && flag === 'idle'/);
 assert.match(js,/credentials:'omit', cache:'no-store', redirect:'error'/);
 assert.match(js,/ready\.status === 204 && await state\(\) === 'idle'/);
 assert.match(js,/if \(page\) \{ window\.location\.reload\(\); return; \}/);
 assert.doesNotMatch(js,/localStorage|sessionStorage|document\.cookie/);
 assert.match(js,/__USD_VENUE_MODE__ === true/);
});
