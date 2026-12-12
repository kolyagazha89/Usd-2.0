import {useEffect, useState} from 'react';
import {logoHaptic} from './logo-haptics';
import {HERO_EMBLEM, HERO_EMBLEM_SIZES, HERO_EMBLEM_SRCSET} from './hero-emblem';

export function HeroEmblem({active=true}:{active?:boolean}) {
 const [artworkReady,setArtworkReady]=useState(false);
 const [impulse,setImpulse]=useState(0);
 const [showImpulse,setShowImpulse]=useState(false);

 useEffect(()=>{
  if(!impulse)return;
  const timer=window.setTimeout(()=>setShowImpulse(false),650);
  return()=>window.clearTimeout(timer);
 },[impulse]);

 // The original artwork stays mounted: no timed replacement with a different mark.
 return <button type="button" className="u-stage-emblem usd-hero-emblem"
  data-hero-ready={active&&artworkReady?'':undefined} aria-label="Запустить визуальный импульс USD" onClick={event=>{
   setShowImpulse(true);setImpulse(count=>count+1);
   logoHaptic(navigator,event.isTrusted,window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??true);
  }}>
  <span className="usd-hero-emblem-visual">
   <img className="usd-hero-emblem-art" fetchPriority="high" src={HERO_EMBLEM} srcSet={HERO_EMBLEM_SRCSET}
    sizes={HERO_EMBLEM_SIZES} width={529} height={474} alt="" onLoad={()=>setArtworkReady(true)}/>
   {showImpulse&&<span key={impulse} className="usd-hero-impulse" aria-hidden="true"/>}
  </span>
 </button>;
}
