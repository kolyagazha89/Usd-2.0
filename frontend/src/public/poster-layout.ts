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
const ink='#101114',paper='#f7f6f2',muted='#c3c4ca',red='#ff4056',line='#393b42';
export function posterFrame(height:number){
 const story=height===1920;
 return {story,edge:84,right:996,top:story?236:54,footer:story?1460:838,qr:story?198:180};
}

export function drawPoster(ctx:CanvasRenderingContext2D,name:string,card:ShareCard,emblem:HTMLImageElement,
 qr:HTMLCanvasElement,photo:HTMLImageElement|null,caption:string,photoFromAnotherCar=false,participantPhoto:HTMLImageElement|null=null){
 const {story,edge,right,top,footer,qr:qrSide}=posterFrame(ctx.canvas.height);
 const width=right-edge;
 const rect=(x:number,y:number,w:number,h:number,fill:string)=>{
  ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);
 };
 const measure=(value:string,n:number,weight:number)=>{
  ctx.font=weight+' '+n+'px '+family;return ctx.measureText(value).width;
 };
 const block=(value:string,max:number,min:number,rows:number,weight:number,limit=width)=>{
  const {size,lines}=fitPosterLines(value,limit,max,min,rows,(str,n)=>measure(str,n,weight));
  const leading=Math.ceil(size*1.08);
  return {size,lines,leading,height:lines.length*leading,weight};
 };
 type Block=ReturnType<typeof block>;
 const write=(b:Block,x:number,y:number,color:string)=>{
  measure('',b.size,b.weight);ctx.fillStyle=color;
  for(const row of b.lines){ctx.fillText(row,x,y+b.size);y+=b.leading;}
 };
 const shorten=(value:string,limit:number,size:number,weight:number)=>{
  if(measure(value,size,weight)<=limit)return value;
  const parts=Array.from(new Intl.Segmenter('ru',{granularity:'grapheme'}).segment(value),item=>item.segment);
  while(parts.length&&measure(parts.join('').trimEnd()+'…',size,weight)>limit)parts.pop();
  return parts.join('').trimEnd()+'…';
 };
 const stamp=(value:string,x:number,y:number,limit:number,color=muted)=>{
  const text=shorten(value.trim().replace(/\s+/gu,' '),limit,29,500);
  write(block(text,29,29,1,500,limit),x,y,color);
 };
 rect(0,0,1080,ctx.canvas.height,ink);

 const group=card.group??(card.id==='career'?'Спортивная история':'Паспорт участника');
 ctx.drawImage(emblem,edge,top,56,56);
 write(block('ULTIMATE SOUND DESTRUCTION',26,26,1,900,440),edge+74,top+13,paper);
 // Align the category to the right of the shared masthead, not inside a badge.
 const section=group.toLocaleUpperCase('ru');
 const sectionBlock=block(section,28,24,1,750,width-500);
 write(sectionBlock,edge+width-measure(section,sectionBlock.size,750),top+13,muted);
 rect(edge,top+72,width,2,line);
 rect(edge,top+72,74,3,red);

 const pictureTop=top+97;
 let pictureHeight=photo?(story?475:285):0;
 const spacing=photo?24:12;
 const season=card.seasonStats;
 const isScore=Boolean(card.measure)&&card.group!=='Сезонные титулы'&&!card.id.startsWith('title-')&&!card.measure?.includes('место');
 const isCareer=card.id==='career', isPassport=card.id==='passport';
 const metric=isScore?card.measure:season?String(season.year):undefined;
 const portraitSide=participantPhoto?(story?104:76):0;
 const nameWidth=width-(portraitSide?portraitSide+23:0);
 const points=season?[[season.stages,'Этапов'],[season.results,'Результатов'],[season.wins,'Побед'],[season.podiums,'Подиумов']] as const:[];
 const career= isCareer?card.detail.map(row=>/^(Этапов|Выступлений):\s*(\d+)$/u.exec(row)): [];
 const stats=season?points:career.length&&career.every(Boolean)?career.map(row=>[Number(row![2]),row![1]] as const):[];
 const details=season||stats.length?[]:card.detail;
 const title=season?'Итоги сезона':card.title;
 // A passport is signed by the athlete, not headed by a duplicate category.
 const nameFirst=isPassport||isCareer;
 const parts:Array<{dy:number;paint:(y:number)=>void}>=[];
 const buildContents=(compact:boolean)=>{
  parts.length=0;
  let at=0;
  const put=(height:number,gap:number,paint:(y:number)=>void)=>{
   parts.push({dy:at,paint});at+=height+gap;
  };
  const displayTitle=block(title,compact?42:metric?(story?60:52):nameFirst?40:photo?(story?70:60):(story?104:84),30,2,900);
  put(displayTitle.height,compact?5:12,y=>write(displayTitle,edge,y,metric||nameFirst?muted:paper));
  if(metric){
   // A score is one semantic string, including the unit. Keeping it on
   // one line also avoids mismatched spacing with the mixed Cyrillic glyphs.
   const number=block(metric,compact?87:story?(photo?163:205):(photo?124:160),46,1,900);
   put(number.height,compact?6:20,y=>write(number,edge,y+1,paper));
  }
  const nameSize=compact?45:nameFirst?(story?105:82):story?82:68;
  let athlete:Block;
  try{athlete=block(name,nameSize,28,2,900,nameWidth);}
  catch{
   // Use extra lines before sacrificing the full legal name.
   try{athlete=block(name,Math.min(nameSize,43),22,4,900,nameWidth);}
   catch{athlete=block(shorten(name,nameWidth,28,900),28,28,1,900,nameWidth);}
  }
  const personHeight=Math.max(portraitSide,athlete.height);
  put(personHeight,compact?10:21,y=>{
   write(athlete,edge,y+Math.floor((personHeight-athlete.height)/2),paper);
   if(participantPhoto){
    const scale=portraitSide/Math.min(participantPhoto.naturalWidth,participantPhoto.naturalHeight);
    const w=participantPhoto.naturalWidth*scale,h=participantPhoto.naturalHeight*scale;
    const px=edge+width-portraitSide,py=y+(personHeight-portraitSide)/2;
    ctx.save();ctx.beginPath();ctx.rect(px,py,portraitSide,portraitSide);ctx.clip();
    ctx.drawImage(participantPhoto,px+(portraitSide-w)/2,py+(portraitSide-h)/2,w,h);
    ctx.restore();
   }
  });
  if(card.measure&&!metric){
   const b=block(card.measure,compact?37:story?60:49,28,1,900);
   put(b.height,compact?11:18,y=>write(b,edge,y,red));
  }
  if(stats.length){
   const step=Math.floor(width/stats.length),numberSize=compact?43:story?76:60,labelSize=compact?26:30;
   put(numberSize+labelSize+13,0,y=>{
    rect(edge,y,width,2,line);
    for(const [i,[stat,label]] of stats.entries()){
     const x=edge+i*step;
     write(block(String(stat),numberSize,29,1,900,step-18),x,y+8,paper);
     write(block(label,labelSize,24,1,500,step-18),x,y+numberSize+11,muted);
    }
   });
  }
  for(const [i,detail] of details.entries()){
   const weight=i===0?750:500;
   let b:Block;
   try{b=block(detail,compact?32:story?41:35,26,2,weight);}
   catch{b=block(shorten(detail,width,26,weight),26,26,1,weight);}
   put(b.height,compact?3:6,y=>write(b,edge,y,i===0?paper:muted));
  }
  return at;
 };
 let contentHeight=buildContents(false);
 const space=footer-16-pictureTop-spacing;
 if(contentHeight+pictureHeight>space)contentHeight=buildContents(true);
 if(photo&&contentHeight+pictureHeight>space){
  pictureHeight=Math.max(story?260:150,space-contentHeight);
 }
 const contentTop=pictureTop+pictureHeight+spacing;
 if(contentHeight>footer-14-contentTop)throw new Error('poster-overflow');
 if(photo){
  rect(edge,pictureTop,width,pictureHeight,'#191b20');
  const ratio=Math.min(width/photo.naturalWidth,pictureHeight/photo.naturalHeight);
  const w=photo.naturalWidth*ratio,h=photo.naturalHeight*ratio;
  // A low-contrast wash from the same photograph fills the side margins.
  // The actual photograph is still rendered in full, in front of it.
  if(typeof ctx.filter==='string'&&w<width-40){
   ctx.save();ctx.beginPath();ctx.rect(edge,pictureTop,width,pictureHeight);ctx.clip();
   const scale=Math.max((width+80)/photo.naturalWidth,(pictureHeight+80)/photo.naturalHeight);
   const wide=photo.naturalWidth*scale,tall=photo.naturalHeight*scale;
   ctx.filter='blur(27px) brightness(0.37) saturate(0.72)';
   ctx.drawImage(photo,edge+(width-wide)/2,pictureTop+(pictureHeight-tall)/2,wide,tall);
   ctx.restore();
  }
  ctx.drawImage(photo,edge+(width-w)/2,pictureTop+(pictureHeight-h)/2,w,h);
 }
 const breathe=photo?0:Math.floor((footer-contentTop-contentHeight)*.44);
 for(const item of parts)item.paint(contentTop+breathe+item.dy);

 rect(edge,footer,width,2,line);
 const qrTop=footer+22;
 ctx.imageSmoothingEnabled=false;
 ctx.drawImage(qr,edge,qrTop,qrSide,qrSide);ctx.imageSmoothingEnabled=true;
 const left=edge+qrSide+28,capacity=edge+width-left;
 const label=block('Открыть профиль USD',story?38:34,29,1,750,capacity);
 write(label,left,qrTop+(photo?30:Math.floor((qrSide-label.height)/2)),paper);
 if(photo){
  const source=photoFromAnotherCar?'Фото не с этого замера':'Фото из гаража';
  const car=photoFromAnotherCar?'':caption.trim().replace(/\s+/gu,' ');
  stamp(car?source+' · '+car:source,left,qrTop+83,capacity);
 }
}
