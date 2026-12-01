import test from 'node:test';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

import {sessionDeviceLabel} from '../src/participant/session-device.ts';
import assert from 'node:assert/strict';

test('session labels identify the device and browser without exposing the user agent',()=>{
  const cases=[
    ['Mozilla/5.0 (iPhone) AppleWebKit/605.1 CriOS/120.0 Mobile/15E148 Safari/604.1','Chrome на iPhone'],
    ['Mozilla/5.0 (iPad) AppleWebKit/605.1 Version/18.0 Mobile/15E148 Safari/604.1','Safari на iPad'],
    ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0','Edge на Windows'],
    ['Mozilla/5.0 (Linux; Android 13) Chrome/120.0 SamsungBrowser/23.0','Samsung Internet на Android'],
    ['unrecognized user agent','Неизвестное устройство'],
    [null,'Неизвестное устройство'],
  ];
  for(const [agent,label] of cases)assert.equal(sessionDeviceLabel(agent),label);
});

test('cabinet account settings protect password, email and session actions for participants and staff',async()=>{
  const base=path.dirname(fileURLToPath(import.meta.url));
  const scratch=await mkdtemp(path.join(base,'.account-security-'));
  const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/participant?tab=profile'});
  const values={window:dom.window,document:dom.window.document,location:dom.window.location,history:dom.window.history,
    localStorage:dom.window.localStorage,sessionStorage:dom.window.sessionStorage,HTMLElement:dom.window.HTMLElement,Image:dom.window.Image,
    addEventListener:dom.window.addEventListener.bind(dom.window),removeEventListener:dom.window.removeEventListener.bind(dom.window),
    requestAnimationFrame:fn=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout,IS_REACT_ACT_ENVIRONMENT:true,
    fetch:(...args)=>globalThis.__securityFetch(...args)};
  const previous=new Map(Object.keys(values).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  try{
    for(const [key,value]of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    dom.window.scrollTo=()=>{};
    const outfile=path.join(scratch,'workflow.mjs');
    await build({entryPoints:[path.join(base,'fixtures/account-security.tsx')],bundle:true,platform:'node',format:'esm',
      jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},define:{'import.meta.env':'{"VITE_API_URL":"https://candidate.invalid"}'}});
    const workflow=await import(pathToFileURL(outfile).href);
    await workflow.runAccountSecurity();
  }finally{
    dom.window.close();
    for(const [key,descriptor]of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}
    delete globalThis.__securityFetch;
    await rm(scratch,{recursive:true,force:true});
  }
});
