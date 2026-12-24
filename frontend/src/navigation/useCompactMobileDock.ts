import {useEffect,useRef} from 'react';

export function clampMobileDockScroll(y:number,scrollHeight:number,viewportHeight:number){
 return Math.max(0,Math.min(y,Math.max(0,scrollHeight-viewportHeight)));
}

// Only the painted surface changes. Layout, focus and touch areas stay fixed.
export function useCompactMobileDock(viewport:string,enabled=true){
 const ref=useRef<HTMLElement>(null);
 useEffect(()=>{
  const dock=ref.current;
  if(!enabled||!dock||!window.matchMedia)return;
  // Reduced motion skips the transition in CSS, not the compact layout.
  const media=window.matchMedia(viewport);
  const position=()=>{
   const page=document.scrollingElement??document.documentElement;
   // Safari's elastic scroll reports positions beyond both document edges.
   return clampMobileDockScroll(window.scrollY,page.scrollHeight,page.clientHeight);
  };
  let frame=0,last=position(),anchor=last,direction=0,compact=false;
  const paint=(next:boolean)=>{
   if(next===compact)return;
   compact=next;
   if(next)dock.dataset.dockCompact='true';
   else delete dock.dataset.dockCompact;
  };
  const measure=()=>{
   frame=0;
   const y=position(),delta=y-last;
   if(!media.matches||y<=40){
    paint(false);last=y;anchor=y;direction=0;return;
   }
   if(!delta)return;
   const nextDirection=Math.sign(delta);
   if(nextDirection!==direction){direction=nextDirection;anchor=last;}
   const distance=y-anchor;
   if(y>=72&&distance>=16)paint(true);
   else if(distance<=-14)paint(false);
   last=y;
  };
  const scroll=()=>{if(media.matches&&!frame)frame=window.requestAnimationFrame(measure)};
  const reset=()=>{
   if(frame)window.cancelAnimationFrame(frame);
   frame=0;last=position();anchor=last;direction=0;paint(false);
  };
  window.addEventListener('scroll',scroll,{passive:true});
  media.addEventListener('change',reset);
  return ()=>{
   window.removeEventListener('scroll',scroll);
   media.removeEventListener('change',reset);
   reset();
  };
 },[viewport,enabled]);
 return ref;
}
