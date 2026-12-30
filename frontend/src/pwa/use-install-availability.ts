import {useSyncExternalStore} from 'react';
import {isVenueLan} from '../venue-runtime';
import {installPlatform,installedInDocument,mediaMatches,shouldOfferManualInstall,standaloneMode,subscribeInstallPrompt,manualInstallRoute} from './install-hint-model';
const mobileQuery='(max-width: 600px) and (pointer: coarse)';
export function installHintStorage(){try{return window.localStorage;}catch{return null;}}
function viewportState(){const nav=navigator as Navigator&{userAgentData?:{mobile?:boolean}};return {
 platform:installPlatform(nav.userAgent,nav.platform,nav.maxTouchPoints,nav.userAgentData?.mobile),mobile:mediaMatches(window,mobileQuery),
 standalone:standaloneMode(window),secure:window.isSecureContext,online:navigator.onLine!==false,lan:isVenueLan(),
 };}
function subscribeViewport(notify:()=>void){const queries=typeof window.matchMedia==='function'?[mobileQuery,'(display-mode: standalone)','(display-mode: fullscreen)','(display-mode: window-controls-overlay)'].map(q=>window.matchMedia(q)):[];
 queries.forEach(q=>{if(typeof q.addEventListener==='function')q.addEventListener('change',notify);else q.addListener?.(notify)});window.addEventListener('online',notify);window.addEventListener('offline',notify);window.addEventListener('pageshow',notify);
 return()=>{queries.forEach(q=>{if(typeof q.removeEventListener==='function')q.removeEventListener('change',notify);else q.removeListener?.(notify)});window.removeEventListener('online',notify);window.removeEventListener('offline',notify);window.removeEventListener('pageshow',notify);};}
const viewportSnapshot=()=>JSON.stringify(viewportState());
export function useInstallViewport(){return JSON.parse(useSyncExternalStore(subscribeViewport,viewportSnapshot,()=>'{"platform":null,"mobile":false}')) as ReturnType<typeof viewportState>;}
// A persisted installed marker suppresses automation, not the manual recovery
// entry: a regular browser cannot reliably detect a later uninstall.
export function useInstallInstalled(){return useSyncExternalStore(subscribeInstallPrompt,installedInDocument,()=>false);}
export function useManualInstallAvailable(path:string){const viewport=useInstallViewport(),installed=useInstallInstalled();return shouldOfferManualInstall({...viewport,installed,route:manualInstallRoute(path)});}
export const manualInstallEvent='usd:pwa-manual-install';
export function requestManualInstall(returnFocus:HTMLElement|null){window.dispatchEvent(new CustomEvent(manualInstallEvent,{detail:returnFocus}));}
