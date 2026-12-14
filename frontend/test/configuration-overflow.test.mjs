import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
test('configuration text flex children can shrink and wrap, without clipping the page',()=>{
 const css=read('styles.css'), staff=read('admin/staff-components.css');
 assert.match(css,/\.config-card-main\s*>\s*div:last-child\s*\{[^}]*min-width:\s*0/);
 assert.match(css,/\.config-card-main h3\s*\{[^}]*overflow-wrap:\s*anywhere/);
 assert.match(staff,/\.config-details-hero\s*>\s*div:last-child\s*\{[^}]*min-width:\s*0[^}]*overflow-wrap:\s*anywhere/);
 assert.doesNotMatch(staff,/\.configurations-page\s*\{[^}]*overflow-x:\s*hidden/);
});
test('editor and history columns accept smaller tracks than one long catalogue label',()=>{
 const css=read('admin/staff-components.css');
 assert.match(css,/\.config-basic-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,1fr\) minmax\(0,1\.4fr\)/);
 assert.match(css,/\.config-detail-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.config-basic-grid,\.config-detail-grid\{grid-template-columns:minmax\(0,1fr\)\}/);
 assert.match(css,/\.config-detail-grid \.detail-block strong\{[^}]*white-space:pre-wrap[^}]*overflow-wrap:anywhere/);
});
