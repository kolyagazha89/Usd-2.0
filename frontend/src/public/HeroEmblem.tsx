import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import {logoHaptic} from './logo-haptics';
import {HERO_EMBLEM, HERO_EMBLEM_SIZES, HERO_EMBLEM_SRCSET} from './hero-emblem';

const LogoSurface=lazy(()=>import('./LogoShowcase'));

export function HeroEmblem({active=true}:{active?:boolean}) {
 const host=useRef<HTMLButtonElement>(null);
 const [renderScene,setRenderScene]=useState(false);
 const [ready,setReady]=useState(false);
 const [impulse,setImpulse]=useState(0);
 const [showImpulse,setShowImpulse]=useState(false);

 useEffect(()=>{
  if(!impulse)return;
  const timer=window.setTimeout(()=>setShowImpulse(false),650);
  return()=>window.clearTimeout(timer);
 },[impulse]);

 useEffect(()=>{
  if(!active||typeof window.matchMedia!=='function')return;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const small=window.matchMedia('(max-width: 740px)');
  const device=navigator as Navigator&{connection?:{saveData?:boolean};deviceMemory?:number};
  if(device.connection?.saveData||(device.deviceMemory!==undefined&&device.deviceMemory<4))return;
  let timer:number|undefined;
  const schedule=()=>{
   window.clearTimeout(timer);
   if(motion.matches||small.matches){setRenderScene(false);return}
   timer=window.setTimeout(()=>setRenderScene(true),2500);
  };
  schedule();
  motion.addEventListener('change',schedule);
  small.addEventListener('change',schedule);
  return()=>{
   window.clearTimeout(timer);
   motion.removeEventListener('change',schedule);
   small.removeEventListener('change',schedule);
  };
 },[active]);

 return <button ref={host} type="button" className={'u-stage-emblem usd-hero-emblem'+(active&&ready&&renderScene?' is-webgl':'')}
  data-hero-ready={active?'':undefined} aria-label="Запустить визуальный импульс USD" onClick={event=>{
   setShowImpulse(true);setImpulse(count=>count+1);
   logoHaptic(navigator,event.isTrusted,window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??true);
  }}>
  <span className="usd-hero-emblem-visual">
   <img className="usd-hero-emblem-art" fetchPriority="high" src={HERO_EMBLEM} srcSet={HERO_EMBLEM_SRCSET}
    sizes={HERO_EMBLEM_SIZES} width={529} height={474} alt=""/>
   {active&&renderScene&&<Suspense fallback={null}><LogoSurface host={host} active={active} impulse={impulse} onReady={setReady}/></Suspense>}
   {showImpulse&&<span key={impulse} className="usd-hero-impulse" aria-hidden="true"/>}
  </span>
 </button>;
}
