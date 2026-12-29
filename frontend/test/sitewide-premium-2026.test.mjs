import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL(path,import.meta.url),'utf8');

test('all three USD surfaces share the 2026 design system without turning admin dark',async()=>{
 const [entry,css,admin,publicCss,member]=await Promise.all([
  Promise.all([read('../src/main.tsx'),read('../src/StaffPortal.tsx')]).then(parts=>parts.join('\n')),Promise.all(['sitewide-premium-2026.css','admin/staff-components.css','public/account-forms.css'].map(file=>read('../src/'+file))).then(parts=>parts.join('\n')),
  read('../src/admin/admin-shell-layout.css'),read('../src/public/premium-public.css'),
  read('../src/participant/member-experience.css')]);
 const imports=[...entry.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map(match=>match[1]);
 assert.deepEqual(imports.filter(path=>path.includes('sitewide')).slice(-2),['./sitewide-finish.css','./sitewide-premium-2026.css']);
 assert.deepEqual(imports.slice(-6),['./participant/mobile-polish.css','./participant/profile-settings-spacing.css','./participant/interface-refresh.css','./catalog.css','./admin/staff-components.css','./admin/admin-shell-layout.css']);
 assert.match(css,/--usd-brand:#ed2638/);
 assert.match(css,/--usd-brand-soft:rgba\(237,38,56,\.14\)/);
 for(const selector of ['.usd-live','.usd-member','.app-shell','.public-page-heading','.u-cinema-hero','.public-stage-card','.public-result-card','.public-record-card','.p-car-card','.registration-card','.configuration-editor-page','.participant-portal-main']){
  assert.ok(css.includes(selector),'new sitewide finish misses '+selector);
 }
 assert.match(css,/\.usd-live\s*\{[\s\S]*?background:var\(--usd-background\)!important;/);
 assert.match(css,/\.usd-member\s*\{[\s\S]*?background:radial-gradient\(/);
 assert.match(admin,/body \.app-shell > \.main/);
 assert.match(admin,/color-scheme:light/);
 assert.match(css,/\.login-page\.usd-auth/,'login and account recovery must use Dark Velocity');
 assert.match(css,/\.usd-member\.profile-match-page/,'first-login page must be dark');
 assert.match(css,/background:#121a23!important/,'no white auth inputs');
 for(const selector of ['.resource-editor-page','.notification-overview','.data-table'])assert.ok(admin.includes(selector),'admin design owns '+selector);
 const dockStyles=await read('../src/premium-ui.css');
 assert.match(dockStyles,/\[data-usd-island\]::before\{[^}]*background:var\(--usd-mobile-frost\)/,'portaled iOS dock must use the first-paint glass color');
 assert.match(admin,/body \.app-shell > \.main/);
 assert.match(publicCss,/\.usd-live\{/);
 assert.match(member,/body \.usd-member/);
});

test('public heading and shell remain visible while updating content',async()=>{
 const [page,css]=await Promise.all([read('../src/PublicSite.tsx'),read('../src/sitewide-premium-2026.css')]);
 assert.match(page,/className="public-page-heading"/);
 assert.doesNotMatch(page,/className="public-page-kicker"|USD · ОФИЦИАЛЬНЫЙ САЙТ/);
 assert.match(page,/PublicReadError/);
 assert.doesNotMatch(page,/showHomeSplash/);
 assert.doesNotMatch(css,/@keyframes usd-home-entrance/);
});

test('LIVE and record carousels animate panels with swipe and keyboard accessibility',async()=>{
 const [component,css]=await Promise.all([read('../src/public/HomeScoreboards.tsx'),read('../src/public/home-results.css')]);
 assert.match(component,/className="usd-carousel-viewport"/);
 assert.match(component,/className="usd-carousel-track"/);
 assert.match(component,/className="usd-record-viewport"/);
 assert.match(component,/className="usd-record-track"/);
 assert.match(component,/transform:`translate3d\(-\$\{index%groups\.length\*100\}%,0,0\)`/);
 assert.match(component,/transform:`translate3d\(-\$\{current\*100\}%,0,0\)`/);
 assert.match(component,/aria-hidden=\{g\.key!==group\.key\} inert=\{g\.key!==group\.key\}/);
 assert.match(component,/aria-hidden=\{slide!==current\} inert=\{slide!==current\}/);
 assert.match(component,/useCarouselSwipe/);
 assert.match(component,/onPointerUp/);
 assert.match(component,/onKeyDown=\{event=>/);
 assert.doesNotMatch(component,/aria-label="Следующий класс"|aria-label="Следующие рекорды"/);
 assert.match(component,/aria-label="Следующий слайд"/,'single-pointer controls work without dragging');
 assert.doesNotMatch(component,/className="usd-live-class-entries" key=\{group\.key\}/,'do not remount class result list on every rotation');
 assert.match(css,/\.usd-carousel-track,[\s\S]*?\.usd-record-track/);
 assert.match(css,/transition:transform \.7s cubic-bezier/);
 assert.match(css,/flex:0 0 100%/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
 assert.match(css,/transition:none!important/);
});

test('mobile layout avoids blank rail, forced white member inputs and iOS zoom',async()=>{
 const [css,admin]=await Promise.all([read('../src/sitewide-premium-2026.css'),read('../src/admin/admin-shell-layout.css')]);
 assert.match(css,/@media\(max-width:800px\)/);
 assert.match(css,/@media\(max-width:480px\)/);
 assert.match(css,/font-size:16px!important/);
 assert.match(css,/\.usd-member :is\(input:not\(\[type=checkbox\]/);
 assert.match(css,/background:#0d151d!important/);
 assert.match(admin,/color-scheme:light/);
 assert.match(admin,/scrollbar-color:#babdc5 transparent/);
 assert.match(admin,/@media \(max-width: 800px\)/);
 assert.doesNotMatch(css,/body\s+\.usd-live\s+\.main\s+\.content/,'admin styling must not leak into public');
});

test('public and member gallery have a single graphite surface contract without repainting admin',async()=>{
 const [css,legacy,member,admin]=await Promise.all([
  Promise.all([read('../src/sitewide-premium-2026.css'),read('../src/admin/staff-components.css')]).then(parts=>parts.join('\n')),read('../src/public/premium-public.css'),
  read('../src/participant/member-experience.css'),read('../src/admin/admin-shell-layout.css'),
 ]);
 for(const selector of ['.p-profile-banner','.p-car-banner','.p-system','.p-history-row',
  '.p-document-intro','.p-contact-story','.p-about-hero','.p-partner-card',
  '.member-race-card','.member-pass-card','.member-garage-panel','.member-results-panel',
  '.member-vehicle-surface','.member-readiness']){
  assert.ok(css.includes(selector),'graphite material not assigned to '+selector);
 }
 assert.match(css,/--usd-panel-surface:#171f2a/);
 assert.match(css,/--usd-member-panel:#19232e/);
 assert.match(css,/body \.participant-portal\.usd-member\s*\{/);
 assert.match(css,/object-fit:cover/);
 assert.doesNotMatch(legacy,/\.usd-live\{[^\n]*background:#05090b!important/);
 assert.doesNotMatch(member,/body \.participant-portal\.usd-member\{[^\n]*background:#080b0f!important/);
 assert.match(admin,/--usd-admin-paper:#ffffff/);
});
