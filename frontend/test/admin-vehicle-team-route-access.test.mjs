import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('direct admin team and vehicle routes mirror existing API restrictions',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.admin-vehicle-team-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin'}),originals=new Map();
 let requested=[];
 try{
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,history:dom.window.history,location:dom.window.location,localStorage:dom.window.localStorage,sessionStorage:dom.window.sessionStorage,requestAnimationFrame:fn=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout,IS_REACT_ACT_ENVIRONMENT:true,__vehicleRoleGet:async endpoint=>{
   requested.push(endpoint);
   if(endpoint==='/cars')return [{id:'car1',brand:'Lada',model:'2107',configurations:[]}];
   if(endpoint==='/cars/car1/configurations')return [{id:'cfg1',carId:'car1',name:'Система',currentVersion:1,versions:[]}];
   return [];
  }})){
   originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  dom.window.scrollTo=()=>{};
  const apiSource=await readFile(path.join(base,'../src/api.ts'),'utf8');
  const names=[...apiSource.matchAll(/export (?:async )?function (\w+)/g)].map(match=>match[1]);
  const mockApi=names.map(name=>'export const '+name+'='+({apiGet:'async endpoint=>globalThis.__vehicleRoleGet(endpoint)',listData:'value=>Array.isArray(value)?value:[]'}[name]??'async()=>({})')+';').join('\n');
  const outfile=path.join(scratch,'routes.mjs');
  await build({entryPoints:[path.join(base,'../src/admin/AdminRoutes.tsx')],bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},plugins:[{name:'mock-role-api',setup(b){
   b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:mockApi}));
  }}]});
  const {default:AdminRoutes}=await import(pathToFileURL(outfile).href);
  const React=await import('react'),{createRoot}=await import('react-dom/client');
  const h=React.createElement,root=createRoot(document.getElementById('root'));
  const staff=permissions=>({id:'staff',role:'PARTICIPANT',customRoleId:'role',customRole:{permissions}});
  const render=async(path,user)=>{
   requested=[];history.replaceState({},'',path);
   await React.act(async()=>root.render(h(AdminRoutes,{path,user,go:()=>{},PageFrame:({title,children})=>h('main',null,h('h1',null,title),children),LoadingPage:()=>null,ErrorPanel:()=>null,Empty:()=>null,displayCarName:c=>c.brand+' '+c.model})));
  };
  try{
   for(const [url,permission,message] of [
    ['/admin/teams',{teams:['*']},/только ADMIN/],
    ['/admin/cars',{cars:['view']},/просмотра участников и автомобилей/],
    ['/admin/cars/configurations?carId=car1',{configurations:['view']},/просмотра участников, автомобилей и конфигураций/],
    ['/admin/cars/configurations?carId=car1',{participants:['view'],cars:['view']},/просмотра участников, автомобилей и конфигураций/],
    ['/admin/cars/edit?carId=car1',{participants:['*'],cars:['*']},/только ADMIN/],
    ['/admin/cars?visibility=hidden',{participants:['view'],cars:['view']},/только ADMIN/]
   ]){
    await render(url,staff({results:['view'],...permission}));
    assert.match(document.querySelector('[role=alert]').textContent,message,url);
    assert.deepEqual(requested,[],url+' must not make forbidden API calls');
   }
   await render('/admin/cars/configurations?carId=car1',staff({participants:['view'],cars:['view'],configurations:['view','create','update']}));
   assert.ok(requested.includes('/cars')&&requested.includes('/cars/car1/configurations'));
   assert.match(document.body.textContent,/Система/);
   assert.doesNotMatch(document.body.textContent,/Редактировать|Новая версия|Создать конфигурацию/,'staff may inspect others’ equipment, not edit it');
   await render('/admin/cars/configurations?carId=car1',{id:'admin',role:'ADMIN'});
   assert.match(document.body.textContent,/Редактировать/);
   assert.match(document.body.textContent,/Новая версия/);
  }finally{await React.act(async()=>root.unmount())}
 }finally{
  dom.window.close();
  for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}
  await rm(scratch,{recursive:true,force:true});
 }
});
