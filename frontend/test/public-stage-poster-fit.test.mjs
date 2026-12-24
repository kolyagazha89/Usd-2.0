import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('homepage next-stage poster preserves all of a portrait poster without cropping on desktop',async()=>{
 const css=await readFile(new URL('../src/sitewide-premium-2026.css',import.meta.url),'utf8');
 const rule=css.match(/body \.usd-live \.p-next-poster\s*\{([^}]+)\}/)?.[1]??'';
 assert.ok(rule,'homepage stage poster has scoped styling');
 assert.match(rule,/object-fit\s*:\s*contain\s*;/,'cover would crop the competition details and sponsor logos');
 const link = css.match(/\.u-event-mini:has\(> img\.p-next-poster\)\s*\{([^}]+)\}/)?.[1]??'';
 const image = css.match(/\.u-event-mini > img\.p-next-poster\s*\{([^}]+)\}/)?.[1]??'';
 assert.match(link,/padding\s*:\s*0/);
 assert.match(link,/background\s*:\s*none/);
 assert.match(image,/position\s*:\s*static/);
 assert.match(image,/height\s*:\s*auto/);
 assert.match(image,/width\s*:\s*auto/);
});

test('stage artwork keeps its natural aspect ratio and is bounded on desktop',async()=>{
 const css=await readFile(new URL('../src/public/premium-public.css',import.meta.url),'utf8');
 const mobileDefault=css.match(/\.public-stage-detail img\.public-stage-poster\s*\{([^}]+)\}/)?.[1]??'';
 assert.match(mobileDefault,/height:\s*auto\s*!important/);
 assert.match(mobileDefault,/max-height:\s*none\s*!important/);
 const desktop=css.slice(css.indexOf('@media (min-width:761px)'));
 assert.match(desktop,/\.public-stage-detail img\.public-stage-poster,\s*body \.usd-live \.public-stage-card\.usd-stage-card-approved img\.public-stage-list-poster\s*\{[^}]*max-width:\s*100%\s*!important[^}]*object-fit:\s*contain\s*!important/);
 assert.match(desktop,/\.public-stage-detail img\.public-stage-poster\s*\{[^}]*max-height:\s*calc\(100dvh - 160px\)/);
});

test('calendar cards preserve their complete portrait artwork on desktop',async()=>{
 const css=await readFile(new URL('../src/public/premium-public.css',import.meta.url),'utf8');
 const desktop=css.slice(css.indexOf('@media (min-width:761px)'));
 assert.match(desktop,/\.public-stage-card\.usd-stage-card-approved img\.public-stage-list-poster\s*\{[^}]*max-height:\s*min\(60dvh,620px\)/);
 const refresh=await readFile(new URL('../src/approved-public-refresh.css',import.meta.url),'utf8');
 const frame=refresh.match(/\.usd-stage-poster:has\(> img\.public-stage-list-poster\)\s*\{([^}]+)\}/)?.[1]??'';
 assert.match(frame,/align-self:\s*start/);
 assert.match(frame,/background:\s*none/);
 assert.match(frame,/border:\s*0/);
});
