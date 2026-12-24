import {memberSoftKeyboardOpen} from "../participant/member-soft-keyboard";

// Follow edits and the keyboard settling immediately after them. Manual
// scrolling cancels this brief correction. Never mutate the selection.
function lineInField(field:HTMLTextAreaElement){
 const rect=field.getBoundingClientRect(),css=getComputedStyle(field);
 const mirror=document.createElement('div'),mark=document.createElement('span');
 mirror.setAttribute('aria-hidden','true');
 Object.assign(mirror.style,{position:'fixed',visibility:'hidden',pointerEvents:'none',left:'-10000px',top:'0',
  whiteSpace:'pre-wrap',overflowWrap:'break-word',boxSizing:'border-box',width:field.clientWidth+'px'});
 for(const key of ['font','font-kerning','letter-spacing','word-spacing','line-height','direction','text-align','text-indent',
  'padding','word-break','tab-size','text-transform'])mirror.style.setProperty(key,css.getPropertyValue(key));
 const at=field.selectionDirection==='backward'?field.selectionStart:field.selectionEnd;
 mark.textContent=field.value.slice(at)||'\u200b';
 mirror.append(document.createTextNode(field.value.slice(0,at)),mark);
 document.body.append(mirror);
 try{
  const glyph=mark.getClientRects()[0];
  const pos=rect.top+field.clientTop-mirror.getBoundingClientRect().top-field.scrollTop;
  return glyph?{top:pos+glyph.top,bottom:pos+glyph.bottom}:rect;
 }finally{mirror.remove()}
}

export const COMPOSER_PHOTO_BEFORE='usd:composer-photo-before';
export const COMPOSER_PHOTO_AFTER='usd:composer-photo-after';

