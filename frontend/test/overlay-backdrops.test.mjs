import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read=path=>readFile(new URL(path,import.meta.url),'utf8');

test('mobile public navigation owns a full-screen click-dismissable scrim in the body',async()=>{
 const nav=await read('../src/navigation/PublicNavigation.tsx');
 assert.match(nav,/import \{createPortal\} from 'react-dom'/);
 assert.match(nav,/createPortal\(<button type="button" className="public-nav-scrim"/);
 assert.match(nav,/nav\.current\?\.closest\('\.usd-live'\)\?\?document\.body/,'scrim and header share stacking context');
 assert.match(nav,/document\.body\.style\.overflow='hidden'/);
 assert.match(nav,/document\.body\.style\.overflow\s*=\s*previous/);
 assert.match(nav,/window\.addEventListener\('resize',schedule\)/);
 assert.match(nav,/window\.removeEventListener\('resize',schedule\)/);
 assert.match(nav,/window\.innerWidth<=1100/);
 assert.match(nav,/required>host\.getBoundingClientRect\(\)\.width/,'desktop fit is measured rather than forced into a breakpoint');
 assert.match(nav,/!compact&&open\)\{setOpen\(false\)/,'resizing back to the inline layout dismisses the modal');
 const polish=await read('../src/navigation/public-navigation-polish.css');
 assert.match(polish,/public-nav-links\[data-open="true"\].*\) > \.u-mobile-dock/);
 assert.match(polish,/visibility: hidden !important/);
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

test('floating menus are opaque; public, admin and modal backdrops cover the screen with the correct layer order',async()=>{
 const [css,admin]=await Promise.all([read('../src/dark-velocity-sitewide.css'),read('../src/admin/admin-shell-layout.css')]);
 const scrim=css.slice(css.indexOf('body .public-nav-scrim{'));
 assert.ok(scrim.length>0,'public scrim CSS required');
 assert.match(scrim,/position:fixed;inset:0;z-index:105/);
 assert.match(scrim,/background:rgba\(3,7,13,\.77\)/);
 assert.match(scrim,/\.p-public-header\{position:sticky;z-index:110!important/);
 assert.match(scrim,/\.public-nav-links\[data-open="true"\]\{/);
 assert.match(scrim,/background:#121316!important/);
 assert.match(admin,/body \.app-shell > \.mobile-backdrop\{/);
 assert.match(admin,/background:rgba\(13,15,20,\.74\)!important/);
 assert.match(scrim,/body \.modal-backdrop\{/);
 assert.match(scrim,/z-index:500!important/);
 assert.match(scrim,/background:rgba\(5,10,20,\.74\)!important/);
 assert.match(admin,/body \.app-shell \.modal-backdrop \.modal\{/);
 assert.match(admin,/background:#fff!important;color:#17202d!important/);
 assert.match(scrim,/prefers-reduced-transparency:reduce/);
 assert.match(scrim,/@media\(max-width:480px\)/);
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
