export type MarketHosts={market:string;sport:string};
const sections=new Set(['/market','/market/cart','/market/orders','/market/desk']);
const detail=/^\/market\/(?:product|orders)\/[A-Za-z0-9_-]{1,128}$/;
const sportsPaths=new Set(['/','/participant/usd-id','/admin/market','/privacy','/terms','/consent','/documents/cookiePolicy']);
export function configuredMarketHosts(market:unknown,sport:unknown,stage=false):MarketHosts|null{
 if(market==='https://market.usd-russia.ru'&&(sport==='https://app.usd-russia.ru'||sport==='https://usd-russia.ru'))return {market,sport};
 if(!stage||typeof market!=='string')return null;
 const port=/^https:\/\/market\.usd\.test:([1-9]\d{0,4})$/.exec(market)?.[1];
 return port&&Number(port)<=65535&&sport==='https://sports.usd.test:'+port?{market,sport}:null;
}
export function isMarketPath(path:string){
 const route=path.split('?')[0];return sections.has(route)||detail.test(route);
}
export function shopLoginDestination(next:string|null){
 return next&&(sections.has(next)||detail.test(next))?next:'/market/orders';
}
export function shopHostPath(raw:string){
 if(!raw.startsWith('/')||raw.startsWith('//')||raw.includes('\\')||raw.includes('#'))return '/market';
 if(isMarketPath(raw))return raw;
 if(raw.split('?')[0]==='/login')return '/login?next='+encodeURIComponent(shopLoginDestination(new URLSearchParams(raw.split('?')[1]??'').get('next')));
 return '/market';
}
export function marketSportsHref(hosts:MarketHosts|null,origin:string,path:string){
 return sportsPaths.has(path)?hosts&&origin===hosts.market?hosts.sport+path:path:null;
}
