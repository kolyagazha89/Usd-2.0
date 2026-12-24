import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import {logoHaptic} from './logo-haptics';
import {HERO_EMBLEM, HERO_EMBLEM_SIZES, HERO_EMBLEM_SRCSET} from './hero-emblem';

const DesktopScene=lazy(()=>import('./LogoShowcase'));
const desktopMotion='(min-width: 1024px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';

function EntranceAtmosphere(){
 return <span className="usd-emblem-atmosphere" aria-hidden="true">
  <span className="usd-emblem-glow"/>
  <span className="usd-emblem-smoke"/>
  <svg className="usd-emblem-lightning" viewBox="0 0 530 474" fill="none">
   <path d="M37 78l60 43-27 21 86 41-24 19 52 45m374-144-111 39 15 25-74 27 16 22-53 53" />
   <path d="M112 149l-30 6-20 23m94 6 29-8 22 17m240-51 26 3 22 19m-107 30-28-3-18 25" />
  </svg>
 </span>;
}

export function HeroEmblem({active=true}:{active?:boolean}) {
 const host=useRef<HTMLButtonElement>(null);
 const [artworkReady,setArtworkReady]=useState(false);
 const [sceneEnabled,setSceneEnabled]=useState(false);
 const [sceneReady,setSceneReady]=useState(false);
 const [impulse,setImpulse]=useState(0);
 const [showImpulse,setShowImpulse]=useState(false);

 useEffect(()=>{
  if(!active||!artworkReady||typeof matchMedia!=='function')return;
  const motion=matchMedia(desktopMotion);
  const device=navigator as Navigator&{connection?:{saveData?:boolean};deviceMemory?:number};
  const sync=()=>setSceneEnabled(motion.matches&&!device.connection?.saveData&&(device.deviceMemory??4)>=4);
  sync();motion.addEventListener('change',sync);
  return()=>motion.removeEventListener('change',sync);
 },[active,artworkReady]);

 useEffect(()=>{
  if(!impulse)return;
  const timer=window.setTimeout(()=>setShowImpulse(false),650);
  return()=>window.clearTimeout(timer);
 },[impulse]);

 const ready=active&&artworkReady;
 const showScene=ready&&sceneEnabled;
 return <button ref={host} type="button" className="u-stage-emblem usd-hero-emblem"
  data-hero-ready={ready?'':undefined} data-scene-ready={showScene&&sceneReady?'':undefined}
  aria-label="Запустить визуальный импульс USD" onClick={event=>{
   setShowImpulse(true);setImpulse(count=>count+1);
   logoHaptic(navigator,event.isTrusted,window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??true);
  }}>
  <span className="usd-hero-emblem-visual">
   {ready&&<EntranceAtmosphere/>}
   <img className="usd-hero-emblem-art" fetchPriority="high" src={HERO_EMBLEM} srcSet={HERO_EMBLEM_SRCSET}
    sizes={HERO_EMBLEM_SIZES} width={529} height={474} alt="" onLoad={()=>setArtworkReady(true)}/>
   {showScene&&<Suspense fallback={null}><DesktopScene host={host} active={showScene} impulse={impulse} onReady={setSceneReady}/></Suspense>}
   {showImpulse&&<span key={impulse} className="usd-hero-impulse" aria-hidden="true"/>}
  </span>
 </button>;
}
