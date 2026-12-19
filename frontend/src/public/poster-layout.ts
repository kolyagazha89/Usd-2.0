export type ShareCard = {
 id:string; title:string; measure?:string; detail:string[]; group?:string;
 seasonStats?:{year:number;stages:number;results:number;wins:number;podiums:number};
 verifyPath?:string; verifyRow?:unknown; resultPhotoOnly?:boolean;
 /** Undefined: general garage photo unless resultPhotoOnly. Null: no verified result car. */
 resultCarId?:string|null;
 /** Undefined: general garage photo. Null: no verified final car photo is public. */
 finalPhotoId?:string|null;
};
export function fitPosterLines(value:string,width:number,max:number,min:number,count:number,measure:(value:string,size:number)=>number){
 const text=value.trim().replace(/\s+/gu,' ');
 for(let size=max;size>=min;size--){
  const lines:string[]=[];
  let row='';
  for(const word of text.split(' ')){
   if(measure(row?row+' '+word:word,size)<=width){row=row?row+' '+word:word;continue;}
   if(row)lines.push(row);
   row='';
   for(const char of word){
    if(measure(row+char,size)>width){lines.push(row);row='';}
    row+=char;
   }
  }
  if(row)lines.push(row);
  if(lines.length<=count&&lines.every(line=>measure(line,size)<=width))return {lines,size};
 }
 throw new Error('poster-overflow');
}