export function followComposerEdits(canvas:HTMLElement){
 if(!window.visualViewport)return ()=>{};
 let frame=0,normalHeight=window.innerHeight,width=window.innerWidth,tail:HTMLDivElement|null=null;
 let previewing=false,resumeField:Element|null=null,resumeTimer=0,editField:Element|null=null,editUntil=0;
 const viewport=window.visualViewport;
 let viewportTop=viewport.offsetTop;
 canvas.setAttribute('data-writing-caret','');
 const keyboardOpen=()=>memberSoftKeyboardOpen(navigator.maxTouchPoints>0||window.matchMedia('(pointer: coarse)').matches,canvas.contains(document.activeElement),Math.max(normalHeight,window.innerHeight),viewport.height,viewport.scale);
 const clearTail=()=>{tail?.remove();tail=null};
 const geometry=()=>{
  viewportTop=viewport.offsetTop;
  if(window.innerWidth!==width||!previewing&&!resumeField&&!canvas.contains(document.activeElement)){
   width=window.innerWidth;normalHeight=window.innerHeight;
  }else normalHeight=Math.max(normalHeight,window.innerHeight);
  const open=keyboardOpen();canvas.toggleAttribute('data-writing-keyboard',open);if(!open)clearTail();
  if(open&&(resumeField===document.activeElement||editField===document.activeElement&&performance.now()<editUntil))queue();
 };
 // Safari can move the visual viewport after native caret panning without
 // changing its height. Recheck only during the existing edit/resume window,
 // not on the document scroll produced by the correction itself.
 const visualPan=()=>{if(viewport.offsetTop!==viewportTop)geometry()};
 type Field=HTMLTextAreaElement|HTMLInputElement;
 let mounted=true,manualSinceEdit=false,photoAt:number|null=null,photoTimer=0;
 let photoWatch:{field:Field;observer:ResizeObserver|null}|null=null;
 const stopPhotoWatch=()=>{
  photoAt=null;
  photoWatch?.observer?.disconnect();photoWatch=null;
  window.clearTimeout(photoTimer);photoTimer=0;
 };
 const afterBlur=()=>{stopPhotoWatch();queueMicrotask(()=>{if(mounted)geometry()})};
 const focused=()=>{manualSinceEdit=false};
 const shift=(delta:number)=>{
  if(delta>0){
   const doc=document.scrollingElement;
   const room=doc?Math.max(0,doc.scrollHeight-Math.max(doc.clientHeight,window.innerHeight)-window.scrollY):delta;
   if(delta>room){
    if(!tail){tail=document.createElement('div');tail.setAttribute('aria-hidden','true');
     Object.assign(tail.style,{pointerEvents:'none',overflowAnchor:'none',display:'block',flex:'none'});document.body.append(tail);}
    tail.style.height=(Math.ceil(tail.getBoundingClientRect().height+delta-room)+2)+'px';
   }
  }
  window.scrollBy({top:delta,behavior:'instant'});
 };

 const cancel=()=>{if(frame)cancelAnimationFrame(frame);frame=0};
 const writingField=()=>{
  const field=document.activeElement;
  return !previewing&&viewport.scale===1&&canvas.contains(field)&&
   (field instanceof HTMLTextAreaElement||field instanceof HTMLInputElement)&&keyboardOpen()?field:null;
 };
 const bounds=()=>{
  const toolbar=canvas.querySelector<HTMLElement>('[data-writing-toolbar]');
  const toolbarBottom=toolbar?.getBoundingClientRect().bottom??0;
  return {
   ceiling:Math.max(viewport.offsetTop+Math.min(56,viewport.height*.12),Math.min(viewport.offsetTop+viewport.height*.35,toolbarBottom+8)),
   floor:viewport.offsetTop+viewport.height-Math.min(152,viewport.height*.36)-6,
  };
 };
 const measure=(field:Field)=>field instanceof HTMLTextAreaElement?lineInField(field):field.getBoundingClientRect();
 const keepInView=(field:Field)=>{
  const {ceiling,floor}=bounds(),rect=field.getBoundingClientRect();
  if(rect.top>=ceiling&&rect.bottom<=floor)return;
  const line=measure(field);
  const delta=line.bottom>floor?Math.ceil(line.bottom-floor):line.top<ceiling?Math.floor(line.top-ceiling):0;
  if(delta)shift(delta);
 };
 const follow=()=>{
  frame=0;
  const field=writingField();
  if(!field)return;
  canvas.setAttribute('data-writing-keyboard','');
  keepInView(field);
 };
 const followPhoto=()=>{
  if(photoWatch&&writingField()===photoWatch.field&&!manualSinceEdit)keepInView(photoWatch.field);
  else stopPhotoWatch();
 };
 const beforePhoto=(event:Event)=>{
  // Do not jump to a focused but intentionally off-screen paragraph.
  const at=(event as CustomEvent<number>).detail,field=writingField();
  const row=field?.closest<HTMLElement>('[data-composer-row]');
  if(manualSinceEdit||!field||!row||!Number.isInteger(at)||Number(row.dataset.composerRow)<at){stopPhotoWatch();return}
  const {ceiling,floor}=bounds(),line=measure(field);
  if(line.top<ceiling-1||line.bottom>floor+1){stopPhotoWatch();return}
  if(photoWatch?.field!==field){
   stopPhotoWatch();
   photoWatch={field,observer:typeof ResizeObserver==='function'?new ResizeObserver(followPhoto):null};
  }
  photoAt=at;
 };
 const afterPhoto=(event:Event)=>{
  if(!photoWatch||photoAt!==(event as CustomEvent<number>).detail)return;
  const row=canvas.querySelector<HTMLElement>('[data-composer-row="'+photoAt+'"].garage-editor-row--image');
  photoAt=null;
  if(!row)return;
  followPhoto();
  // Observe only the just-inserted photo row, briefly. Its decoded image or
  // error fallback can change height after the first synchronous commit.
  if(photoWatch){
   photoWatch.observer?.observe(row);
   window.clearTimeout(photoTimer);
   photoTimer=window.setTimeout(stopPhotoWatch,2200);
  }
 };
 const queue=()=>{if(!frame)frame=requestAnimationFrame(follow)};
 const clearResume=()=>{resumeField=null;window.clearTimeout(resumeTimer)};
 const edited=()=>{manualSinceEdit=false;stopPhotoWatch();editField=document.activeElement;editUntil=performance.now()+450;queue()};
 const cancelManual=()=>{manualSinceEdit=true;stopPhotoWatch();editField=null;editUntil=0;clearResume();cancel()};
 const preview=()=>{previewing=true;cancelManual()};
 const restore=()=>{
  previewing=false;manualSinceEdit=false;clearResume();
  resumeField=document.activeElement;
  resumeTimer=window.setTimeout(clearResume,550);
  queue(); // A user explicitly returned to this caret, even if viewport is still settling.
 };
 const enter=(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.isComposing)edited()};
 window.addEventListener('resize',geometry);viewport.addEventListener('resize',geometry);viewport.addEventListener('scroll',visualPan);canvas.addEventListener('focusout',afterBlur);
 canvas.addEventListener('focusin',focused);
 canvas.addEventListener(COMPOSER_PHOTO_BEFORE,beforePhoto);canvas.addEventListener(COMPOSER_PHOTO_AFTER,afterPhoto);
 canvas.addEventListener('input',edited);
 canvas.addEventListener('compositionend',edited);
 canvas.addEventListener('usd:composer-edit',edited);
 canvas.addEventListener('usd:composer-preview',preview);
 canvas.addEventListener('usd:composer-resume',restore);
 canvas.addEventListener('keydown',enter);
 for(const event of ['pointerdown','touchmove','wheel'])window.addEventListener(event,cancelManual,{capture:true,passive:true});
 return ()=>{
  mounted=false;clearTail();canvas.removeAttribute('data-writing-caret');canvas.removeAttribute('data-writing-keyboard');window.removeEventListener('resize',geometry);viewport.removeEventListener('resize',geometry);viewport.removeEventListener('scroll',visualPan);canvas.removeEventListener('focusout',afterBlur);
  clearResume();cancel();stopPhotoWatch();canvas.removeEventListener('focusin',focused);
  canvas.removeEventListener(COMPOSER_PHOTO_BEFORE,beforePhoto);canvas.removeEventListener(COMPOSER_PHOTO_AFTER,afterPhoto);
  canvas.removeEventListener('usd:composer-edit',edited);
  canvas.removeEventListener('usd:composer-preview',preview);canvas.removeEventListener('usd:composer-resume',restore);canvas.removeEventListener('input',edited);canvas.removeEventListener('compositionend',edited);
  canvas.removeEventListener('keydown',enter);
  for(const event of ['pointerdown','touchmove','wheel'])window.removeEventListener(event,cancelManual,true);
 };
}
