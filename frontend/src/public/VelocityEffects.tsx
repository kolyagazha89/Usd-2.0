import {useEffect} from 'react';

/** The reading-progress accent is independent of panel visibility. */
export default function VelocityEffects(){
 useEffect(()=>{
  const progress=document.querySelector<HTMLElement>('.usd-scroll-progress');
  if(!progress)return;
  let frame=0;
  const update=()=>{
   frame=0;
   const max=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
   const ratio=max>0?Math.min(1,Math.max(0,window.scrollY/max)):0;
   progress.style.transform='scaleX('+ratio.toFixed(4)+')';
  };
  const measure=()=>{if(!frame)frame=requestAnimationFrame(update)};
  const root=document.getElementById('root');
  const observer=root&&typeof ResizeObserver==='function'?new ResizeObserver(measure):null;
  if(root)observer?.observe(root);
  measure();
  window.addEventListener('scroll',measure,{passive:true});
  window.addEventListener('resize',measure);
  return()=>{
   window.removeEventListener('scroll',measure);
   window.removeEventListener('resize',measure);
   observer?.disconnect();
   if(frame)cancelAnimationFrame(frame);
  };
 },[]);
 return <div className="usd-scroll-progress" aria-hidden="true"/>;
}