const family='"Roboto Condensed", sans-serif';
export function drawPoster(ctx:CanvasRenderingContext2D,name:string,card:ShareCard,emblem:HTMLImageElement,
 qr:HTMLCanvasElement,photo:HTMLImageElement|null,caption:string,photoFromAnotherCar=false,participantPhoto:HTMLImageElement|null=null){
 const portrait=ctx.canvas.height===1920;
 const season=card.seasonStats,measurement=card.resultPhotoOnly&&card.measure;
 const height=ctx.canvas.height, safe=72, width=1080-safe*2;
 const text=(value:string,y:number,max:number,color:string,weight=750,limit=width,rows=1,x=safe)=>{
  const {size,lines}=fitPosterLines(value,limit,max,22,rows,(str,n)=>{
   ctx.font=weight+' '+n+'px '+family;return ctx.measureText(str).width;
  });
  ctx.font=weight+' '+size+'px '+family;ctx.fillStyle=color;
  for(const line of lines){ctx.fillText(line,x,y+size);y+=Math.ceil(size*1.12)}
  return y;
 };
 const rect=(x:number,y:number,w:number,h:number,color:string)=>{
  ctx.fillStyle=color;ctx.fillRect(x,y,w,h);
 };
 const primary='#f7f8fa',muted='#c8cbd0',red='#ff344c';
 rect(0,0,1080,height,'#101114');
 const top=portrait?176:44;
 const hero=portrait?934:410;
 if(photo){
  // A fixed cover crop can erase most of a tall car photo or cut off the
  // wheels on a story. Keep its proportions; feather the image into the ink.
  const scale=Math.min(1080/photo.naturalWidth,(portrait?hero-120:hero*1.35)/photo.naturalHeight);
  const w=photo.naturalWidth*scale,h=photo.naturalHeight*scale;
  ctx.save();ctx.beginPath();ctx.rect(0,0,1080,hero);ctx.clip();
  const x=(1080-w)/2, y=portrait?hero-h:(hero-h)/2;
  ctx.drawImage(photo,x,y,w,h);
  if(w<1080){
   const edges=ctx.createLinearGradient(x,0,x+w,0);
   edges.addColorStop(0,'#101114');edges.addColorStop(.08,'rgba(16,17,20,0)');
   edges.addColorStop(.92,'rgba(16,17,20,0)');edges.addColorStop(1,'#101114');
   ctx.fillStyle=edges;ctx.fillRect(x,y,w,h);
  }
  ctx.restore();
  const shade=ctx.createLinearGradient(0,0,0,hero);
  shade.addColorStop(0,'#101114');
  if(y>0)shade.addColorStop(y/hero,'#101114');
  shade.addColorStop(Math.max(.38,(y+h*.18)/hero),'rgba(5,6,9,.08)');
  shade.addColorStop(Math.max(.68,(y+h*.75)/hero),'rgba(5,6,9,0)');shade.addColorStop(1,'#101114');
  ctx.fillStyle=shade;ctx.fillRect(0,0,1080,hero);
 }else{
  const side=portrait?540:290;
  if(!season||!portrait)ctx.drawImage(emblem,portrait?270:720,portrait?323:65,side,side);
  if(season){
   if(portrait)ctx.drawImage(emblem,717,356,290,290);
   text(String(season.year),portrait?370:140,portrait?220:151,primary,900,620);
   rect(safe,portrait?660:349,112,8,red);
  }else if(!portrait){
   text('USD',136,151,primary,900,610);
   rect(safe,349,112,8,red);
  }
 }
 if(photo)ctx.drawImage(emblem,safe,top,100,100);
 text('ULTIMATE SOUND DESTRUCTION',top+7,34,primary,850,728,1,photo?196:safe);
 text('АВТОЗВУК   /   ЧЕМПИОНАТ USD',top+51,27,muted,650,728,1,photo?196:safe);
 const footer=portrait?1495:846;
 const offset=portrait?hero-25:hero;
 rect(safe,offset+5,9,portrait?56:41,red);
 let y=text((season&&!photo?'Итоги сезона':card.title).toUpperCase(),offset,portrait?55:41,red,850,width-30,1,safe+30);
 y+=portrait?22:14;
 if(measurement)y=text(measurement,y,portrait?112:84,primary,900)+10;
 if(participantPhoto){
  const side=portrait?118:96,x=1080-safe-side,top=y;
  const scale=side/Math.min(participantPhoto.naturalWidth,participantPhoto.naturalHeight);
  const w=participantPhoto.naturalWidth*scale,h=participantPhoto.naturalHeight*scale;
  ctx.save();ctx.beginPath();ctx.arc(x+side/2,top+side/2,side/2,0,Math.PI*2);ctx.clip();
  ctx.drawImage(participantPhoto,x+(side-w)/2,top+(side-h)/2,w,h);ctx.restore();
  y=Math.max(top+side,text(name.toUpperCase(),top,portrait?92:71,primary,900,width-side-28,2));
 }else y=text(name.toUpperCase(),y,portrait?94:73,primary,900,width,2);
 if(card.measure&&!measurement)y=text(card.measure,y+7,portrait?105:79,primary,900);
 y+=portrait?18:8;
 if(season){
  const stats:[[number,string],[number,string],[number,string],[number,string]]=[
   [season.stages,'Этапов'],[season.results,'Результатов'],[season.wins,'Побед'],[season.podiums,'Подиумов'],
  ];
  const step=Math.floor(width/stats.length),h=portrait?72:62;
  for(const [i,[stat,label]] of stats.entries()){
   const x=safe+i*step;
   text(String(stat),y,h,primary,900,step-18,1,x);
   text(label,y+h+3,29,muted,550,step-18,1,x);
  }
  y+=h+41;
 }else{
  const available=footer-y-18;
  const detailSize=Math.min(portrait?44:36,Math.floor(available/Math.max(1,card.detail.length)/1.13));
  for(const line of card.detail)y=text(line,y,detailSize,muted,550);
 }
 if(y>footer-8)throw new Error('poster-overflow');
 rect(safe,footer,width,2,'#43444b');
 const qrSide=portrait?186:168;
 ctx.imageSmoothingEnabled=false;
 ctx.drawImage(qr,safe,footer+24,qrSide,qrSide);ctx.imageSmoothingEnabled=true;
 const left=safe+qrSide+32;
 // The address is encoded in the QR only. Keep the action and optional
 // attribution together instead of reserving two rows for raw URL text.
 text('Открыть профиль USD',footer+(photo?54:24+Math.floor((qrSide-40)/2)),40,primary,800,1080-safe-left,1,left);
 if(photo){
  // The source is required, even when the name/result consumes all of the
  // content area. Keep it below the QR instruction, off the car and score.
  const source=photoFromAnotherCar?'Фото не с этого замера':'Фото из гаража',label=(photoFromAnotherCar?'':caption).trim().replace(/\s+/gu,' ');
  const capacity=1080-safe-left;
  ctx.font='650 34px '+family;
  let value=label?source+' · '+label:source;
  if(ctx.measureText(value).width>capacity){
   const parts=Array.from(new Intl.Segmenter('ru',{granularity:'grapheme'}).segment(label),item=>item.segment);
   while(parts.length&&ctx.measureText(source+' · '+parts.join('')+'…').width>capacity)parts.pop();
   value=parts.length?source+' · '+parts.join('').trimEnd()+'…':source;
  }
  ctx.fillStyle=muted;
  ctx.fillText(value,left,footer+139);
 }
}
