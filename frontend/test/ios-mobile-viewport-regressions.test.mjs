import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=p=>readFile(new URL(p,import.meta.url),'utf8');

test('mobile public dock remains bottom-fixed instead of using 100dvh top coordinates',async()=>{
 const css=await source('../src/public/premium-public.css');
 assert.match(css,/body>\.u-mobile-dock\{[^}]*position:fixed;inset:auto[^}]*?max\(5px,calc\(env\(safe-area-inset-bottom/);
 assert.doesNotMatch(css,/top:calc\(100dvh - 66px/);
});

test('mobile member navigation leaves the scrolling page and is anchored to the viewport',async()=>{
 const [nav,css]=await Promise.all([source('../src/participant/ParticipantNavigation.tsx'),source('../src/public/premium-member.css')]);
 assert.match(nav,/createPortal/);
 assert.match(nav,/document\.body/);
 assert.match(css,/body\s*>\s*\.participant-dock-viewport\s*>\s*\.participant-tabs/);
 assert.match(css,/bottom:var\(--usd-member-dock-inset\)!important/);
});

test('member header covers the iPhone safe area and page reserves its height',async()=>{
 const css=await source('../src/public/premium-member.css');
 assert.match(css,/position:fixed!important/);
 assert.match(css,/safe-area-inset-top/);
 assert.match(css,/padding-top:var\(--usd-member-header-size,calc\(72px \+ env\(safe-area-inset-top/);
});

test('standalone member dock has its own full-height viewport instead of depending on short-page svh',async()=>{
 const [nav,css]=await Promise.all([source('../src/participant/ParticipantNavigation.tsx'),source('../src/public/premium-member.css')]);
 assert.match(nav,/className="participant-dock-viewport"/);
 assert.match(css,/@media[^{}]*\(display-mode:standalone\)[\s\S]*?height:100vh/);
});

test('iPhone keyboard focus suppresses both fixed cabinet bars without moving the content',async()=>{
 const [css,controller,focus]=await Promise.all([
  source('../src/public/premium-member.css'),source('../src/participant/member-soft-keyboard.ts'),source('../src/participant/use-member-focus-visibility.ts')
 ]);
 assert.match(css,/@media\(max-width:760px\)[\s\S]*?body\[data-member-soft-keyboard\] \.participant-portal-header/);
 assert.match(css,/body\[data-member-soft-keyboard\] > \.participant-dock-viewport > \.participant-tabs/);
 assert.doesNotMatch(css,/body:has\(\.participant-portal\.usd-member[^\n]*:focus\) > \.participant-dock-viewport > \.participant-tabs/,'text focus alone must not hide the dock');
 assert.match(css,/visibility:hidden!important/);
 assert.match(css,/pointer-events:none!important/);
 assert.match(css,/transition:none!important/);
 assert.match(controller,/viewport\?\.addEventListener\('resize',sync\)/);
 assert.match(focus,/observeMemberSoftKeyboard\(/);
});
