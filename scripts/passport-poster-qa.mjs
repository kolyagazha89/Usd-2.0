import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

export async function inspectPoster(page,card,base,format,photo,output,participantPhoto){
 const height=format==='portrait'?1920:1080;
 await card.getByLabel('Формат').selectOption(format);
 await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 const preview=card.getByRole('img',{name:/Предпросмотр карточки/});
 await preview.waitFor();
 const bytes=await preview.evaluate(async img=>{
  await img.decode();
  const response=await fetch(img.src);
  return new Promise(resolve=>response.blob().then(blob=>{
   const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob);
  }));
 });
 const pending=page.waitForEvent('download');
 await card.getByRole('button',{name:'Скачать PNG'}).click();
 const download=await pending, png=await readFile(await download.path());
 assert.equal(png.readUInt32BE(16),1080);assert.equal(png.readUInt32BE(20),height);
 assert.equal(png.equals(Buffer.from(bytes,'base64')),true,'PNG and preview must be byte-identical');
 const require=createRequire(resolve('frontend/package.json'));
 const jsqr=await readFile(require.resolve('jsqr'),'utf8');
 await page.addScriptTag({content:jsqr});
 const actual=await page.evaluate(async data=>{
  const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
  const buffer=ctx.getImageData(0,0,image.width,image.height);
  let count=0,portraitPixels=0;
  for(let i=0;i<buffer.data.length;i+=4){
   if(buffer.data[i]<20&&buffer.data[i+1]>75&&buffer.data[i+2]>65)count++;
   if(buffer.data[i]>190&&buffer.data[i+1]<65&&buffer.data[i+2]>130)portraitPixels++;
  }
  return {count,portraitPixels,url:window.jsQR(buffer.data,image.width,image.height)?.data};
 },png.toString('base64'));
 if(output)await download.saveAs(output);
 assert.equal(actual.url,base+'/participants/public-athlete');
 assert.equal(actual.count>80000,photo,'synthetic teal photo marker');
 if(participantPhoto!==undefined)assert.equal(actual.portraitPixels>4000,participantPhoto,'synthetic portrait marker');
 await card.getByRole('button',{name:'Скрыть предпросмотр',exact:true}).click();
}
