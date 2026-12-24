import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {observeHeaderSize} from '../src/navigation/header-size.ts';

// Model browser delivery explicitly: the observer itself must only request a
// frame; changing ancestor layout there can leave the root observer undelivered.
function frames(view) {
 const pending=new Map();let sequence=0;
 view.requestAnimationFrame=callback=>{pending.set(++sequence,callback);return sequence};
 view.cancelAnimationFrame=id=>{pending.delete(id)};
 return {pending,flush(){const now=[...pending.values()];pending.clear();for(const callback of now)callback(0)}};
}

test('header reservation follows actual border-box height and cleans up on route change',()=>{
 const dom=new JSDOM('<div class="usd-live"><header></header></div>');
 const shell=dom.window.document.querySelector('div'),header=shell.querySelector('header');
 let height=67,notify,disconnected=false;
 const frame=frames(dom.window);
 header.getBoundingClientRect=()=>({height});
 class Observer{constructor(callback){notify=callback}observe(){}disconnect(){disconnected=true}}
 const previous=globalThis.ResizeObserver;
 globalThis.ResizeObserver=Observer;
 try{
  const stop=observeHeaderSize(header,'--usd-public-header-size');
  assert.equal(shell.style.getPropertyValue('--usd-public-header-size'),'67px');
  height=109.5;notify();notify();dom.window.dispatchEvent(new dom.window.Event('resize'));
  assert.equal(frame.pending.size,1,'resize and observer notifications coalesce into one frame');
  assert.equal(shell.style.getPropertyValue('--usd-public-header-size'),'67px','no layout change during observer delivery');
  frame.flush();
  assert.equal(shell.style.getPropertyValue('--usd-public-header-size'),'110px');
  const setProperty=shell.style.setProperty.bind(shell.style);let writes=0;
  shell.style.setProperty=(...args)=>{writes++;setProperty(...args)};
  notify();frame.flush();
  assert.equal(writes,0,'equal measurements should not invalidate layout');
  height=115;notify();
  assert.equal(frame.pending.size,1);
  stop();
  assert.equal(disconnected,true);
  assert.equal(frame.pending.size,0,'unmount cancels pending frame');
  frame.flush();
  assert.equal(shell.style.getPropertyValue('--usd-public-header-size'),'');
 }finally{globalThis.ResizeObserver=previous;dom.window.close()}
});

test('cabinet height includes safe-area padding and ignores hidden zero-height observations',()=>{
 const dom=new JSDOM('<div class="usd-member"><header></header></div>');
 const shell=dom.window.document.querySelector('div'),header=shell.querySelector('header');
 let height=119,notify;
 const frame=frames(dom.window);
 shell.style.setProperty('--usd-member-header-size','90px');
 header.getBoundingClientRect=()=>({height});
 const previous=globalThis.ResizeObserver;
 globalThis.ResizeObserver=class{constructor(callback){notify=callback}observe(){}disconnect(){}};
 try{
  const stop=observeHeaderSize(header,'--usd-member-header-size');
  assert.equal(shell.style.getPropertyValue('--usd-member-header-size'),'119px');
  height=0;notify();frame.flush();
  assert.equal(shell.style.getPropertyValue('--usd-member-header-size'),'119px');
  stop();
  assert.equal(shell.style.getPropertyValue('--usd-member-header-size'),'90px','restore the previous inline declaration');
 }finally{globalThis.ResizeObserver=previous;dom.window.close()}
});
