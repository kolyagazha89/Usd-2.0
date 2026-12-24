import {useEffect} from 'react';
import {observeMemberSoftKeyboard} from './member-soft-keyboard';
import {memberFocusScrollDelta} from './member-focus-geometry';

const portalSelector='.participant-portal.usd-member';
const textSelector='input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="hidden"]):not([type="file"]),textarea,select,[contenteditable="true"]';
const actionSelector='a[href],button,input,summary,[tabindex],[role="button"],[role="link"]';
const mobileDockSelector='body > .participant-dock-viewport > .participant-tabs';

function focusNeedsCorrection(node:HTMLElement){
 if(!node.closest(portalSelector))return false;
 // Text controls still need the existing keyboard-resize correction after a
 // tap. Other controls should only scroll for keyboard-style focus on mobile.
 return node.matches(textSelector)||(window.matchMedia?.('(max-width:760px)').matches&&node.matches(actionSelector)&&node.matches(':focus-visible'));
}

function visibleRect(element:Element|null|undefined){
 if(!element||getComputedStyle(element).visibility==='hidden')return;
 const rect=element.getBoundingClientRect();
 return rect.height>0?rect:undefined;
}


/** Correct native focus scrolling after layout, including a keyboard-driven
 * visual viewport resize. Never pin the page to the focused element on scroll. */
export function useMemberFocusVisibility(){
 useEffect(()=>{
  if(typeof window==='undefined'||typeof window.requestAnimationFrame!=='function')return;
  const stopKeyboard=observeMemberSoftKeyboard(node=>Boolean(node?.closest(portalSelector)&&node.matches(textSelector)));
  let frame=0;
  const viewport=window.visualViewport;
  const cancel=()=>{if(frame)window.cancelAnimationFrame(frame);frame=0};
  const correct=()=>{
   frame=0;
   const field=document.activeElement;
   if(!(field instanceof HTMLElement)||!focusNeedsCorrection(field))return;
   // The manuscript follows the actual insertion line, not the entire textarea.
   // Do not counteract that change with a second frame after focus/resize.
   if(field.closest('[data-writing-keyboard]'))return;
   const portal=field.closest(portalSelector);
   const header=visibleRect(portal?.querySelector('.participant-portal-header'));
   const dock=visibleRect(document.querySelector(mobileDockSelector));
   const notice=visibleRect(document.querySelector('.cookie-notice'));
   const top=viewport?.offsetTop??0,bottom=top+(viewport?.height??window.innerHeight);
   const delta=memberFocusScrollDelta(field.getBoundingClientRect(),{top,bottom},header?.bottom??top,Math.min(dock?.top??bottom,notice?.top??bottom));
   if(Math.abs(delta)>1)window.scrollBy({top:delta,behavior:'instant'});
  };
  const schedule=()=>{
   cancel();
   // Let native focus scrolling and the focus-dependent CSS finish first.
   frame=window.requestAnimationFrame(()=>{frame=window.requestAnimationFrame(correct)});
  };
  const onFocus=(event:FocusEvent)=>{
   if(event.target instanceof HTMLElement&&focusNeedsCorrection(event.target))schedule();
  };
  // A deferred correction for a text field must not move the page under
  // a tapped action. A newly focused input schedules its own correction.
  document.addEventListener('pointerdown',cancel,true);
  document.addEventListener('focusin',onFocus);
  window.addEventListener('resize',schedule);
  viewport?.addEventListener('resize',schedule);
  return()=>{
   cancel();stopKeyboard();
   document.removeEventListener('focusin',onFocus);
   document.removeEventListener('pointerdown',cancel,true);
   window.removeEventListener('resize',schedule);
   viewport?.removeEventListener('resize',schedule);
  };
 },[]);
}
