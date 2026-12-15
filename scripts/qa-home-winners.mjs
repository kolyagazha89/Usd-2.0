// Run from the repository root against the built site, without a live API or user data.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const {chromium}=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const output=path.resolve('candidate-browser-qa/home-winners');
await mkdir(output,{recursive:true});
const dist=path.resolve('frontend/dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(dist+path.sep))throw Error();
  const data=await readFile(file);
  res.writeHead(200,{'Content-Type':types[path.extname(file)]??'application/octet-stream'});res.end(data);
 }catch{res.writeHead(404).end()}
});
const stage={id:'fixture',name:'Кубок USD',date:'2026-01-15T10:00:00Z',status:'COMPLETED',resultsPublishedAt:'2026-01-16T10:00:00Z'};
const rows=['SPL','SPL','SPL','BFSPL','BFSPL','BDW SPL'].map((direction,i)=>({
 id:'winner-'+i,place:1,unit:'DB',value:[165.3,160.2,156.8,130.44,127.6,126.8][i],
 participant:{id:'public-'+i,publicProfileAvailable:i===0,
  lastName:['Иванов','Александров-Заречный','Петров','Смирнов','Новиков','Крылов'][i],
  firstName:['Артём','Константин','Роман','Александр','Сергей','Михаил'][i],middleName:i===1?'Александрович':''},
 registration:{participantNumber:i+7,car:i%2?null:{brand:'Lada',model:'Vesta'}},
 registrationClass:{class:{id:'class-'+i,name:['Mad-X','Wall','Coffin','Wicket 10+','Gate 1-6','Limited 2.0'][i],unit:'DB',direction:{name:direction}}},
}));
const settings={homepage:{blocks:['next-stage','values','latest-results','hero','live-results','live-stream','teams','records','community','documents','news'].map((id,i)=>({id,enabled:i<3})),
 valuesCards:[{id:'records',path:'/records',heading:'Рекорды',description:'Официальные результаты'}]},branding:{},news:[],partners:[],legal:{},liveResults:{enabled:false}};
const browser=await chromium.launch(getBrowserLaunchOptions());
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
try{
 for(const width of getCandidateQaOptions().widths){
  const context=await browser.newContext({viewport:{width,height:960},serviceWorkers:'block',reducedMotion:'reduce'});
  let count=5;
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   const json=url.pathname==='/site-settings/public'?{settings}
    :url.pathname==='/stages/public'?[stage]
    :url.pathname==='/results/stage/fixture'?rows.slice(0,count):[];
   return route.fulfill({json});
  });
  const page=await context.newPage();page.setDefaultTimeout(5000);
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  for(count of [5,1,2,3,4,6]){
   await page.goto(base);
   const grid=page.locator('.u-mini-results');
   await grid.locator('.usd-score-row').nth(count-1).waitFor();
   const consent=page.getByRole('button',{name:'Только необходимые',exact:true});
   if(await consent.isVisible())await consent.click();
   await page.mouse.move(0,0);
   await page.evaluate(()=>document.fonts.ready);
   const layout=await grid.evaluate(node=>{
    const rect=node.getBoundingClientRect();
    const cards=[...node.children].map(card=>{
     const box=card.getBoundingClientRect();
     const name=card.querySelector('.usd-score-identity b');
     return {top:Math.round(box.top),width:Math.round(box.width),right:Math.round(box.right),left:Math.round(box.left),
      clipped:name.scrollWidth>name.clientWidth+1||name.scrollHeight>name.clientHeight+1||card.scrollWidth>card.clientWidth+1};
    });
    const rowTops=[...new Set(cards.map(card=>card.top))];
    const byRow=rowTops.map(top=>cards.filter(card=>card.top===top));
    return {shape:byRow.map(row=>row.length),clipped:cards.filter(card=>card.clipped).length,
     incomplete:byRow.some(row=>Math.abs(row[0].left-rect.left)>2||Math.abs(row.at(-1).right-rect.right)>2),
     overflow:document.documentElement.scrollWidth>innerWidth,
     buttonHeight:document.querySelector('.u-next-event .u-btn').getBoundingClientRect().height};
   });
   if(count===5)await page.screenshot({path:path.join(output,'home-'+width+'.png')});
   console.log(width,count,JSON.stringify(layout));
   assert.equal(await grid.locator('.usd-score-row').count(),count);
   assert.equal(layout.overflow,false);assert.equal(layout.clipped,0);
   assert.equal(layout.incomplete,false);
   assert.ok(layout.buttonHeight<=84);
   const expected=width<=630?Array(count).fill(1):width<=900?
    [[1],[2],[2,1],[2,2],[2,2,1],[2,2,2]][count-1]:[[1],[2],[3],[2,2],[3,2],[3,3]][count-1];
   assert.deepEqual(layout.shape,expected);
   assert.equal(await grid.locator('a').first().getAttribute('href'),'/participants/public-0');
   if(count>1)assert.equal(await grid.locator('a').nth(1).getAttribute('href'),'/results');
   assert.equal(await page.locator('.usd-latest-protocol-actions a').first().getAttribute('href'),'/results?stageId=fixture');
   assert.deepEqual(errors,[]);
  }
  await context.close();
 }
} finally { await browser.close();server.close(); }
