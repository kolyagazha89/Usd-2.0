import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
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
 const readData=async(file,type)=>'data:'+type+';base64,'+(await readFile(file)).toString('base64');
 const assets={
  emblem:await readData('frontend/public/usd/usd-emblem-400.webp','image/webp'),
  cyr:await readData('frontend/src/public/fonts/roboto-condensed-cyrillic.woff2','font/woff2'),
  lat:await readData('frontend/src/public/fonts/roboto-condensed-latin.woff2','font/woff2'),
  car:process.env.USD_POSTER_FIXTURE_PHOTO?await readData(process.env.USD_POSTER_FIXTURE_PHOTO,'image/png'):null,
 };
 const results=await page.evaluate(async({emblem,cyr,lat,car:samplePhoto})=>{
  async function load(src){const img=new Image();img.src=src;await img.decode();return img;}
  async function image(w,h,paint){
   const c=document.createElement('canvas');c.width=w;c.height=h;paint(c.getContext('2d'));return load(c.toDataURL());
  }
  for(const [src,unicodeRange] of [[lat,'U+0000-024F,U+2000-206F'],[cyr,'U+0400-052F']]){
   const font=new FontFace('Roboto Condensed','url('+src+')',{weight:'100 900',unicodeRange});
   document.fonts.add(await font.load());
  }
  const car=samplePhoto?await load(samplePhoto):await image(1000,700,ctx=>{
   ctx.fillStyle='#280c32';ctx.fillRect(0,0,1000,700);ctx.fillStyle='#4ab4a9';ctx.fillRect(60,150,870,430);
  });
  const narrowCar=await image(460,900,ctx=>{ctx.fillStyle='#375b83';ctx.fillRect(0,0,460,900);});
  const athlete=await image(100,110,ctx=>{ctx.fillStyle='#c13a83';ctx.fillRect(0,0,100,110);});
  const logo=await load(emblem);
  const url='https://app.usd-russia.ru/participants/00000000-0000-0000-0000-000000000000';
  const qr=window.renderPosterQr(url);
  const long='Автомобиль с очень длинным названием '.repeat(14)+'🚗';
  const typical='Александр Волков';
  const difficult='Штейнберг-Васильевский-Привольский Александр-Константин-Николай Александрович-Максимилианович';
  const detail=['BFSPL · Unlimited Pro 2026','Финал чемпионата USD · Тюмень','1-е место'];
  const cards=[
   {id:'passport',title:'Спортивный паспорт',detail:['Тюмень','Команда «Север»']},
   {id:'measurement-demo',group:'Результаты',title:'Результат этапа',measure:'158,72 дБ',detail,resultPhotoOnly:true},
   {id:'season-2026',group:'Итоги сезонов',title:'Итоги сезона 2026',detail:[],seasonStats:{year:2026,stages:7,results:19,wins:4,podiums:8}},
   {id:'title-demo',group:'Сезонные титулы',title:'Чемпион сезона 2026',measure:'1-е место',detail:['BFSPL · Unlimited Pro']},
   {id:'record-demo',group:'Официальные достижения',title:'Рекорд USD',measure:'160,9 дБ',detail},
   {id:'personal-demo',group:'Личные лучшие измерения',title:'Личное лучшее измерение',measure:'158,72 дБ',detail},
   {id:'career',title:'Спортивная карьера',detail:['Этапов: 12','Выступлений: 38']},
   {id:'title-king',group:'Сезонные титулы',title:'King of BassRace',detail:['Победы во всех классах финала','Сезон 2026']},
  ];
  const all=[];
  for(const height of [1080,1920]){
   const frame=USDPoster.posterFrame(height);
   function render(card,photo,caption,another=false,name=typical,portrait=null) {
    const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=height;
    const ctx=canvas.getContext('2d');const written=[];const fill=ctx.fillText.bind(ctx);
    ctx.fillText=(text,x,y)=>{const metrics=ctx.measureText(text);written.push({text,x,y,width:metrics.width,ascent:metrics.actualBoundingBoxAscent,descent:metrics.actualBoundingBoxDescent});fill(text,x,y);};
    USDPoster.drawPoster(ctx,name,card,logo,qr,photo,caption,another,portrait);
    const reduced=document.createElement('canvas');reduced.width=360;reduced.height=height/3;
    const small=reduced.getContext('2d');small.drawImage(canvas,0,0,360,height/3);
    return {image:ctx.getImageData(0,0,1080,frame.top+(height===1080?97+285:97+475)).data,canvas,written,
     decoded:window.decodePosterQr(ctx.getImageData(frame.edge,frame.footer+22,frame.qr,frame.qr)),
     smallQR:window.decodePosterQr(small.getImageData(0,0,360,height/3))};
   }
   for(const card of cards){
    for(const mode of ['no-photo','photo','worst']){
     const variant=render(card,mode==='photo'?car:mode==='worst'?narrowCar:null,mode==='worst'?long:'Lada Vesta',false,mode==='worst'?difficult:typical,mode==='worst'?athlete:null);
     all.push({height,frame,id:card.id,mode,written:variant.written,measure:card.measure,details:card.detail,name:mode==='worst'?difficult:typical,decoded:variant.decoded===url,smallQR:variant.smallQR===url,
      png:mode==='worst'?null:variant.canvas.toDataURL('image/png').split(',')[1]});
    }
   }
   const empty=render(cards[4],car,''),capped=render(cards[4],car,long),other=render(cards[4],car,long,true);
   all.push({height,frame,credits:true,unchanged:empty.image.every((byte,i)=>capped.image[i]===byte),credit:capped.written.find(row=>row.text.startsWith('Фото из гаража'))?.text,
    attribution:other.written.some(row=>row.text==='Фото не с этого замера')});
  }
  return all;
 },assets);
 for(const variant of results){
  const {height,frame,id,mode,written,decoded,smallQR,png,measure,credit,attribution,unchanged,credits}=variant;
  if(credits){
   assert.ok(unchanged,'Changing the credit must not change any pixels in the photo');
   assert.ok(credit.endsWith('…'));assert.equal(attribution,true);continue;
  }
  const label=id+' '+height+' '+mode;
  assert.ok(decoded&&smallQR,'QR must decode at native size and 360 px: '+label+' '+decoded+' '+smallQR);
  assert.ok(written.some(row=>row.text==='Открыть профиль USD'));
  assert.ok(written.every(row=>!/(https?:|usd-russia\.ru|\/participants\/)/u.test(row.text)));
  assert.ok(written.every(row=>row.x>=frame.edge&&row.x+row.width<=frame.right+.01&&
   row.y-row.ascent>=frame.top&&(row.y+row.descent<=height-(frame.story?220:22))), 'Text in safe region: '+label);
  assert.ok(written.map(row=>row.text).join('').replace(/\s+/gu,'').includes(variant.name.replace(/\s+/gu,'')),'Full athlete name: '+label);
  if(measure)assert.ok(written.some(row=>row.text===measure),'Measure not cut: '+label);
  if(id==='title-king')assert.ok(!written.some(row=>row.text.includes('1-е место')));
  if(mode==='no-photo')assert.ok(!written.some(row=>row.text.startsWith('Фото из гаража')));
  if(png)await writeFile(resolve(out,id+'-'+height+'-'+mode+'.png'),Buffer.from(png,'base64'));
 }
 console.log('PASS 48 poster layouts, safe text, QR at 1080/360 px, source credit and no visible URL');
}finally{await browser.close();}
