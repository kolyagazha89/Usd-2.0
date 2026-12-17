import {useEffect,useLayoutEffect,useRef} from 'react';
import {observeHeaderSize} from './header-size';

export function useHeaderSize(property:'--usd-public-header-size'|'--usd-member-header-size'){
 const ref=useRef<HTMLElement>(null);
 useLayoutEffect(()=>{
  if(ref.current)return observeHeaderSize(ref.current,property);
 },[property]);
 // Public and member headers share the frosted surface, not their layout.
 useEffect(()=>{
  const header=ref.current;
  const mobile=window.matchMedia?.(property==='--usd-member-header-size'?'(max-width:760px)':'(max-width:740px)');
  if(!header||!mobile)return;
  let scrolled=false;
  const measure=()=>{
   const page=document.scrollingElement??document.documentElement;
   const y=Math.max(0,page.scrollTop);
   const next=mobile.matches&&(scrolled?y>30:y>=52);
   if(next!==scrolled){scrolled=next;header.toggleAttribute('data-header-scrolled',next)}
  };
  const viewportChanged=()=>{
   // The optional mobile paint must not block first render or load on desktop.
   header.toggleAttribute('data-header-glass',mobile.matches);
   if(mobile.matches){
    void import('../public/mobile-header-glass.css').catch(()=>undefined);
    window.addEventListener('scroll',measure,{passive:true});
   }else window.removeEventListener('scroll',measure);
   measure();
  };
  viewportChanged();
  mobile.addEventListener?.('change',viewportChanged);
  return ()=>{
   window.removeEventListener('scroll',measure);
   mobile.removeEventListener?.('change',viewportChanged);
   header.removeAttribute('data-header-glass');
   header.removeAttribute('data-header-scrolled');
  };
 },[property]);
 return ref;
}
