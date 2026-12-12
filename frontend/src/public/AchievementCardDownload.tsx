import {useRef, useState} from 'react';
import {Download} from 'lucide-react';
import {QRCodeCanvas} from 'qrcode.react';

export type ShareCard = {
 id: string;
 title: string;
 measure?: string;
 detail: string[];
};

function loadImage(src: string): Promise<HTMLImageElement> {
 return new Promise((resolve,reject)=>{
  const image = new Image();
  const timeout = window.setTimeout(()=>reject(new Error('image timeout')),4000);
  image.crossOrigin='anonymous';
  image.onload=()=>{clearTimeout(timeout);resolve(image)};
  image.onerror=()=>{clearTimeout(timeout);reject(new Error('image failed'))};
  image.src=src;
 });
}

function cropPhoto(ctx: CanvasRenderingContext2D, image: HTMLImageElement, y: number, height: number) {
 const scale=Math.max(1080/image.naturalWidth,height/image.naturalHeight);
 const width=image.naturalWidth*scale, scaledHeight=image.naturalHeight*scale;
 ctx.save();
 ctx.beginPath();
 ctx.rect(0,y,1080,height);
 ctx.clip();
 ctx.drawImage(image,(1080-width)/2,y+(height-scaledHeight)/2,width,scaledHeight);
 ctx.restore();
}

function drawCard(ctx: CanvasRenderingContext2D, height: number, name: string, card: ShareCard,
 emblem: HTMLImageElement, qr: HTMLCanvasElement, photo: HTMLImageElement | null) {
 const portrait=height===1920;
 const hero=portrait?(photo?280:500):216;
 const footer=height-190;
 const measure=card.measure??'';
 const font='"Roboto Condensed", Arial, sans-serif';
 ctx.fillStyle='#10171b';
 ctx.fillRect(0,0,1080,height);
 ctx.fillStyle='#e5193b';
 ctx.fillRect(0,0,1080,14);
 ctx.drawImage(emblem,68,61,126,126);
 ctx.fillStyle='#e7ecef';
 ctx.font='700 36px '+font;
 ctx.fillText('ULTIMATE SOUND DESTRUCTION',217,121,790);
 ctx.fillStyle='#b8c5cc';
 ctx.font='400 25px '+font;
 ctx.fillText('СПОРТИВНЫЙ ПАСПОРТ USD',219,161);

 ctx.fillStyle='#ff6077';
 ctx.font='700 48px '+font;
 ctx.fillText(card.title.toUpperCase(),68,hero+20,944);
 ctx.fillStyle='#f6f7f9';
 ctx.font='900 72px '+font;
 ctx.fillText(name,68,hero+112,944);
 const body=hero+186+(measure?112:0);
 if(measure){
  ctx.fillStyle='#f6f7f9';
  ctx.font='900 116px '+font;
  ctx.fillText(measure,68,hero+247,944);
 }
 ctx.fillStyle='#c9d4db';
 ctx.font='400 38px '+font;
 for (const [i,line] of card.detail.entries()) ctx.fillText(line,70,body+i*54,940);
 const photoTop=body+Math.max(1,card.detail.length)*54+30;
 if(photo&&footer-photoTop>95)cropPhoto(ctx,photo,photoTop,footer-photoTop);
 ctx.fillStyle='#263338';
 ctx.fillRect(68,footer+2,944,2);
 ctx.drawImage(qr,68,footer+25,132,132);
 ctx.fillStyle='#f6f7f9';
 ctx.font='700 36px '+font;
 ctx.fillText('Открыть профиль USD',226,footer+80,780);
 ctx.fillStyle='#b8c5cc';
 ctx.font='400 26px '+font;
 ctx.fillText('Данные из публичного спортивного паспорта',226,footer+120,780);
}

