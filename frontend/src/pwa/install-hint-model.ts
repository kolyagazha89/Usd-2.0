export const INSTALL_HINT_KEY='usd_pwa_install_hint_v1';
export const DISMISS_DAYS=14;
export type InstallPlatform='ios'|'android'|null;
export type InstallHintRecord={until:number;installed?:true};
export type InstallPromptEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>};
const DAY=86400000;
export function installPlatform(ua:string,platform:string,touchPoints:number,mobileHint=false):InstallPlatform{
 if(/iPhone|iPod/.test(ua)||/iPad/.test(ua)||(platform==='MacIntel'&&touchPoints>1))return 'ios';
 if(/Android/i.test(ua)&&(/Mobile/i.test(ua)||mobileHint))return 'android';
 return null;
}
// Until scoped sporting reads are enabled, only the legacy RU URL can offer
// installation. Do not overlay a blocked/invalid sporting context with a guide.
const installScopeSupported=(params:URLSearchParams)=>{if(Array.from(params.keys()).some(key=>key!=='scope'&&/^scope(?:$|\[|\.)/i.test(key)))return false;const scopes=params.getAll('scope');return scopes.length===0||(scopes.length===1&&scopes[0]==='RU');};
const installPathParts=(path:string)=>{const [clean,query='']=path.split('#')[0].split('?');return {clean,params:new URLSearchParams(query)};};
export function installRoute(path:string,loggedIn:boolean){
 const {clean,params}=installPathParts(path);if(!installScopeSupported(params))return false;
 if(clean==='/participant'&&loggedIn)return !params.get('tab')||params.get('tab')==='overview';
 // Keep editorial/cabinet/registration tools outside a floating suggestion.
 if(['cabinet','apply','edit','register','registration','write','preview','checkout','new','draft'].some(key=>params.has(key))||['write','edit','compose','new','draft-preview'].includes(params.get('view')??''))return false;
 return /^\/(?:$|(?:stages|results|records|hall-of-fame|participants|teams|cars|news|partners|about|contacts|usd-pro|wiki)(?:\/[^/?#]+)?\/?$)/.test(clean)||/^\/usd-pro\/[^/?#]+\/works\/[^/?#]+\/?$/.test(clean);
}
/** The menu is an intentional action, not an automatic suggestion. Keep it on
 * additional read-only public pages, but never interrupt a write flow. */
export function manualInstallRoute(path:string){
 if(installRoute(path,false))return true;
 const {clean,params}=installPathParts(path);if(!installScopeSupported(params))return false;
 if(['cabinet','apply','edit','register','registration','write','preview','checkout','new','draft'].some(key=>params.has(key))||['write','edit','compose','new','draft-preview'].includes(params.get('view')??''))return false;
 return /^\/(?:rules|documents|privacy|terms|consent|equipment|tools)(?:\/[^/?#]+)?\/?$/.test(clean);
}
export function shouldOfferManualInstall(input:{platform:InstallPlatform;mobile:boolean;standalone:boolean;secure:boolean;online:boolean;lan:boolean;route:boolean;installed:boolean}){
 return Boolean(input.platform&&input.mobile&&!input.standalone&&input.secure&&input.online&&!input.lan&&input.route&&!input.installed);
}
// The install hint is optional: webviews and nonvisual DOMs without a media
// query API must fail closed instead of preventing the rest of USD from rendering.
export function mediaMatches(win:Pick<Window,'matchMedia'>,query:string){
 return typeof win.matchMedia==='function'&&win.matchMedia(query).matches===true;
}
export function standaloneMode(win:Pick<Window,'matchMedia'|'navigator'>){
 return (['standalone','fullscreen','window-controls-overlay'].some(mode=>mediaMatches(win,`(display-mode: ${mode})`)))||
  (win.navigator as Navigator&{standalone?:boolean}).standalone===true;
}
export function readInstallHint(storage:Pick<Storage,'getItem'>|null,now=Date.now()):InstallHintRecord|null{
 try{const value=JSON.parse(storage?.getItem(INSTALL_HINT_KEY)??'null');
  if(value?.installed===true)return {until:0,installed:true};
  return typeof value?.until==='number'&&Number.isFinite(value.until)&&value.until>now&&value.until<=now+DISMISS_DAYS*DAY?{until:value.until}:null;
 }catch{return null;}
}
export function closedInstallHint(now=Date.now(),installed=false):InstallHintRecord{return installed?{until:0,installed:true}:{until:now+DISMISS_DAYS*DAY};}
export function writeInstallHint(storage:Pick<Storage,'setItem'>|null,record:InstallHintRecord){try{storage?.setItem(INSTALL_HINT_KEY,JSON.stringify(record));}catch{/* private browser storage is optional */}}
export function shouldShowInstallHint(input:{platform:InstallPlatform;mobile:boolean;standalone:boolean;secure:boolean;online:boolean;lan:boolean;route:boolean;suppressed:boolean}){
 return Boolean(input.platform&&input.mobile&&!input.standalone&&input.secure&&input.online&&!input.lan&&input.route&&!input.suppressed);
}
// beforeinstallprompt may arrive before React finishes restoring the session.
// Capture once per document, hold the native prompt in memory, never persistence.
let deferred:InstallPromptEvent|null=null,installedThisDocument=false,initialized=false;
const listeners=new Set<()=>void>();
const changed=()=>listeners.forEach(listener=>listener());
export function captureInstallPrompt(){
 if(initialized||typeof window==='undefined')return;initialized=true;
 window.addEventListener('beforeinstallprompt',event=>{
  const nav=navigator as Navigator&{userAgentData?:{mobile?:boolean}};
  if(!installPlatform(nav.userAgent,nav.platform,nav.maxTouchPoints,nav.userAgentData?.mobile)||standaloneMode(window)||!mediaMatches(window,'(max-width: 600px)'))return;
  const prompt=event as InstallPromptEvent;
  if(typeof prompt.prompt!=='function'||!prompt.userChoice)return;
  prompt.preventDefault();deferred=prompt;changed();
 });
 window.addEventListener('appinstalled',()=>{installedThisDocument=true;deferred=null;try{writeInstallHint(window.localStorage,closedInstallHint(Date.now(),true));}catch{}changed();});
}
export function subscribeInstallPrompt(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
export const installPromptAvailable=()=>Boolean(deferred);
export const installedInDocument=()=>installedThisDocument;
export function takeInstallPrompt(){const prompt=deferred;deferred=null;changed();return prompt;}
