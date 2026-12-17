import type {ReactNode} from 'react';
import {Link} from '../public/PremiumUI';
import {isVenueLan} from '../venue-runtime';
import {configuredMarketHosts,marketSportsHref} from './market-origin';

const env=import.meta.env;
const hosts=configuredMarketHosts(env?.VITE_USD_MARKET_ORIGIN,env?.VITE_USD_MARKET_SPORT_ORIGIN,env?.VITE_USD_MARKET_LOCAL_STAGE==='true');
const active=()=>typeof window==='undefined'||isVenueLan()?null:hosts;
const origin=()=>typeof window==='undefined'?'':window.location.origin;
export const onMarketHost=()=>active()?.market===origin();
export const sportsHref=(path:string)=>marketSportsHref(active(),origin(),path);

export function MarketSportLink({to,children,onNavigate,...props}:{
 to:string;children:ReactNode;className?:string;onNavigate?:()=>void;
}){
 const href=sportsHref(to);
 if(!href)return null;
 return href!==to?<a href={href} onClick={onNavigate} {...props}>{children}</a>:
  <Link to={to} onNavigate={onNavigate} {...props}>{children}</Link>;
}
