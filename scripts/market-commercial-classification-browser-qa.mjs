// Real admin product workspace, isolated HTTP contract. No production/provider requests.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const frontend=resolve('frontend'),tool=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {build}=createRequire(join(frontend,'package.json'))('esbuild');
const engine=process.env.USD_BROWSER_ENGINE??'chromium',out=process.env.USD_QA_ARTIFACTS&&resolve(process.env.USD_QA_ARTIFACTS);
if(out)await mkdir(out,{recursive:true});
const temp=await mkdtemp(join(tmpdir(),'usd-classification-ui-'));
const id='sku-fixture',code='USD-001-M',product={id:'product-fixture',title:'Крепление USD Motorsport',description:'Изолированный образец',category:'ACCESSORIES',isActive:true,variants:[{id,code,variant:'Чёрный · M',color:'Чёрный',size:'M',barcode:null,priceMinor:180000,isActive:true,inventory:[]}]};
const base='/market/admin/stock/skus/'+id+'/classification';
let calls=[],mark=null,fiscal=null,firstRequest=null,drop=true,policyAvailable=true;
const json=(res,data,status=200)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'private, no-store'}).end(JSON.stringify(data));
const snapshot=()=>({skuId:id,policyAvailable,marking:{state:mark?.decision??'MISSING',latest:mark},fiscal:{state:!policyAvailable?'POLICY_UNAVAILABLE':fiscal?'APPROVED':'MISSING',latest:fiscal},commercialState:mark?.decision==='REQUIRED'?'MARKED_SALE_UNAVAILABLE':mark&&fiscal?'DOCUMENTS_READY':'DOCUMENTS_MISSING'});
const server=createServer(async(req,res)=>{try{
 const p=new URL(req.url,'http://127.0.0.1').pathname;
 if(p==='/fixture.js'||p==='/fixture.css')return res.writeHead(200,{'Content-Type':p.endsWith('.js')?'application/javascript':'text/css'}).end(await readFile(join(temp,p.slice(1))));
 if(p==='/admin/market')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
 if(p==='/favicon.ico')return res.writeHead(204).end();
 if(p==='/auth/refresh')return json(res,{user:{id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid',emailVerifiedAt:new Date().toISOString()},accessToken:'fixture-token'});
 if(p==='/market/status')return json(res,{enabled:true,stockOperations:true,sandbox:false,storefrontOpen:false});
 if(p==='/market/admin/commercial/orders/access')return json(res,{available:true});
 if(p==='/market/admin/commercial/readiness')return json(res,{merchantConfigured:false,deliveryConfigured:false,fulfillmentConfigured:true,externalRefundLedgerState:'LEDGER_NOT_ACCEPTED',acceptedContract:false,storefrontOpen:false,externalVerified:false});
 if(p==='/market/admin')return json(res,{products:[product],points:[],hasMore:false});
 if(p===base&&req.method==='GET'){calls.push('GET');return json(res,snapshot());}
 const body=JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString()||'{}');
 if(p===base+'/marking'&&req.method==='POST'){
  assert.match(body.requestKey,/^[a-f0-9-]{36}$/);assert.deepEqual({...body,requestKey:undefined},{expectedRevision:0,decision:'NOT_REQUIRED',tnVed:'9999999999',evidenceRef:'Документ QA 01',requestKey:undefined});calls.push('MARK');
  if(firstRequest)assert.equal(body.requestKey,firstRequest);else firstRequest=body.requestKey;
  mark??={id:'mark-1',revision:1,decision:body.decision,tnVed:body.tnVed,okpd2:null,gtin:null,evidenceRef:body.evidenceRef,createdAt:new Date().toISOString()};
  if(drop){drop=false;return json(res,{message:'Ответ не получен'},503);}return json(res,{id:mark.id,skuId:id,revision:1,decision:mark.decision});
 }
 if(p===base+'/fiscal'&&req.method==='POST'){calls.push('VAT');assert.deepEqual({...body,requestKey:undefined},{expectedRevision:0,expectedMarkingApprovalId:'mark-1',vatCode:11,evidenceRef:'Документ QA 02',requestKey:undefined});fiscal={id:'fiscal-1',revision:1,vatCode:11,markingApprovalId:'mark-1',evidenceRef:body.evidenceRef,createdAt:new Date().toISOString()};return json(res,{id:fiscal.id,skuId:id,revision:1,vatCode:11});}
 return json(res,{message:'Unexpected '+p},404);
 }catch(error){console.error(error);return json(res,{message:'Fixture assertion failed'},500);}});
await new Promise(ready=>server.listen(0,'127.0.0.1',ready));const origin='http://127.0.0.1:'+server.address().port;
await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import './src/styles.css';import AdminMarket from './src/market/AdminMarket';import {refresh} from './src/api';await refresh();const PageFrame=({children,title}:any)=><main style={{maxWidth:'1280px',margin:'auto',padding:'12px'}}><h1>{title}</h1>{children}</main>;createRoot(document.getElementById('root')!).render(<AdminMarket PageFrame={PageFrame} operatorId="fixture-admin" routePath="/admin/market" go={()=>{}}/>);`,resolveDir:frontend,sourcefile:'classification-fixture.tsx',loader:'tsx'},bundle:true,format:'esm',target:'es2022',jsx:'automatic',outfile:join(temp,'fixture.js'),define:{'import.meta.env':JSON.stringify({VITE_API_URL:origin})},logLevel:'warning'});
const browser=await tool('playwright')[engine].launch(getBrowserLaunchOptions());
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){
 calls=[];mark=null;fiscal=null;firstRequest=null;drop=true;policyAvailable=true;
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});try{const page=await ctx.newPage();await page.goto(origin+'/admin/market');await page.getByText('Готовность к продаже',{exact:true}).click();await page.locator('.usd-market-readiness').getByText('Витрина закрыта',{exact:true}).waitFor();assert.equal(await page.locator('.usd-market-readiness').getByText('Не готово',{exact:true}).count(),4);await page.locator('.usd-market-readiness').getByText('Не принят локальный учёт подтверждённого возврата.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===window.innerWidth),true);if(out&&[390,1440].includes(width))await page.screenshot({path:join(out,`readiness-${engine}-${width}.png`),fullPage:true});await page.getByText('Готовность к продаже',{exact:true}).click();await page.getByRole('button',{name:'Открыть товар: '+product.title}).click();
 const d=page.locator('.usd-market-classification');await d.waitFor();assert.deepEqual(calls,[]);await d.getByText('Документы для продажи',{exact:true}).click();await d.getByText('1. Маркировка').waitFor();
 assert.ok(await d.getByRole('button',{name:'Заполнить',exact:true}).nth(1).isDisabled());await d.getByRole('button',{name:'Заполнить',exact:true}).first().click();await d.getByLabel('Маркировка',{exact:true}).selectOption('NOT_REQUIRED');await d.getByLabel('Код ТН ВЭД').fill('9999999999');await d.getByLabel('Документ или заключение').fill('Документ QA 01');
 const noOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth===window.innerWidth);assert.equal(await noOverflow(),true);if(out&&[390,1440].includes(width))await page.screenshot({path:join(out,`classification-${engine}-${width}-form.png`),fullPage:true});
 await d.getByRole('button',{name:'Подтвердить маркировку'}).click();await d.getByRole('alert').getByText('Ответ не получен').waitFor();await d.getByRole('button',{name:'Подтвердить маркировку'}).click();await d.getByText('Не требуется · 9999999999').waitFor();assert.equal(calls.filter(x=>x==='MARK').length,2);
 await d.getByRole('button',{name:'Заполнить',exact:true}).click();await d.getByLabel('Ставка НДС').selectOption('11');await d.getByLabel('Документ или заключение').fill('Документ QA 02');await d.getByRole('button',{name:'Сохранить ставку НДС'}).click();await d.getByText('Подтверждён · 22%').waitFor();await d.getByText('Документы в порядке.',{exact:false}).waitFor();assert.deepEqual(calls.filter(x=>x!=='GET'),['MARK','MARK','VAT']);assert.equal(await noOverflow(),true);
 if(out&&[390,1440].includes(width))await page.screenshot({path:join(out,`classification-${engine}-${width}-ready.png`),fullPage:true});
 policyAvailable=false;await d.getByRole('button',{name:'Обновить статус'}).click();await d.getByText('Не подключена кассовая политика',{exact:false}).waitFor();assert.ok(await d.getByRole('button',{name:'Заполнить',exact:true}).isDisabled());console.log(`${engine} ${width}: actual SKU workspace, document dependency, lost response same key, exact VAT, disconnected fiscal gate, no overflow`);
 }finally{await ctx.close();}}
}finally{await browser.close();await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true});}
