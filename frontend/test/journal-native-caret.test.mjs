import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const path=fileURLToPath(new URL('../src/garage-journal/composer-caret.ts',import.meta.url));
const {outputFiles:[compiled]}=await build({entryPoints:[path],bundle:true,format:'esm',write:false});
const {followComposerEdits}=await import('data:text/javascript;base64,'+Buffer.from(compiled.text).toString('base64'));

test('a visual viewport pan during iOS typing keeps the insertion line out of the keyboard accessory bar',t=>{
 const dom=new JSDOM('<div id="canvas"><textarea></textarea><textarea></textarea></div>');
 const {window}=dom,{document}=window;
 const viewport=new window.EventTarget();
 Object.assign(viewport,{height:380,offsetTop:84,scale:1});
 Object.defineProperty(window,'visualViewport',{value:viewport});
 Object.defineProperty(window,'innerHeight',{value:680});
 Object.defineProperty(window.navigator,'maxTouchPoints',{value:5});
 window.matchMedia=()=>({matches:false});
 const queue=new Map();let frame=0,scroll=0;const moves=[];
 window.scrollBy=({top})=>{moves.push(top);scroll+=top};
 const g={window,document,navigator:window.navigator,getComputedStyle:window.getComputedStyle,
  HTMLTextAreaElement:window.HTMLTextAreaElement,HTMLInputElement:window.HTMLInputElement,
  requestAnimationFrame:cb=>{queue.set(++frame,cb);return frame},cancelAnimationFrame:id=>queue.delete(id)};
 const originals=new Map(Object.keys(g).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [k,v] of Object.entries(g))Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});
 const canvas=document.querySelector('#canvas');const [field,next]=canvas.querySelectorAll('textarea');
 field.getBoundingClientRect=()=>({top:276-scroll,bottom:309-scroll});
 next.getBoundingClientRect=()=>({top:435-scroll,bottom:474-scroll});
 const stop=followComposerEdits(canvas);
 t.after(()=>{stop();dom.window.close();for(const [k,d] of originals)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]});
 const flush=()=>{const cbs=[...queue.values()];queue.clear();for(const cb of cbs)cb()};
 field.focus();field.value='Кириллица';field.setSelectionRange(4,4);
 field.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType:'insertText',data:'а'}));flush();
 assert.deepEqual(moves,[],'the caret was visible before WebKit panned the visual viewport');
 viewport.offsetTop=20;viewport.dispatchEvent(new window.Event('scroll'));flush();
 assert.equal(moves.length,1,'VisualViewport scroll can move the lower edge without a resize or another keystroke');
 assert.ok(moves[0]>0);assert.equal(field.selectionStart,4);assert.equal(document.activeElement,field);
 window.dispatchEvent(new window.Event('touchmove'));viewport.offsetTop=0;viewport.dispatchEvent(new window.Event('scroll'));flush();
 assert.equal(moves.length,1,'manual panning is not overridden');
 next.focus();next.value='Строка';next.setSelectionRange(6,6);flush();
 assert.equal(moves.length,1,'ordinary focus does not arm edit tracking');
 next.dispatchEvent(new window.Event('usd:composer-edit',{bubbles:true}));flush();
 assert.equal(moves.length,2,'a structural edit follows the new focused paragraph');
 assert.equal(document.activeElement,next);assert.equal(next.selectionStart,6);
});
