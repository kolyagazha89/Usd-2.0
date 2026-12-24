import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderMarketShell} from '../scripts/generate-market-shell.mjs';

const template=await readFile(new URL('../market-shell.html',import.meta.url),'utf8');
const moduleTag='<script type="module" crossorigin src="/assets/index-Build_1.js"></script>';
const css='<link rel="stylesheet" crossorigin href="/assets/index-Build_1.css">';
const preload='<link rel="modulepreload" crossorigin href="/assets/shared-Build_1.js">';

test('shop has its own document and reuses only compiled sports assets',()=>{
 const html=renderMarketShell(template,`<title>USD Sport</title><script src="/usd-legacy-redirect.js"></script><script src="/usd-venue-config.js"></script><link rel="manifest" href="/manifest.webmanifest">${moduleTag}${preload}${css}`);
 assert.match(html,/<title>USD Market<\/title>/);
 assert.match(html,/<meta name="robots" content="noindex, nofollow"/);
 for(const asset of [moduleTag,css,preload])assert.ok(html.includes(asset));
 assert.doesNotMatch(html,/usd-legacy-redirect|usd-venue-config|manifest\.webmanifest|apple-mobile-web-app-capable|USD Sport|usd-market-entry-assets/);
});

test('shop build rejects incomplete or ambiguous compiled entry assets',()=>{
 assert.throws(()=>renderMarketShell(template,moduleTag));
 assert.throws(()=>renderMarketShell(template,moduleTag+moduleTag+css));
 assert.throws(()=>renderMarketShell('<html></html>',moduleTag+css));
});
