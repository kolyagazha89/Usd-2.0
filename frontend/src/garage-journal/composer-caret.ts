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

export function followComposerEdits(canvas:HTMLElement){
 if(!window.visualViewport)return ()=>{};
 let frame=0,normalHeight=window.innerHeight,width=window.innerWidth,tail:HTMLDivElement|null=null;
 let previewing=false,resumeField:Element|null=null,resumeTimer=0,editField:Element|null=null,editUntil=0;
 const viewport=window.visualViewport;
 canvas.setAttribute('data-writing-caret','');
 const keyboardOpen=()=>memberSoftKeyboardOpen(navigator.maxTouchPoints>0||window.matchMedia('(pointer: coarse)').matches,canvas.contains(document.activeElement),Math.max(normalHeight,window.innerHeight),viewport.height,viewport.scale);
 const clearTail=()=>{tail?.remove();tail=null};
 const geometry=()=>{
  if(window.innerWidth!==width||!previewing&&!resumeField&&!canvas.contains(document.activeElement)){
   width=window.innerWidth;normalHeight=window.innerHeight;
  }else normalHeight=Math.max(normalHeight,window.innerHeight);
  const open=keyboardOpen();canvas.toggleAttribute('data-writing-keyboard',open);if(!open)clearTail();
  if(open&&(resumeField===document.activeElement||editField===document.activeElement&&performance.now()<editUntil))queue();
 };
 let mounted=true;
 const afterBlur=()=>queueMicrotask(()=>{if(mounted)geometry()});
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
 const follow=()=>{
  frame=0;
  const vp=window.visualViewport,field=document.activeElement;
  if(!vp||vp.scale!==1||!canvas.contains(field)||!(field instanceof HTMLTextAreaElement||field instanceof HTMLInputElement))return;
  // Unlike desktop resize (and pinch zoom), an on-screen keyboard removes
  // a substantial part of the layout viewport from the visual viewport.
  if(!keyboardOpen())return;
  canvas.setAttribute('data-writing-keyboard','');
  // Keep the current line in the writing area, with room for the next lines
  // and native accessory controls that an embedded browser may not report.
  const toolbar=canvas.querySelector<HTMLElement>('[data-writing-toolbar]');
  const toolbarBottom=toolbar?.getBoundingClientRect().bottom??0;
  const ceiling=Math.max(vp.offsetTop+Math.min(56,vp.height*.12),Math.min(vp.offsetTop+vp.height*.35,toolbarBottom+8));
  const floor=vp.offsetTop+vp.height-Math.min(152,vp.height*.36)-6; // Keep the whole line clear, including descent below the active glyph.
  const rect=field.getBoundingClientRect();
  if(rect.top>=ceiling&&rect.bottom<=floor)return;
  const line=field instanceof HTMLTextAreaElement?lineInField(field):rect;
  const delta=line.bottom>floor?Math.ceil(line.bottom-floor):line.top<ceiling?Math.floor(line.top-ceiling):0;
  if(delta)shift(delta);
 };
 const queue=()=>{if(!frame)frame=requestAnimationFrame(follow)};
 const clearResume=()=>{resumeField=null;window.clearTimeout(resumeTimer)};
 const edited=()=>{editField=document.activeElement;editUntil=performance.now()+450;queue()};
 const cancelManual=()=>{editField=null;editUntil=0;clearResume();cancel()};
 const preview=()=>{previewing=true;cancelManual()};
 const restore=()=>{
  previewing=false;clearResume();
  resumeField=document.activeElement;
  resumeTimer=window.setTimeout(clearResume,550);
  queue(); // A user explicitly returned to this caret, even if viewport is still settling.
 };
 const enter=(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.isComposing)edited()};
 window.addEventListener('resize',geometry);viewport.addEventListener('resize',geometry);canvas.addEventListener('focusout',afterBlur);
 canvas.addEventListener('input',edited);
 canvas.addEventListener('compositionend',edited);
 canvas.addEventListener('usd:composer-edit',edited);
 canvas.addEventListener('usd:composer-preview',preview);
 canvas.addEventListener('usd:composer-resume',restore);
 canvas.addEventListener('keydown',enter);
 for(const event of ['pointerdown','touchmove','wheel'])window.addEventListener(event,cancelManual,{capture:true,passive:true});
 return ()=>{
  mounted=false;clearTail();canvas.removeAttribute('data-writing-caret');canvas.removeAttribute('data-writing-keyboard');window.removeEventListener('resize',geometry);viewport.removeEventListener('resize',geometry);canvas.removeEventListener('focusout',afterBlur);
  clearResume();cancel();canvas.removeEventListener('usd:composer-edit',edited);
  canvas.removeEventListener('usd:composer-preview',preview);canvas.removeEventListener('usd:composer-resume',restore);canvas.removeEventListener('input',edited);canvas.removeEventListener('compositionend',edited);
  canvas.removeEventListener('keydown',enter);
  for(const event of ['pointerdown','touchmove','wheel'])window.removeEventListener(event,cancelManual,true);
 };
}
