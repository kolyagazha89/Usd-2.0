/** Run from frontend: USD_BROWSER_TOOLING=/path/to/tooling USD_CHROMIUM_PATH=...
 * [USD_WEBKIT_PATH=...] node src/garage-journal/document-engine/browser-test.mjs */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium,webkit}=require('playwright');
const pack=await build({stdin:{contents:`
import {mountDocument,commands} from './src/garage-journal/document-engine/view.ts';
let pending=null;
let instance;
function mount(blocks){instance?.destroy();instance=mountDocument(document.querySelector('main'),{blocks,
  onFiles:(_f,id)=>pending=id,renderPhoto:photo=>{const el=document.createElement('span');el.textContent=photo.alt;return {element:el}}});
}
mount([{kind:'paragraph',text:''}]);
window.app={mount,blocks:()=>instance.blocks(),run:name=>instance.run(commands[name]),
   start:()=>instance.startPhotos([new File(['fixture'],'студия.png',{type:'image/png'})]),
   detach:()=>instance.destroy(),
   get pending(){return pending},insert:(photos)=>instance.insertPhotos(pending,photos)};
`,resolveDir:process.cwd()},bundle:true,format:'iife',write:false});
const html='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><main></main><script src="/test.js"></script>';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/test.js'?'text/javascript':'text/html;charset=utf-8');res.end(req.url==='/test.js'?pack.outputFiles[0].contents:html)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
const engines=[['Chromium',chromium,process.env.USD_CHROMIUM_PATH],...(process.env.USD_WEBKIT_PATH?[['WebKit',webkit,process.env.USD_WEBKIT_PATH]]:[])];
try{
for(const [name,type,path] of engines){
  const browser=await type.launch({executablePath:path||undefined,...(type===chromium?{args:['--no-sandbox']}:{})});
  try{for(const width of (process.env.USD_TEST_WIDTHS??'375,1440').split(',').map(Number)){
    const page=await browser.newPage({viewport:{width,height:800}});
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    const blocks=()=>page.evaluate(()=>window.app.blocks());
    await page.goto(url);const edit=page.getByRole('textbox',{name:'Текст статьи'});
    assert.equal(await page.locator('[contenteditable=true]').count(),1);
    await edit.click();
    await page.keyboard.insertText('Фронт');await page.keyboard.press('Enter');await page.keyboard.insertText('Сабвуфер');
    assert.deepEqual((await blocks()).map(b=>b.text),['Фронт','Сабвуфер']);
    await page.keyboard.press('Home');await page.keyboard.press('Backspace');
    assert.deepEqual((await blocks()).map(b=>b.text),['ФронтСабвуфер']);
    await page.keyboard.press('Shift+Enter');assert.deepEqual((await blocks()).map(b=>b.text),['Фронт\nСабвуфер']);
    await page.keyboard.press('Enter');
    // Native DOM selection spans a real paragraph boundary; the toolbar reads
    // ProseMirror state, not per-input selectionStart/selectionEnd.
    await page.evaluate(()=>{
      const p=[...document.querySelectorAll('main .ProseMirror>p')];let sel=getSelection();
      sel.setBaseAndExtent(p[0].firstChild,1,p[1].firstChild,3);
      document.dispatchEvent(new Event('selectionchange'));
    });
    await page.keyboard.press('Control+b');
    let after=await blocks();
    assert.ok(after[0].runs?.some(r=>r.bold));assert.ok(after[1].runs?.some(r=>r.bold));
    await page.keyboard.press('Control+z');assert.ok(!(await blocks()).some(b=>b.runs));
    await page.keyboard.press('Control+Shift+z');assert.deepEqual(await blocks(),after);
    await page.evaluate(()=>{
      const app=window.app;app.mount([{kind:'paragraph',text:'До'},{kind:'paragraph',text:'После'}]);
    });
    await page.getByText('До',{exact:true}).click();
    await page.keyboard.press('End');
    // Paste-file path exercises URI-free attachment anchors.
    await page.evaluate(()=>{
      const data=new DataTransfer();data.items.add(new File(['fixture'],'авто.jpg',{type:'image/jpeg'}));
      document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    });
    await page.getByText('После',{exact:true}).click();await page.keyboard.press('End');await page.keyboard.insertText(' всегда');
    const beforeFocus=await page.evaluate(()=>getSelection().anchorNode.textContent);
    const photos=['A','B'].map(assetId=>({kind:'image',assetId,alt:'Автомобиль '+assetId,caption:'Фото '+assetId}));
    assert.equal(await page.evaluate(p=>window.app.insert(p),photos),true);
    after=await blocks();
    assert.deepEqual(after.filter(b=>b.kind==='image'),photos);
    assert.ok(after.at(-1)?.text==='После всегда');
    assert.equal(await page.evaluate(()=>getSelection().anchorNode.textContent),beforeFocus);
    // Browser clipboard HTML is interpreted by a schema, never shown as raw HTML.
    await page.evaluate(()=>{
      const data=new DataTransfer();data.setData('text/html','<p>Проверка <strong>сцены</strong></p><p><i>Пауза</i></p>');
      document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    });
    assert.ok((await blocks()).some(b=>b.runs?.some(r=>r.bold&&r.text==='сцены')));
    await page.evaluate(()=>window.app.mount([{kind:'paragraph',text:'Замер'}]));
    await page.getByText('Замер',{exact:true}).click();await page.keyboard.press('End');
    await page.evaluate(()=>window.app.run('numbering'));
    await page.keyboard.press('Enter');await page.keyboard.insertText('Повтор');await page.keyboard.press('Enter');await page.keyboard.press('Enter');
    assert.deepEqual(await blocks(),[{kind:'list',items:['Замер','Повтор'],ordered:true},{kind:'paragraph',text:''}]);

    await page.evaluate(()=>window.app.mount([{kind:'image',assetId:'ID',caption:'Подпись',alt:'Сабвуфер'}]));
    await page.locator('figcaption').click();await page.keyboard.press('End');
    assert.equal(await page.evaluate(()=>window.app.run('heading')),false);
    await page.keyboard.press('Enter');await page.keyboard.insertText('История');
    assert.deepEqual(await blocks(),[{kind:'image',assetId:'ID',caption:'Подпись',alt:'Сабвуфер'}, {kind:'paragraph',text:'История'}]);
    await page.evaluate(()=>window.app.mount([{kind:'image',assetId:'ID',caption:'Моя подпись',alt:'Сабвуфер'}]));
    await page.locator('figcaption').click();await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowLeft');await page.keyboard.press('Enter');
    assert.deepEqual(await blocks(),[{kind:'image',assetId:'ID',caption:'Моя подпис',alt:'Сабвуфер'}, {kind:'paragraph',text:''}]);
    await page.evaluate(()=>window.app.mount([{kind:'link',href:'https://example.test',text:'Протокол'}]));
    await page.getByText('Протокол',{exact:true}).click();await page.keyboard.press('End');await page.keyboard.press('Enter');await page.keyboard.insertText('Итог');
    assert.deepEqual(await blocks(),[{kind:'link',text:'Протокол',href:'https://example.test'},{kind:'paragraph',text:'Итог'}]);
    await page.evaluate(()=>window.app.mount([{kind:'image',assetId:'ID',caption:'Только фото',alt:'Сабвуфер'}]));
    await page.locator('figcaption').click();await page.keyboard.press('End');
    await page.evaluate(()=>window.app.start());
    assert.equal(await page.evaluate(p=>window.app.insert(p),photos),true);
    assert.deepEqual(await blocks(),[{kind:'image',assetId:'ID',caption:'Только фото',alt:'Сабвуфер'},...photos]);
    await page.evaluate(()=>{window.app.start();window.app.detach()});
    assert.equal(await page.evaluate(p=>window.app.insert(p),photos),false);
    assert.deepEqual(errors,[]);await page.close();console.log(name,width,'PASS native editing, cross-paragraph format, history, photo anchor, rich paste, list exit');
  }}finally{await browser.close()}
}
}finally{await new Promise(r=>server.close(r))}
