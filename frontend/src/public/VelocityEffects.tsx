import {useEffect} from 'react';

/**
 * Route-independent progressive motion for USD.
 *
 * Uses the browser's native animation API so that content stays visible when
 * JavaScript, IntersectionObserver, or motion preferences prevent animation.
 * The observer never changes business state or modifies interactive controls.
 */
export default function VelocityEffects(){
 useEffect(()=>{
  const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const progress=document.querySelector<HTMLElement>('.usd-scroll-progress');
  let frame=0;
  let revealHome=()=>{};
  const updateProgress=()=>{
   frame=0;
   revealHome();
   if(!progress)return;
   const max=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
   const value=max>0?Math.min(1,Math.max(0,window.scrollY/max)):0;
   progress.style.transform='scaleX('+value.toFixed(4)+')';
  };
  const onScroll=()=>{if(!frame)frame=window.requestAnimationFrame(updateProgress)};
  onScroll();
  window.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('resize',onScroll);

  const seen=new WeakSet<Element>(), homeSeen=new WeakSet<Element>();
  const homeSelectors=[
   '.usd-live .u-next-event:not([data-loading-stage])',
   '.usd-live [data-home-block="latest-results"] > .u-panel:has(.usd-score-row)',
   '.usd-live [data-home-block="records"] > .u-panel:has(.usd-record-spotlight)',
   '.usd-live .u-home-news > .u-panel-heading'
  ].join(',');
  let homeTargets:HTMLElement[]=[];
  // Only a few panels are checked, in the existing scroll frame. The first
  // screen stays static, and this does not depend on observer delivery in Safari.
  revealHome=()=>{
   if(!homeTargets.length||reduce?.matches||window.scrollY<48)return;
   const edge=window.innerHeight-60;
   const ready=homeTargets.filter(el=>{
    if(!el.isConnected||!el.animate||homeSeen.has(el))return false;
    const rect=el.getBoundingClientRect();
    return rect.top>=96&&rect.top<edge&&rect.bottom>96;
   });
   for(const el of ready){
    homeSeen.add(el);
    if(el.matches(':focus-within'))continue;
    el.animate([{opacity:.94,transform:'translateY(8px)'},{opacity:1,transform:'none'}],
     {duration:260,easing:'cubic-bezier(.2,.7,.2,1)'});
   }
   if(ready.length)homeTargets=homeTargets.filter(el=>!homeSeen.has(el));
  };
  const selectors=[
   '.usd-live .p-news-card:not(.u-home-news *)',
   '.usd-live .public-stage-card',
   '.usd-live .public-result-card',
   '.usd-live .public-record-card',
   '.usd-live .p-person-card',
   '.usd-live .p-team-card',
   '.usd-live .p-car-card',
   '.usd-member .participant-section',
   '.usd-member .participant-car-card',
   '.usd-member .registration-card',
   '.usd-member .participant-journey li',
   '.app-shell .content > .page > .panel'
  ].join(',');
  let observer:IntersectionObserver|null=null;
  if(typeof IntersectionObserver==='function')observer=new IntersectionObserver(entries=>{
   for(const entry of entries){
    if(!entry.isIntersecting)continue;
    const element=entry.target as HTMLElement;
    observer?.unobserve(element);
    if(!element.isConnected||reduce?.matches||!element.animate)continue;
    element.animate([
     {opacity:.74,transform:'translate3d(0,18px,0)'},
     {opacity:1,transform:'translate3d(0,0,0)'}
    ],{duration:520,easing:'cubic-bezier(.2,.7,.2,1)',iterations:1});
   }
  },{threshold:.07,rootMargin:'0px 0px -16px 0px'});

  const scan=()=>{
   homeTargets=[...document.querySelectorAll<HTMLElement>(homeSelectors)].filter(el=>!homeSeen.has(el));
   for(const element of document.querySelectorAll<HTMLElement>(selectors)){
    if(seen.has(element)||element.closest('.u-home-content'))continue;
    seen.add(element);
    observer?.observe(element);
   }
  };
  let scanFrame=0;
  const scheduleScan=()=>{
   if(scanFrame)return;
   scanFrame=requestAnimationFrame(()=>{scanFrame=0;scan();onScroll()});
  };
  scan();
  window.addEventListener('usd:home-content-ready',scan);
  const root=document.getElementById('root');
  const mutations=root?new MutationObserver(scheduleScan):null;
  if(root)mutations?.observe(root,{childList:true,subtree:true});
  return()=>{
   window.removeEventListener('scroll',onScroll);
   window.removeEventListener('resize',onScroll);
   window.removeEventListener('usd:home-content-ready',scan);
   if(frame)cancelAnimationFrame(frame);
   if(scanFrame)cancelAnimationFrame(scanFrame);
   mutations?.disconnect();
   observer?.disconnect();
  };
 },[]);
 return <div className="usd-scroll-progress" aria-hidden="true"/>;
}
