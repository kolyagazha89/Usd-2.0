import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read=path=>readFile(new URL(path,import.meta.url),'utf8');

test('mobile public navigation owns a full-screen click-dismissable scrim in the body',async()=>{
 const nav=await read('../src/navigation/PublicNavigation.tsx');
 assert.match(nav,/import \{createPortal\} from 'react-dom'/);
 assert.match(nav,/createPortal\(<button type="button" className="public-nav-scrim grouped-public-scrim"/);
 assert.match(nav,/nav\.current\?\.closest\('\.usd-live'\)\?\?document\.body/,'scrim and header share stacking context');
 assert.match(nav,/document\.body\.style\.overflow='hidden'/);
 assert.match(nav,/document\.body\.style\.overflow\s*=\s*previous/);
 assert.match(nav,/breakpoint\.addEventListener\('change',responsive\)/);
 assert.match(nav,/window\.matchMedia\('\(max-width:740px\)'\)/);
 assert.match(nav,/event\.key==='Escape'/);
 assert.match(nav,/event\.key!=='Tab'/);
 assert.match(nav,/toggle\.current\?\.focus\(\)/);
});

test('admin drawer restores background scroll after dismissal, route change or escape',async()=>{
 const shell=await read('../src/admin/AdminShell.tsx');
 assert.match(shell,/className="mobile-backdrop"/);
 assert.match(shell,/document\.body\.style\.overflow='hidden'/);
 assert.match(shell,/document\.body\.style\.overflow\s*=\s*previous/);
 // Keyboard, route and breakpoint transitions are exercised in admin-sidebar.test.mjs.
 assert.match(shell,/document\.addEventListener\('keydown',handleKey\)/);
 assert.match(shell,/document\.removeEventListener\('keydown',handleKey\)/);
 assert.match(shell,/window\.addEventListener\('resize',resize\)/);
 assert.match(shell,/window\.removeEventListener\('resize',resize\)/);
});

test('floating menus remain opaque; desktop public backdrop stays translucent and modal backdrops maintain layer order',async()=>{
 const [css,admin,grouped]=await Promise.all([read('../src/dark-velocity-sitewide.css'),read('../src/admin/admin-shell-layout.css'),read('../src/navigation/grouped-public-navigation.css')]);
 assert.match(grouped,/position:fixed;inset:0;z-index:105/);
 assert.match(grouped,/background:rgba\(3,7,13,\.77\)/);
 assert.match(grouped,/background:rgba\(3,7,13,\.30\)/);
 assert.match(grouped,/backdrop-filter:blur\(5px\)/);
 assert.match(grouped,/data-open=false\]\{visibility:hidden;opacity:0\}/);
 assert.match(grouped,/\.p-public-header\{position:sticky;isolation:isolate;z-index:110!important/);
 assert.match(grouped,/\.grouped-nav-panel\[data-open=true\]\{/);
 assert.match(grouped,/background:#141d28!important/);
 assert.match(admin,/body \.app-shell > \.mobile-backdrop\{/);
 assert.match(admin,/background:rgba\(13,15,20,\.74\)!important/);
 assert.match(css,/body \.modal-backdrop\{/);
 assert.match(css,/z-index:500!important/);
 assert.match(css,/background:rgba\(5,10,20,\.74\)!important/);
 assert.match(admin,/body \.app-shell \.modal-backdrop \.modal\{/);
 assert.match(admin,/background:#fff!important;color:#17202d!important/);
 assert.match(grouped,/prefers-reduced-transparency:reduce/);
 assert.match(grouped,/@media\(max-width:740px\)/);
});

test('real browser QA exercises both backdrops, scroll restoration and mobile navigation',async()=>{
 const qa=await read('../../scripts/candidate-browser-qa.mjs');
 assert.match(qa,/\.usd-live > \.public-nav-scrim/);
 assert.match(qa,/publicBackdrop\.click/);
 assert.match(qa,/adminBackdrop\.click/);
 assert.match(qa,/public backdrop dismisses menu/);
 assert.match(qa,/admin drawer restores page scroll/);
 assert.match(qa,/menuBackground/);
});
