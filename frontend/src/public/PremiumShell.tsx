import {sportingSelectionForRoute,scopedSportHref,type SportingCapability,type SportingScope} from './sporting-context';
import {lazy,Suspense,useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {useCompactMobileDock} from '../navigation/useCompactMobileDock';
import {useHeaderSize} from '../navigation/useHeaderSize';
import {Home,CalendarDays,BarChart3,UserRound,Trophy,Users,Newspaper,BookOpen,Handshake,Car,Info,Phone,FileText,ShoppingBag,Calculator,Speaker} from 'lucide-react';
import PublicNavigation from '../navigation/PublicNavigation';
import {hasAdminPanelAccess} from '../navigation/accountAccess';
import {Link,PremiumNavigation,PremiumPlaceholders,type PhotoPlaceholders} from './PremiumUI';
import type {User} from '../api';
import {getPublicMediaApiBase} from './public-entity-photo-url';
import {canonicalForRoute,DEFAULT_SOCIAL_IMAGE,openGraphImageUrl,publicBrandingAssetUrl,publicImageAssetUrl,socialTitleForRoute,environmentTitle,robotsDirective,SYNTHETIC_CANDIDATE_ORIGIN} from './metadata-model';
import {publicSeoMetadata,structuredDataForPage,type SeoStage} from './seo-model';
import {footerPublicNavigationGroups,mobileDockNavigationItems} from './navigation-model';
const SportingContextSwitch=lazy(()=>import('./SportingContextSwitch').then(module=>({default:module.SportingContextSwitch})));
const DOCK_ICONS:Record<string,typeof Home>={'/':Home,'/stages':CalendarDays,'/results':BarChart3,'/records':Trophy,'/participants':UserRound,'/teams':Users,'/news':Newspaper,'/rules':BookOpen,'/documents':FileText,'/partners':Handshake,'/cars':Car,'/market':ShoppingBag,'/tools':Calculator,'/equipment':Speaker,'/about':Info,'/contacts':Phone};
const dockRouteActive=(route:string,path:string)=>route===path||(path!=='/'&&route.startsWith(path+'/'));

const FALLBACK_LOGO='/usd/usd-emblem-192.webp';
function BrandingLogo({logoUrl,mobileLogoUrl,alt,lazy=false}:{logoUrl?:string;mobileLogoUrl?:string;alt:string;lazy?:boolean}){
 const [failed,setFailed]=useState(false);
 const apiBase=getPublicMediaApiBase();
 const logo=publicBrandingAssetUrl(logoUrl,location.origin,FALLBACK_LOGO,apiBase);
 const mobile=mobileLogoUrl?publicBrandingAssetUrl(mobileLogoUrl,location.origin,FALLBACK_LOGO,apiBase):'';
 useEffect(()=>setFailed(false),[logo,mobile]);
 const fallback=publicImageAssetUrl('',location.origin,FALLBACK_LOGO);
 return <picture>{!failed&&mobile&&<source media="(max-width: 680px)" srcSet={mobile}/>}<img className="u-logo" src={failed?fallback:logo} alt={alt} loading={lazy?'lazy':'eager'} width="529" height="474" onError={()=>setFailed(true)}/></picture>;
}
export function PremiumHeader({route,go,user,items,settings,sportingCapability}:{route:string;go:(p:string)=>void;user?:User|null;items:string[][];settings:any;sportingCapability?:SportingCapability|null}){
 const headerRef=useHeaderSize('--usd-public-header-size');
 const account=user?'/participant':'/login';
 const adminPath=hasAdminPanelAccess(user)?'/admin':undefined;
 const previousScope=useRef<SportingScope|null>(null);
 const selection=sportingCapability?sportingSelectionForRoute(route,sportingCapability,previousScope.current):null,scope=selection?.code??null;
 useEffect(()=>{previousScope.current=scope},[scope]);
 const scopedHref=(href:string)=>scope?scopedSportHref(href,scope,sportingCapability??null):href;
 return <><a className="u-skip" href="#public-content" onClick={e=>{e.preventDefault();document.getElementById('public-content')?.focus();document.getElementById('public-content')?.scrollIntoView()}}>Перейти к содержимому</a><header ref={headerRef} className="u-header p-public-header"><div className="u-container u-header-inner"><Link className="u-brand" to={scopedHref("/")} aria-label="USD — главная"><BrandingLogo logoUrl={settings?.branding?.logoUrl} mobileLogoUrl={settings?.branding?.mobileLogoUrl} alt={settings?.branding?.siteName||"USD"}/></Link>{sportingCapability&&<Suspense fallback={null}><SportingContextSwitch route={route} go={go} capability={sportingCapability} selection={selection??undefined}/></Suspense>} {adminPath&&<Link to="/admin" className="usd-header-admin-shortcut" aria-label="Перейти в админ-панель">Панель ↗</Link>}<PublicNavigation items={items} route={route} go={go} accountPath={account} accountLabel="Личный кабинет" adminPath={adminPath} resolveHref={scopedHref}/></div></header></>;
}
export function PremiumFooter({settings,user,route='/'}:{settings:any;user?:User|null;route?:string}){
 const year=new Date().getFullYear(),account=user?'/participant':'/login',admin=hasAdminPanelAccess(user);
 const footerLinks=footerPublicNavigationGroups(settings?.navigation,settings);
 const dockItems=mobileDockNavigationItems(settings?.navigation,settings);
 const dockRef=useCompactMobileDock('(max-width:740px)');
 return <><footer className="u-footer"><div className="u-container"><div className="u-footer-top"><div><BrandingLogo lazy logoUrl={settings?.branding?.logoUrl} alt={settings?.branding?.siteName||"USD"}/><h3>{settings.footer?.text||<>У каждого звука<br/>есть своя история.</>}</h3><p>{settings.footer?.description||'Начни свою на следующем этапе USD.'}</p></div><div><small>СОРЕВНОВАНИЯ</small>{footerLinks.competitions.map(([r,n])=><Link to={r} key={r}>{n}</Link>)}</div><div><small>СООБЩЕСТВО</small>{footerLinks.community.map(([r,n])=><Link to={r} key={r}>{n}</Link>)}</div><div><small>ИНФОРМАЦИЯ</small>{footerLinks.information.map(([r,n])=><Link to={r} key={r}>{n}</Link>)}{[['/privacy','Конфиденциальность'],['/terms','Условия использования'],['/consent','Обработка данных']].map(([r,n])=><Link to={r} key={r}>{n}</Link>)}</div></div><div className="u-footer-bottom"><span>© {year} {settings.footer?.copyright||settings.legal?.copyrightHolder||'USD · Ultimate Sound Destruction'}</span>{settings.legal?.ipName&&<span>{settings.legal.ipName}{settings.legal.inn?' · ИНН '+settings.legal.inn:''}{settings.legal.ogrnip?' · ОГРНИП '+settings.legal.ogrnip:''}</span>}<span className="usd-footer-account-links"><button type="button" className="usd-footer-cookie-settings" onClick={()=>window.dispatchEvent(new window.Event('usd:cookie-open'))}>Настройки cookie</button><Link to={account}>Личный кабинет ↗</Link>{admin&&<Link to="/admin">Админ-панель ↗</Link>}</span></div></div></footer>{createPortal(<nav className="u-mobile-dock" data-usd-island ref={dockRef} style={{'--usd-dock-columns':dockItems.length+1} as CSSProperties} aria-label="Быстрые переходы">{dockItems.map(([path,label])=>{const Icon=DOCK_ICONS[path]??Home;const active=dockRouteActive(route,path);return <Link to={path} key={path} className={active?'active':''} aria-current={active?'page':undefined}><Icon size={22} strokeWidth={1.5}/><span title={label}>{label}</span></Link>})}<Link to={account} className={dockRouteActive(route,account)?'active':''} aria-current={dockRouteActive(route,account)?'page':undefined}><UserRound size={22} strokeWidth={1.5}/><span>Кабинет</span></Link></nav>,document.body)}</>;
}
export function PremiumProvider({go,children,placeholders}:{go:(p:string)=>void;children:ReactNode;placeholders?:PhotoPlaceholders}){return <PremiumNavigation.Provider value={go}><PremiumPlaceholders.Provider value={placeholders??{}}>{children}</PremiumPlaceholders.Provider></PremiumNavigation.Provider>}
export function PublicMetadata({path,settings,stage}:{path:string;settings:any;stage?:SeoStage|null}){
 useEffect(()=>{
  const meta=publicSeoMetadata(path,stage,settings);
  const home=path.split('?')[0]==='/';
  const text=home?(settings.seo?.title||meta.title):meta.title;
  document.title=environmentTitle(text,location.origin);
  const description=home?(settings.seo?.description||meta.description):meta.description;
  const set=(name:string,content:string,property=false)=>{
   let el=document.querySelector<HTMLMetaElement>('meta['+(property?'property':'name')+'="'+name+'"]');
   if(!el){el=document.createElement('meta');el.setAttribute(property?'property':'name',name);document.head.append(el)}
   el.content=content;
  };
  set('description',description);
  const staging=location.origin===SYNTHETIC_CANDIDATE_ORIGIN;
  set('robots',robotsDirective(meta.indexable,location.origin));
  set('og:title',socialTitleForRoute(path,text,settings.seo?.ogTitle),true);
  set('og:description',home?(settings.seo?.ogDescription||description):description,true);
  set('og:type',stage&&meta.indexable?'article':'website',true);
  const socialImage=openGraphImageUrl(settings.seo?.ogImage,location.origin);
  set('og:image',socialImage,true);
  const defaultImage=socialImage===openGraphImageUrl(undefined,location.origin);
  for(const [name,value] of [['og:image:type','image/png'],['og:image:width',String(DEFAULT_SOCIAL_IMAGE.width)],['og:image:height',String(DEFAULT_SOCIAL_IMAGE.height)],['og:image:alt',DEFAULT_SOCIAL_IMAGE.alt]]){
   if(defaultImage)set(name,value,true);
   else document.querySelector('meta[property="'+name+'"]')?.remove();
  }
  set('twitter:card','summary_large_image');
  set('twitter:title',socialTitleForRoute(path,text,settings.seo?.ogTitle));
  set('twitter:description',home?(settings.seo?.ogDescription||description):description);
  set('twitter:image',socialImage);
  set('keywords',home?(settings.seo?.keywords||''):'');
  let icon=document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if(!icon){icon=document.createElement('link');icon.rel='icon';document.head.append(icon)}
  icon.href=publicBrandingAssetUrl(settings.branding?.faviconUrl,location.origin,'/favicon.ico',getPublicMediaApiBase());
  let canonical=document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if(!canonical){canonical=document.createElement('link');canonical.rel='canonical';document.head.append(canonical)}
  canonical.href=canonicalForRoute(path,settings.seo?.canonical,location.origin);
  set('og:url',canonical.href,true);
  const schema=meta.indexable&&!staging?structuredDataForPage(path,stage,location.origin):null;
  let script=document.querySelector<HTMLScriptElement>('script#usd-public-structured-data');
  if(schema){
   if(!script){script=document.createElement('script');script.id='usd-public-structured-data';script.type='application/ld+json';document.head.append(script)}
   script.textContent=JSON.stringify(schema).replace(/</g,'\\u003c');
  }else script?.remove();
 },[path,settings.partners,settings.features?.usdPro,settings.features?.wiki,settings.news,settings.seo?.title,settings.seo?.description,settings.seo?.ogTitle,settings.seo?.ogDescription,settings.seo?.ogImage,settings.seo?.canonical,settings.seo?.keywords,settings.branding?.faviconUrl,stage]);
 return null;
}
