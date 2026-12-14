import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('admin can switch calculators on, reload, and switch them off without touching Market',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url));
 const scratch=await mkdtemp(path.join(base,'.feature-controls-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/site-settings?section=featureControls'});
 const globalKeys=['window','document','IS_REACT_ACT_ENVIRONMENT','__usdFeatureSettings','__usdFeatureWrites'];
 const old=Object.fromEntries(globalKeys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 Object.assign(globalThis,{
  window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,
  __usdFeatureSettings:{branding:{},homepage:{},navigation:{items:[]},featureControls:{communityFollows:false,audioTools:false,publicEquipment:false,marketPilot:false}},
  __usdFeatureWrites:[],
 });
 try{
  const outfile=path.join(scratch,'controls.mjs');
  await build({
   stdin:{resolveDir:base,loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {act} from 'react';
    import SiteSettingsPage from '../src/admin/SiteSettingsPage.tsx';
    export async function render(){
     const root=createRoot(document.getElementById('root'));
     await act(async()=>root.render(<SiteSettingsPage PageFrame={({children,action})=><main>{action}{children}</main>}
        PanelTitle={({title})=><h2>{title}</h2>} LoadingPage={()=>null} ErrorPanel={({message})=><p>{message}</p>}
        cacheBrandLogo={()=>{}} humanize={value=>value} routePath="/admin/site-settings?section=featureControls" go={()=>{}}/>));
     return async()=>act(async()=>root.unmount());
    }
    export async function click(element){await act(async()=>element.click());}`},
   bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},
   plugins:[{name:'mock-settings-api',setup(b){b.onLoad({filter:/[/\\]api\.ts$/},()=>({loader:'ts',contents:`
    export const apiGet=async()=>[];
    export const listData=value=>value;
    export const getMediaUrl=async()=>'';
    export const uploadSiteAsset=async()=>({});
    export const getSiteSettings=async()=>({settings:structuredClone(globalThis.__usdFeatureSettings)});
    export const updateSiteSettings=async data=>{
     globalThis.__usdFeatureWrites.push(data);
     Object.assign(globalThis.__usdFeatureSettings.featureControls,data.featureControls);
     return getSiteSettings();
    };`}));}}],
  });
  const {render,click}=await import(pathToFileURL(outfile).href);
  const checkbox=title=>[...document.querySelectorAll('label')].find(label=>label.textContent.startsWith(title)).querySelector('input');
  const saveButton=()=>[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Сохранить изменения'));
  let unmount=await render();
  assert.equal(checkbox('Калькуляторы').checked,false);
  assert.equal(checkbox('USD Market').checked,false);
  assert.equal(saveButton().disabled,true);
  await click(checkbox('Калькуляторы'));
  await click(saveButton());
  assert.deepEqual(globalThis.__usdFeatureWrites,[{featureControls:{audioTools:true}}]);
  assert.match(document.body.textContent,/Сохранено/);
  await unmount();
  unmount=await render();
  assert.equal(checkbox('Калькуляторы').checked,true);
  await click(checkbox('Калькуляторы'));
  await click(saveButton());
  assert.deepEqual(globalThis.__usdFeatureWrites.at(-1),{featureControls:{audioTools:false}});
  assert.equal(checkbox('USD Market').checked,false);
  await unmount();
 }finally{
  dom.window.close();
  for(const key of globalKeys)if(old[key])Object.defineProperty(globalThis,key,old[key]);else delete globalThis[key];
  await rm(scratch,{recursive:true,force:true});
 }
});
