import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
const local=createRequire(resolve('frontend/package.json'));
const {build}=local('esbuild');
const {chromium,webkit}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const source=await build({entryPoints:['frontend/src/public/poster-layout.ts'],write:false,bundle:true,format:'iife',globalName:'USDPoster'});
const engine=process.env.USD_BROWSER_ENGINE==='webkit'?webkit:chromium;
const browser=await engine.launch(engine===webkit?{}:{executablePath:process.env.USD_BROWSER_EXECUTABLE,args:['--no-sandbox']});
const qrTools=await build({stdin:{resolveDir:resolve('frontend'),contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
 import {QRCodeCanvas} from 'qrcode.react';import jsQR from 'jsqr';
 window.renderPosterQr=url=>{const target=document.createElement('div');document.body.append(target);
  const root=createRoot(target);flushSync(()=>root.render(React.createElement(QRCodeCanvas,{value:url,size:252,marginSize:4})));
  return target.querySelector('canvas');};
 window.decodePosterQr=pixels=>jsQR(pixels.data,pixels.width,pixels.height)?.data;
 `},define:{'process.env.NODE_ENV':'"production"'},write:false,bundle:true,format:'iife'});
const out=process.env.USD_HERO_QA_SCREENSHOTS??'candidate-browser-qa/poster-caption';
await mkdir(out,{recursive:true});
try{
 const page=await browser.newPage();
 await page.addScriptTag({content:source.outputFiles[0].text});
 await page.addScriptTag({content:qrTools.outputFiles[0].text});
 const results=await page.evaluate(async()=>{
  async function image(w,h,paint){
   const c=document.createElement('canvas');c.width=w;c.height=h;paint(c.getContext('2d'));const img=new Image();img.src=c.toDataURL();await img.decode();return img;
  }
  const car=await image(1000,700,ctx=>{ctx.fillStyle='#280c32';ctx.fillRect(0,0,1000,700);ctx.fillStyle='#4ab4a9';ctx.fillRect(60,150,870,430);ctx.fillStyle='#264b64';ctx.beginPath();ctx.arc(670,535,95,0,Math.PI*2);ctx.fill();});
  const logo=await image(100,100,ctx=>{ctx.fillStyle='#cf2035';ctx.fillRect(0,0,100,100);});
  const url='https://app.usd-russia.ru/participants/00000000-0000-0000-0000-000000000000';
  const qr=window.renderPosterQr(url);
  const carCaption=('Красивый автомобиль с очень длинным названием ').repeat(14)+'🚗';
  const card={id:'fixture',title:'Рекорд сезона',measure:'160,9 дБ',detail:['Класс: SPL','Тюмень · Финал','Первое место']};
  const all=[];
  for(const height of [1080,1920]){
   const hero=height===1080?410:934,footer=height===1080?846:1495;
   function render(photo,caption,another=false) {
    const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=height;
    const ctx=canvas.getContext('2d');const written=[];const fill=ctx.fillText.bind(ctx);
    ctx.fillText=(text,x,y)=>{written.push({text,x,y,width:ctx.measureText(text).width});fill(text,x,y);};
    USDPoster.drawPoster(ctx,'Синтетический Константин Александрович',card,logo,qr,photo,caption,another);
    const side=height===1920?186:168;
    return {image:ctx.getImageData(0,0,1080,hero).data,canvas,written,decoded:window.decodePosterQr(ctx.getImageData(72,footer+24,side,side))};
   }
   const empty=render(car,''),long=render(car,carCaption),none=render(null,carCaption),another=render(car,carCaption,true);
   const credit=long.written.find(line=>line.text.startsWith('Фото из гаража'));
   all.push({height,hero,footer,credit,anotherCredit:another.written.some(item=>item.text==='Фото не с этого замера'),photoUnchanged:empty.image.every((byte,i)=>long.image[i]===byte),noneHasCredit:none.written.some(item=>item.text.startsWith('Фото из гаража')),sameScore:long.written.some(item=>item.text===card.measure),detailsIdentical:card.detail.every(detail=>JSON.stringify(long.written.find(item=>item.text===detail))===JSON.stringify(none.written.find(item=>item.text===detail))),textOnlyCredit:empty.written.find(item=>item.text.startsWith('Фото из гаража'))?.text,visibleUrl:[...long.written,...none.written].some(item=>/(https?:|usd-russia\.ru|\/participants\/)/.test(item.text)), action:[long,none].every(item=>item.written.some(row=>row.text==='Открыть профиль USD')), qrIntact:[long,none].every(row=>row.decoded===url), image:long.canvas.toDataURL().split(',')[1]});
  }
  return all;
 });
 for(const {height,hero,footer,credit,anotherCredit,photoUnchanged,noneHasCredit,sameScore,detailsIdentical,textOnlyCredit,visibleUrl,action,qrIntact,image} of results){
  assert.ok(photoUnchanged,'No caption pixels may be drawn inside the photograph');
  assert.ok(credit&&credit.y>hero&&credit.y===footer+139&&height-credit.y>=40&&credit.x>=270&&credit.x+credit.width<=1008);
  assert.equal(visibleUrl,false);assert.equal(action,true);assert.equal(qrIntact,true);
  assert.ok(credit.text.endsWith('…'),'Long text must fit rather than overflow');
  assert.equal(anotherCredit,true);assert.equal(noneHasCredit,false);assert.equal(sameScore,true);assert.equal(detailsIdentical,true);assert.equal(textOnlyCredit,'Фото из гаража');
  await writeFile(resolve(out,'caption-bounds-'+height+'.png'),Buffer.from(image,'base64'));
 }
 console.log('PASS QR decoded, no printed URL, bounded long caption and preserved photo/score in both formats');
}finally{await browser.close();}
