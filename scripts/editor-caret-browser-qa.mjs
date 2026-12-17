/** Real ArticleComposer, real route-restoration helper; synthetic viewport/keyboard, no API or user records. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dependencies=createRequire(resolve('frontend/package.json'));
const {chromium,webkit}=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const source=`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ArticleComposer} from './src/garage-journal/ArticleComposer';
import {restoreScroll} from './src/admin/view-state';
function Fixture(){
 const [document,change]=useState({title:'Автомобиль',blocks:Array.from({length:10},(_,i)=>({kind:'paragraph',text:'Текст абзаца '+(i+1)}))});
 return <main className="usd-member participant-portal"><div className="garage-editor"><ArticleComposer {...{document,change}} addPhotos={()=>{}} autoFocus={false} busy={false} incomplete={false}/></div></main>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
window.startRestore=()=>restoreScroll(0);
`;
const bundle=await dependencies('esbuild').build({stdin:{contents:source,sourcefile:'fixture.tsx',resolveDir:resolve('frontend'),loader:'tsx'},bundle:true,jsx:'automatic',write:false,outdir:'out',define:{'import.meta.env':'{}'}});
const js=bundle.outputFiles.find(x=>x.path.endsWith('.js')).contents,css=bundle.outputFiles.find(x=>x.path.endsWith('.css')).contents;
const html='<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{margin:0;font:16px/1.5 system-ui}.garage-editor-row-text{width:100%;box-sizing:border-box}#root{padding:80px 8px 8px}.garage-editor-row{margin-bottom:20px}#glass{position:fixed;inset:auto 0 0;background:#c4c6cc;pointer-events:none}</style><div id="root"></div><div id="glass"></div><script src="/fixture.js"></script>';
const server=createServer((req,res)=>{const a=req.url==='/fixture.js'?['text/javascript',js]:req.url==='/fixture.css'?['text/css',css]:['text/html',html]; res.writeHead(200,{'Content-Type':a[0]}).end(a[1]);});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const path='http://127.0.0.1:'+server.address().port;
const out=process.env.USD_EDITORIAL_QA_OUTPUT;if(out)await mkdir(out,{recursive:true});
try {
 for(const engine of (process.env.USD_CARET_BROWSERS||'chromium,webkit').split(',')){
  const browser=await (engine==='webkit'?webkit.launch({headless:true,...(process.env.USD_WEBKIT_EXECUTABLE?{executablePath:process.env.USD_WEBKIT_EXECUTABLE}:{})}):chromium.launch(getBrowserLaunchOptions()));
  try{for(const width of (process.env.USD_CARET_WIDTHS||'320,375,390,430').split(',').map(Number))for(const mode of ['visual','layout']){
   const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(path);
    await page.locator('.garage-editor-row-text').last().waitFor();
    await page.evaluate(()=>{
     // iOS reports a narrower visual viewport than the layout viewport with the keyboard open.
     // The embedding app can also occlude space above it. This models, not tests, that native UI.
     Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>410});
     document.getElementById('glass').style.top='292px';
     const field=document.querySelectorAll('.garage-editor-row-text')[9];
     field.focus({preventScroll:true});field.setSelectionRange(field.value.length,field.value.length);
     window.startRestore();
    });
    const pause=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
    if(mode==='layout')await page.setViewportSize({width,height:410});
    await pause();
    const insert=async(inputType,text)=>{
     await page.evaluate(({inputType,text})=>{const el=document.activeElement;el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,inputType,data:text}));el.setRangeText(text,el.selectionStart,el.selectionEnd,'end');el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType,data:text,isComposing:inputType==='insertCompositionText'}));},{inputType,text});
     await pause();
    };
    const position=()=>page.evaluate(()=>{const el=document.activeElement;const rect=el.getBoundingClientRect(),s=getComputedStyle(el);return {scroll:scrollY,max:document.scrollingElement.scrollHeight-innerHeight,client:document.scrollingElement.clientHeight,inner:innerHeight,tail:document.body.lastElementChild.getBoundingClientRect().height,top:rect.top+el.clientTop+parseFloat(s.paddingTop),lineBottom:rect.top+el.clientTop+parseFloat(s.paddingTop)+parseFloat(s.lineHeight),bar:document.getElementById('glass').getBoundingClientRect().top,text:el.value};});
    const visible=async what=>{const p=await position();assert.ok(p.top>=0&&p.lineBottom<=p.bar,engine+' '+width+' '+what+' hidden: '+JSON.stringify(p));};
    await insert('insertCompositionText',' звук');await visible('composition without keydown');
    // Route ResizeObserver must not reclaim the page after the browser event.
    await page.evaluate(()=>{document.querySelector('#root').style.paddingBottom='9px'});
    await pause();await visible('asynchronous resize');
    await page.keyboard.press('Enter');await pause();await visible('new paragraph');
    assert.equal(await page.locator('.garage-editor-row-text:focus').getAttribute('aria-label'),'Абзац 11');
    await page.keyboard.insertText('USD');await pause();await visible('typing');
    const before=(await position()).scroll;
    await page.evaluate(()=>{window.dispatchEvent(new Event('touchmove'));window.scrollBy(0,-150);visualViewport.dispatchEvent(new Event('resize'));});
    await pause();assert.ok(Math.abs((await position()).scroll-(before-150))<=2,'manual scroll was undone');
    await insert('insertText','!');await visible('resume after manual scroll');
    assert.equal(await page.locator('.garage-editor-row-text:focus').inputValue(),'USD!');
    // Track a specific line, not the bottom of a taller field.
    await insert('insertText','\nВторая\nТретья\nЧетвёртая\nПятая');
    const lastLine=await page.evaluate(()=>{const el=document.activeElement,cs=getComputedStyle(el);return el.getBoundingClientRect().top+el.clientTop+parseFloat(cs.paddingTop)+5*parseFloat(cs.lineHeight)-el.scrollTop;});
    assert.ok(lastLine<=292,engine+' '+width+' last line in long paragraph occluded: '+lastLine);
    await page.evaluate(()=>{const el=document.activeElement;el.setSelectionRange(0,0);window.scrollBy(0,-100)});
    await insert('insertText','X');await visible('edit first line of longer paragraph');
    if(out)await page.screenshot({path:join(out,engine+'-'+width+'.png')});
    await page.setViewportSize({width,height:844});
    await page.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>innerHeight-30});visualViewport.dispatchEvent(new Event('resize'));window.scrollTo(0,0)});
    await pause();const noKeyboard=(await position()).scroll;
    await insert('insertText','Z');assert.equal((await position()).scroll,noKeyboard,'unobstructed layout jumped');
    assert.deepEqual(errors,[]);
    console.log(engine,width,mode,'PASS: IME, resize, Enter, typing, manual scroll and resume');
   }finally{await page.close();}
  }}finally{await browser.close();}
 }
}finally{await new Promise(ok=>server.close(ok));}
