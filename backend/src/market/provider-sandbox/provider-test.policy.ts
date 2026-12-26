import {marketSandboxEnabled} from '../market-sandbox-policy';
export function providerTestEnabled(env:Record<string,string|undefined>=process.env){
 return marketSandboxEnabled(env)&&env.NODE_ENV!=='production'&&env.USD_MARKET_YOOKASSA_TEST_ENABLED==='true';
}
// Caller never supplies this URL; reject a missing, public USD, or non-allowlisted frontend.
export function testReturnOrigin(env:Record<string,string|undefined>=process.env){
 try{
  const value=env.USD_YK_TEST_RETURN_ORIGIN??'',u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/'||value.replace(/\/$/,'')!==u.origin)return null;
  if(['usd-russia.ru','www.usd-russia.ru','app.usd-russia.ru','market.usd-russia.ru','api.usd-russia.ru'].includes(u.hostname.replace(/\.$/,'')))return null;
  if(!(env.CORS_ORIGINS??'').split(',').some(origin=>origin.trim().replace(/\/$/,'')===u.origin))return null;
  return u.origin;
 }catch{return null;}
}
