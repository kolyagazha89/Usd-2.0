import {useEffect,useState,type ReactNode} from 'react';
import type {User} from '../api';
import {PremiumProvider,PublicMetadata} from '../public/PremiumShell';
import {EmptyState,PublicReadError} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import {PageSkeleton} from '../ui/PageSkeleton';
import PublicMarket from './PublicMarket';
import MarketStorefrontHeader,{MarketStorefrontFooter} from './MarketStorefrontHeader';
import {readCart} from './market-model';
import {cartForBuyer} from './market-cart-draft';
import {MarketSportLink} from './MarketSportLink';
import {useMarketStatus} from './market-status';
import {useCommercialMarketGate} from './market-commercial-mode';
import MarketCommercialStorefront from './MarketCommercialStorefront';
import {readCommercialCart} from './market-commercial-cart';

function MarketAvailabilityError({retryAt,retry}:{retryAt?:number;retry:()=>void}){
 const [now,setNow]=useState(Date.now);
 const remaining=retryAt?Math.max(0,Math.ceil((retryAt-now)/1000)):0;
 useEffect(()=>{
  if(!retryAt||!remaining)return;
  const timer=window.setTimeout(()=>setNow(Date.now()),1000);
  return ()=>window.clearTimeout(timer);
 },[retryAt,now,remaining]);

 if(!retryAt)return <PublicReadError retry={retry}>Не удалось проверить доступность магазина.</PublicReadError>;
 return <div className="p-error">
  <p role="status">{remaining?'Магазин временно недоступен.':'Теперь можно попробовать снова.'}</p>
  <button type="button" className="u-btn u-quiet" disabled={remaining>0} onClick={retry}>
   {remaining?`Повторить через ${remaining} с`:'Повторить загрузку'}
  </button>
 </div>;
}

export default function MarketPage({path,go,account,login}:{path:string;go:(path:string)=>void;account:User|null|undefined;login?:ReactNode}){
 const read=usePublicResource<any>('/site-settings/public?view=site');
 // Availability must be confirmed again; never reopen using stale settings.
 const settings=read.loading||read.failed?{}:read.data?.settings??read.data??{};
 // The public menu can still say “open” just after an administrator disables the shop.
 // Do not mount the basket, pickup desk or order history on that snapshot alone.
 const pilot=settings.features?.marketPilot===true;
 const status=useMarketStatus(pilot);
 // A bookmarked order remains usable after the administrator has disabled sales.
 // A fresh device may have no commercial latch; do not make catalog/cart reads here.
 const directHistory=/^\/market\/orders(?:\/[^/?#]+)?\/?(?:[?#]|$)/.test(path);
 const commercial=useCommercialMarketGate(path,!status.loading&&!status.failed?status.data:undefined,!read.loading&&!read.failed&&!pilot&&directHistory);
 const commercialMode=commercial.mode==='commercial';
 // The public CMS snapshot forces a legacy pause in stock mode. Only the admitted commercial status knows the raw commercial policy.
 const commercialOpen=pilot&&commercialMode&&commercial.open&&!read.failed;
 const enabled=pilot&&status.data?.enabled===true;
 const failedRead=read.failed?read:status;
 const paused=settings.market?.storefrontPaused===true||status.data?.storefrontOpen===false;
 return <PremiumProvider go={go} placeholders={settings.branding?.placeholders}>
  <div className="usd usd-live usd-market-surface">
   <PublicMetadata path={path} settings={settings} stage={null}/>
   {read.loading||status.loading||commercial.loading?<main className="u-container usd-market-content" id="public-content"><PageSkeleton layout="cards" label="Загружаем USD Market"/></main>:
    commercialMode?(login?<>
     <MarketStorefrontHeader path={path} section="login" mode={commercialOpen?'open':'paused'} count={readCommercialCart().cart.lines.reduce((sum,line)=>sum+line.quantity,0)} canIssue={false} canManage={false}/>
     <main className="usd-market-content usd-market-auth" id="public-content" tabIndex={-1}>{login}</main><MarketStorefrontFooter/>
    </>:<MarketCommercialStorefront path={path} go={go} account={account} open={commercialOpen} failed={commercial.failed||read.failed} retry={commercial.retry} copy={settings.market}/>):
    commercial.mode==='checking'?<main className="u-container usd-market-content" id="public-content"><PublicReadError retry={commercial.retry}>Не удалось проверить коммерческий магазин. Другой режим не включён.</PublicReadError><MarketSportLink to="/" className="u-btn u-quiet">К сайту чемпионата</MarketSportLink></main>:
    read.failed||status.failed?<main className="u-container usd-market-content" id="public-content">
     <MarketAvailabilityError retry={failedRead.retry} retryAt={failedRead.retryAt}/>
     <MarketSportLink to="/" className="u-btn u-quiet">К сайту чемпионата</MarketSportLink>
    </main>:
    login?<>
     <MarketStorefrontHeader path={path} section="login" mode={!enabled?'disabled':paused?'paused':'open'} count={cartForBuyer(readCart()).lines.reduce((sum,line)=>sum+line.quantity,0)} canIssue={false} canManage={false}/>
     <main className="usd-market-content usd-market-auth" id="public-content" tabIndex={-1}>
      {enabled?login:<EmptyState title="USD Market пока недоступен">Вход в магазин сейчас закрыт.</EmptyState>}
     </main>
     <MarketStorefrontFooter/>
    </>:<PublicMarket path={path} go={go} account={account} enabled={enabled}
     sandbox={settings.features?.marketSandbox===true&&status.data?.sandbox!==false} copy={settings.market} paused={paused} eventPickupProof={status.data?.eventPickupProof===true}/>}
  </div>
 </PremiumProvider>;
}