export default function AchievementCardDownload({name,profilePath,photoUrl,cards}:{
 name: string; profilePath: string; photoUrl?: string | null; cards: ShareCard[];
}){
 const [selected,setSelected]=useState(''), [format,setFormat]=useState('square');
 const [preview,setPreview]=useState<string>('');
 const [withPhoto,setWithPhoto]=useState(false), [busy,setBusy]=useState(false), [message,setMessage]=useState('');
 const qr=useRef<HTMLCanvasElement>(null);
 const active=cards.find(card=>card.id===selected)??cards[0];
 const url=new URL(profilePath,window.location.origin).href;
 const render=async(mode:'preview'|'download')=>{
  if(!active||!qr.current||busy)return;
  setBusy(true);
  setMessage('');
  try{
   const [emblem,photo]=await Promise.all([
    loadImage('/usd/usd-emblem-400.webp'),
    withPhoto&&photoUrl?loadImage(photoUrl).catch(()=>null):null,
    document.fonts?.load('900 72px "Roboto Condensed"',name).catch(()=>undefined),
   ]);
   const canvas=document.createElement('canvas');
   canvas.width=1080;
   canvas.height=format==='portrait'?1920:1080;
   const ctx=canvas.getContext('2d');
   if(!ctx||!qr.current)throw new Error('canvas unavailable');
   drawCard(ctx,canvas.height,name,active,emblem,qr.current,photo);
   if(mode==='preview'){
    setPreview(canvas.toDataURL('image/png'));
    setMessage(withPhoto&&!photo?'Предпросмотр без фото: фото не загрузилось.':'');
    return;
   }
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
   if(!blob)throw new Error('export unavailable');
   const object=URL.createObjectURL(blob);
   const link=document.createElement('a');
   link.href=object;
   link.download='USD-'+active.id.replace(/[^a-zA-Z0-9-]/g,'-')+'-'+(format==='portrait'?'9x16':'1x1')+'.png';
   link.click();
   window.setTimeout(()=>URL.revokeObjectURL(object),3000);
   setMessage(withPhoto&&!photo?'Карточка скачана. Фото загрузить не удалось.':'Карточка скачана.');
  }catch{setMessage('Не удалось создать карточку. Повторите попытку.')}
  finally{setBusy(false)}
 };
 if(!active)return null;
 return <section className="ath-panel">
  <div className="ath-section-title"><Download size={20} aria-hidden/><h3>Карточка для публикации</h3></div>
  <div className="ath-filter-row">
   <label>Содержание<select value={active.id} disabled={busy} onChange={event=>{setSelected(event.target.value);setPreview('');}}>{cards.map(card=><option key={card.id} value={card.id}>{card.title}{card.detail[0]?' · '+card.detail[0]:''}</option>)}</select></label>
   <label>Формат<select value={format} disabled={busy} onChange={event=>{setFormat(event.target.value);setPreview('');}}><option value="square">1:1 · Публикация</option><option value="portrait">9:16 · История</option></select></label>
  </div>
  {photoUrl&&<label className="ath-share-photo"><input type="checkbox" checked={withPhoto} disabled={busy} onChange={event=>{setWithPhoto(event.target.checked);setPreview('');}}/> Добавить опубликованное фото автомобиля</label>}
  <div className="u-actions"><button type="button" className="u-btn u-quiet" disabled={busy}
   onClick={()=>preview?setPreview(''):void render('preview')}>{preview?'Скрыть предпросмотр':'Предпросмотр'}</button>
   <button type="button" className="u-btn u-primary" disabled={busy} onClick={()=>void render('download')}>{busy?'Готовим карточку':'Скачать PNG'}</button></div>
  {preview&&<figure className="usd-share-card-preview"><img src={preview} alt={'Предпросмотр карточки: '+active.title+' · '+name}/></figure>}
  <span className="ath-share-status" role="status">{message}</span>
  <div hidden><QRCodeCanvas ref={qr} value={url} size={160} marginSize={4}/></div>
 </section>;
}
