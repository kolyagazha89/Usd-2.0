/** Focus is not evidence of a software keyboard: Tab and physical keyboards
 * leave the visual viewport intact. Ignore pinch zoom and browser toolbar travel. */
export function memberSoftKeyboardOpen(touch:boolean,editable:boolean,layoutHeight:number,visibleHeight:number,scale:number){
 return touch&&editable&&Math.abs(scale-1)<0.05&&layoutHeight-visibleHeight>=120;
}
export function observeMemberSoftKeyboard(editable:(node:Element|null)=>boolean){
 const viewport=window.visualViewport;
 let width=window.innerWidth,normalHeight=window.innerHeight;
 const sync=()=>{
  const focused=editable(document.activeElement);
  if(width!==window.innerWidth||!focused){
   width=window.innerWidth;
   normalHeight=window.innerHeight;
  }
  const open=Boolean(viewport&&memberSoftKeyboardOpen(navigator.maxTouchPoints>0,focused,
   Math.max(window.innerHeight,normalHeight),viewport.height,viewport.scale));
  document.body.toggleAttribute('data-member-soft-keyboard',open);
 };
 // On mobile the keyboard can change only visualViewport. Watching focus-out
 // also restores chrome even when visualViewport does not dispatch on blur.
 window.addEventListener('resize',sync);
 viewport?.addEventListener('resize',sync);
 document.addEventListener('focusin',sync);
 document.addEventListener('focusout',syncAfterBlur);
 function syncAfterBlur(){queueMicrotask(syncIfActive)}
 let active=true;
 function syncIfActive(){if(active)sync()}
 sync();
 return()=>{
  active=false;
  window.removeEventListener('resize',sync);
  viewport?.removeEventListener('resize',sync);
  document.removeEventListener('focusin',sync);
  document.removeEventListener('focusout',syncAfterBlur);
  document.body.removeAttribute('data-member-soft-keyboard');
 };
}
