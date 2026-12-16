import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
const local=createRequire(resolve('frontend/package.json'));
const {build}=local('esbuild');
const {chromium}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const source=await build({entryPoints:['frontend/src/public/poster-layout.ts'],write:false,bundle:true,format:'iife',globalName:'USDPoster'});
const browser=await chromium.launch({executablePath:process.env.USD_BROWSER_EXECUTABLE,args:['--no-sandbox']});
const out=process.env.USD_HERO_QA_SCREENSHOTS??'candidate-browser-qa/poster-caption';
await mkdir(out,{recursive:true});
try{
 const page=await browser.newPage();
 await page.addScriptTag({content:source.outputFiles[0].text});
 const results=await page.evaluate(async()=>{
  async function image(w,h,paint){
   const c=document.createElement('canvas');c.width=w;c.height=h;paint(c.getContext('2d'));const img=new Image();img.src=c.toDataURL();await img.decode();return img;
  }
  const car=await image(1000,700,ctx=>{ctx.fillStyle='#280c32';ctx.fillRect(0,0,1000,700);ctx.fillStyle='#4ab4a9';ctx.fillRect(60,150,870,430);ctx.fillStyle='#264b64';ctx.beginPath();ctx.arc(670,535,95,0,Math.PI*2);ctx.fill();});
  const logo=await image(100,100,ctx=>{ctx.fillStyle='#cf2035';ctx.fillRect(0,0,100,100);});
  const qr=document.createElement('canvas');qr.width=qr.height=186;
  const url='https://usd-russia.ru/participants/example';
  const carCaption=('Красивый автомобиль с очень длинным названием ').repeat(14)+'🚗';
  const card={id:'fixture',title:'Рекорд сезона',measure:'160,9 дБ',detail:['Класс: SPL','Тюмень · Финал','Первое место']};
  const all=[];
  for(const height of [1080,1920]){
   const hero=height===1080?410:934,footer=height===1080?846:1495;
   function render(photo,caption,another=false) {
    const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=height;
    const ctx=canvas.getContext('2d');const written=[];const fill=ctx.fillText.bind(ctx);
    ctx.fillText=(text,x,y)=>{written.push({text,x,y,width:ctx.measureText(text).width});fill(text,x,y);};
    USDPoster.drawPoster(ctx,'Синтетический Константин Александрович',card,logo,qr,photo,caption,url,another);
    return {image:ctx.getImageData(0,0,1080,hero).data,canvas,written};
   }
   const empty=render(car,''),long=render(car,carCaption),none=render(null,carCaption),another=render(car,carCaption,true);
   const credit=long.written.find(line=>line.text.startsWith('Фото из гаража'));
   all.push({height,hero,footer,credit,anotherCredit:another.written.some(item=>item.text==='Фото не с этого замера'),photoUnchanged:empty.image.every((byte,i)=>long.image[i]===byte),noneHasCredit:none.written.some(item=>item.text.startsWith('Фото из гаража')),sameScore:long.written.some(item=>item.text===card.measure),detailsIdentical:card.detail.every(detail=>JSON.stringify(long.written.find(item=>item.text===detail))===JSON.stringify(none.written.find(item=>item.text===detail))),textOnlyCredit:empty.written.find(item=>item.text.startsWith('Фото из гаража'))?.text,image:long.canvas.toDataURL().split(',')[1]});
  }
  return all;
 });
 for(const {height,hero,footer,credit,anotherCredit,photoUnchanged,noneHasCredit,sameScore,detailsIdentical,textOnlyCredit,image} of results){
  assert.ok(photoUnchanged,'No caption pixels may be drawn inside the photograph');
  assert.ok(credit&&credit.y>hero&&credit.y===footer+194&&height-credit.y>=40&&credit.x>=270&&credit.x+credit.width<=1008);
  assert.ok(credit.text.endsWith('…'),'Long text must fit rather than overflow');
  assert.equal(anotherCredit,true);assert.equal(noneHasCredit,false);assert.equal(sameScore,true);assert.equal(detailsIdentical,true);assert.equal(textOnlyCredit,'Фото из гаража');
  await writeFile(resolve(out,'caption-bounds-'+height+'.png'),Buffer.from(image,'base64'));
 }
 console.log('PASS photo pixel comparison, bounded long caption, no photo and preserved score in both formats');
}finally{await browser.close();}
