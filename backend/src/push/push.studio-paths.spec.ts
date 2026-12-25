import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {safePushPath} from './push-endpoint';
import {studioAdminPath,studioAcceptedPath,studioDeclinedPath} from './studio-push-events';

test('approved studio links from notifications stay internal; no public announcement allowlist expansion',()=>{
 const source=readFileSync(resolve(process.cwd(),'../frontend/public/usd-push-sw.js'),'utf8');
 const listeners:Record<string,(e:any)=>unknown>={};const origin='https://fixture.invalid';
 const windows:string[]=[];
 const scope={URL,self:{location:{origin},addEventListener:(type:string,fn:(e:any)=>unknown)=>{listeners[type]=fn;},clients:{
  matchAll:async()=>[],openWindow:async(url:string)=>{windows.push(url);}
 }}};
 runInNewContext(source,scope);
 for(const path of [studioAdminPath,studioAcceptedPath,studioDeclinedPath]){
  expect(runInNewContext('appPath('+JSON.stringify(path)+')',scope)).toBe(path);
  expect(()=>safePushPath(path)).toThrow();
 }
 for(const invalid of ['//fixture.invalid/admin/partners?section=usd-pro','/admin/partners?section=usd-pro&next=//evil.test',
  '/admin/partners?section=usd-pro#other','/usd-pro?view=studios&cabinet=1&uid=someone','https://fixture.invalid'+studioAcceptedPath])
  expect(runInNewContext('appPath('+JSON.stringify(invalid)+')',scope)).toBe('/');
 return (async()=>{
  for(const path of [studioAdminPath,studioAcceptedPath,studioDeclinedPath]){
   let task:Promise<unknown>=Promise.resolve();
   listeners.notificationclick({notification:{close:()=>{},data:{path}},waitUntil:(p:Promise<unknown>)=>{task=p;}});
   await task;expect(windows.pop()).toBe(origin+path);
  }
 })();
});
