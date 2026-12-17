import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';

test('shop has its own document without sports redirects or install/offline metadata',async()=>{
 const source=await readFile(new URL('../market-shell.html',import.meta.url),'utf8');
 assert.match(source,/<title>USD Market<\/title>/);
 assert.match(source,/<meta name="robots" content="noindex, nofollow"/);
 assert.match(source,/<script type="module" src="\/src\/main.tsx"/);
 assert.doesNotMatch(source,/usd-legacy-redirect|usd-venue-config|manifest\.webmanifest|apple-mobile-web-app-capable/);
});
