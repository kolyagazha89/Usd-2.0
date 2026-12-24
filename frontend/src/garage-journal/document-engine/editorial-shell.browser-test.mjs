/** Isolated writer/reader UI smoke: from frontend, set USD_BROWSER_TOOLING and browser paths. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium,webkit}=require('playwright');
const pack=await build({stdin:{sourcefile:'shell.tsx',loader:'tsx',contents:`
import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {UnifiedArticleDocument} from './src/garage-journal/UnifiedArticleDocument.tsx';
import ArticleBody from './src/garage-journal/ArticleBody.tsx';
import JournalCoverPicker from './src/garage-journal/JournalCoverPicker.tsx';
import './src/garage-journal/garage-journal.css';
const manuscript=[
 {kind:'heading',text:'Звук без лишних компромиссов'},
 {kind:'paragraph',text:'Эта Калина начиналась с простого вопроса: как собрать сцену, которую слышно с водительского места, не превращая ежедневную поездку в соревнование?'},
 {kind:'paragraph',text:'Сначала измерили багажник и подготовили основание под короб. Каждый этап сверяли с предыдущим замером.'},
 {kind:'heading',text:'Что изменилось в системе',level:3},
 {kind:'list',ordered:true,items:['Двери подготовили и закрепили проставки','Корпус сабвуфера проверили на герметичность','Усилитель настроили после замеров']},
 {kind:'quote',text:'Сначала устранили призвуки, потом подняли уровень сигнала.'},
 {kind:'paragraph',text:'—',variant:'divider'},
 {kind:'image',assetId:'first-fixture',alt:'Первая фотография',caption:'Первый кадр'},
 {kind:'image',assetId:'second-fixture',alt:'Вторая фотография',caption:'Второй кадр'},
 {kind:'paragraph',text:'Финальная настройка',runs:[{text:'Финальная ',bold:true},{text:'настройка',italic:true}]},
];
function Page(){
 const [blocks,setBlocks]=useState(manuscript),[theme,setTheme]=useState('light'),[preview,show]=useState(false);
 const engine=useRef(null);
 return <main className="qa-editorial">
  <header><h1>Калина: от замеров до чистого баса</h1><button onClick={()=>setTheme(theme==='light'?'dark':'light')}>Тема</button>
  <button onClick={()=>show(!preview)}>{preview?'К статье':'Предпросмотр'}</button></header>
  <div hidden={preview}><JournalCoverPicker blocks={blocks} offline onChange={id=>engine.current.setCover(id)}/><output hidden id="photo-order">{JSON.stringify(blocks.filter(b=>b.kind==='image'))}</output><UnifiedArticleDocument blocks={blocks} onMount={value=>{engine.current=value}} onChange={setBlocks} theme={theme}/></div>
  {preview&&<ArticleBody blocks={blocks} articleFormat={2} headingLevel={2}/>}
 </main>;
}
createRoot(document.getElementById('root')).render(<Page/>);
`,resolveDir:process.cwd()},bundle:true,format:'iife',outdir:'fixture',write:false,jsx:'automatic',define:{'import.meta.env':'{}'}});
const files={'/shell.css':pack.outputFiles.find(file=>file.path.endsWith('.css'))?.contents,'/shell.js':pack.outputFiles.find(file=>file.path.endsWith('.js'))?.contents};
assert.ok(files['/shell.css']&&files['/shell.js']);
const html='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/shell.css"><style>body{margin:0;font:16px system-ui}.qa-editorial>header{padding:1rem;display:flex;align-items:center;gap:12px;flex-wrap:wrap}.qa-editorial>header h1{width:100%;margin:0;font-size:clamp(1.4rem,4vw,2.4rem)}.qa-editorial>.garage-article-body{margin:1rem;max-width:70ch}</style><div id="root"></div><script src="/shell.js"></script></html>';
const server=createServer((req,res)=>{
 if(req.url==='/'){res.setHeader('content-type','text/html;charset=utf-8');return res.end(html)}
 if(!files[req.url])return res.writeHead(404).end();
 res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript');return res.end(files[req.url]);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const engines=[['Chromium',chromium,process.env.USD_CHROMIUM_PATH],...(process.env.USD_WEBKIT_PATH?[['WebKit',webkit,process.env.USD_WEBKIT_PATH]]:[])];
const images=process.env.USD_EDITORIAL_SCREENSHOTS;
if(images)await mkdir(images,{recursive:true});
try{
 for(const [name,type,path] of engines){
  const browser=await type.launch({executablePath:path||undefined,...(type===chromium?{args:['--no-sandbox']}:{})});
  try{
   for(const width of (process.env.USD_TEST_WIDTHS??'320,375,390,430,768,1024,1440').split(',').map(Number)){
    const page=await browser.newPage({viewport:{width,height:800}});
    page.setDefaultTimeout(9000);
    const faults=[];page.on('pageerror',error=>{faults.push(error.message);console.error(error.message)});
    await page.goto(url);
    const editor=page.getByRole('textbox',{name:'Текст статьи'});
    await editor.waitFor();
    assert.equal(await page.locator('[contenteditable=true]').count(),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByText('Обложка для ленты',{exact:false}).first().click();
    const picker=page.getByRole('group',{name:'Выбрать обложку'});
    const second=picker.getByRole('button',{name:'Фото №2: Вторая фотография'});
    const inlinePhoto=editor.locator('figure').nth(1);
    await inlinePhoto.evaluate(node=>{window.coverProof=node});
    await second.click();
    assert.equal(await inlinePhoto.evaluate(node=>window.coverProof===node),true,'choosing a cover must not rebuild its inline photo');
    assert.equal(await second.getAttribute('aria-pressed'),'true');
    const chosen=JSON.parse(await page.locator('#photo-order').textContent());
    assert.deepEqual(chosen.map(photo=>[photo.assetId,photo.cover??null]),[['first-fixture',null],['second-fixture',true]]);
    await page.getByRole('button',{name:'Использовать первое фото',exact:true}).click();
    assert.equal(await second.getAttribute('aria-pressed'),'false');
    await second.click();
    const surface=page.locator('.usd-unified-article');
    const light=await surface.evaluate(node=>getComputedStyle(node).backgroundColor);
    await page.getByRole('button',{name:'Тема',exact:true}).click();
    assert.notEqual(await surface.evaluate(node=>getComputedStyle(node).backgroundColor),light);
    const line=editor.locator(':scope > p').first();
    await line.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Enter');await page.keyboard.insertText('Лог замеров');
    assert.equal(await line.getByText('Лог замеров',{exact:false}).count(),1);
    assert.ok(await line.locator('br').count());
    assert.equal(await line.evaluate(node=>getComputedStyle(node).outlineStyle),'none');
    await page.evaluate(()=>{
     const [a,b]=document.querySelectorAll('.usd-document-surface>p');
     const selection=document.getSelection();selection.setBaseAndExtent(a.firstChild,2,b.firstChild,3);
     document.dispatchEvent(new Event('selectionchange'));
    });
    await page.getByRole('button',{name:'Полужирный',exact:true}).click();
    assert.ok(await line.locator('strong').count(),'toolbar applies formatting to the first selected paragraph');
    assert.ok(await editor.locator(':scope > p').nth(1).locator('strong').count(),'toolbar keeps selection through the second paragraph');

    if(images&&[375,1440].includes(width))await page.screenshot({path:resolve(images,name+'-'+width+'-writer.png'),fullPage:true});
    await page.getByRole('button',{name:'Предпросмотр',exact:true}).click();
    const reader=page.locator('.garage-article-body--editorial');
    assert.equal(await reader.locator('h3').textContent(),'Что изменилось в системе');
    assert.equal(await reader.locator('ol li').count(),3);
    assert.equal(await reader.getByText('Финальная',{exact:true}).textContent(),'Финальная ');
    assert.equal(await reader.locator('em').textContent(),'настройка');
    assert.ok(await reader.getByText('Лог замеров',{exact:false}).isVisible());
    assert.equal(await reader.locator('hr').count(),1);
    await page.getByRole('button',{name:'К статье',exact:true}).click();
    assert.ok(await line.getByText('Лог замеров',{exact:false}).isVisible());
    assert.deepEqual(faults,[]);
    console.log(name,width,'writer + preview + preserved manuscript');
    await page.close();
   }
  }finally{await browser.close()}
 }
}finally{server.close()}
