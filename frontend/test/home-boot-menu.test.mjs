import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source=path=>readFile(new URL(path,import.meta.url),'utf8');

test('home stays navigable while individual data reads settle',async()=>{
 const page=await source('../src/PublicSite.tsx');
 assert.match(page, /<main id="public-content"[^>]+p-home-main/);
 assert.doesNotMatch(page, /showHomeSplash|home-boot-overlay|visibility:"hidden"/);
 assert.match(page, /usePublicResource<any>\('\/site-settings\/public\?view=compact'\)/);
});

test('mobile dropdown remains compact and scrim stays above content below header',async()=>{
 const [nav,css]=await Promise.all([
  source('../src/navigation/PublicNavigation.tsx'),
  source('../src/dark-velocity-sitewide.css'),
 ]);
 assert.match(nav,/nav\.current\?\.closest\('\.usd-live'\)\?\?document\.body/);
 assert.match(css,/width:min\(340px,calc\(100vw - 32px\)\)!important/);
 assert.match(css,/max-height:min\(70dvh,650px\)!important/);
 assert.match(css,/overflow-y:auto!important/);
 assert.match(css,/justify-content:flex-start!important/);
 assert.match(nav,/element.inert = true/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
});
