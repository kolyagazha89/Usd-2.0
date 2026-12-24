/** Offline preflight only. No account registration, HTTP, payment or shipment. */
import {pathToFileURL} from 'node:url';
import {marketSandboxEnabled} from '../src/market/market-sandbox-policy';
import {providerTestEnabled,testReturnOrigin} from '../src/market/provider-sandbox/provider-test.policy';
import {testShop} from '../src/market/provider-sandbox/sandbox-provider.mjs';
import {previewConfig} from '../src/market/delivery/order-preview.module';
import {sandboxTokenSource} from '../src/market/delivery/cdek-sandbox-http';
import {clean} from '../src/market/delivery/delivery-contract';
type Env=Record<string,string|undefined>;
const noNetwork:typeof fetch=async()=>{throw Error('Network forbidden in offline preflight');};
const present=(env:Env,key:string)=>typeof env[key]==='string'&&!!env[key]?.trim();
const missing=(env:Env,names:string[])=>names.filter(name=>!present(env,name));
const ykNames=['USD_YK_TEST_SHOP_ID','USD_YK_TEST_SECRET','USD_YK_TEST_TAX_SYSTEM','USD_YK_TEST_VAT','USD_YK_TEST_RECEIPT_EMAIL','USD_YK_TEST_RETURN_ORIGIN','CORS_ORIGINS'];
const cdekNames=['USD_CDEK_ORDER_PREVIEW_CONFIG','USD_CDEK_SANDBOX_CLIENT_ID','USD_CDEK_SANDBOX_CLIENT_SECRET'];
export function inspectProviderOnboarding(env:Env){
 // This is an explicit isolated rehearsal, not a way to make production stock accept test orders.
 const isolated=marketSandboxEnabled(env)&&env.NODE_ENV!=='production'&&env.USD_MARKET_STOCK_OPERATIONS_ENABLED!=='true';
 const ykMissing=missing(env,ykNames),cdekMissing=missing(env,cdekNames);
 let ykOffline=false,cdekOffline=false;
 if(isolated&&providerTestEnabled(env)&&!ykMissing.length){
  const origin=testReturnOrigin(env);
  if(origin)try{testShop({shopId:env.USD_YK_TEST_SHOP_ID!,key:env.USD_YK_TEST_SECRET!,tax:Number(env.USD_YK_TEST_TAX_SYSTEM),vat:Number(env.USD_YK_TEST_VAT),email:env.USD_YK_TEST_RECEIPT_EMAIL!,returnOrigin:origin},noNetwork);ykOffline=true}catch{/* never print keys or full exceptions */}
 }
 if(isolated&&env.USD_CDEK_ORDER_PREVIEW==='true'&&!cdekMissing.length&&!present(env,'USD_CDEK_SANDBOX_TOKEN')){
  if(previewConfig(env)&&clean(env.USD_CDEK_SANDBOX_CLIENT_ID,256)&&clean(env.USD_CDEK_SANDBOX_CLIENT_SECRET,1024))try{sandboxTokenSource(env.USD_CDEK_SANDBOX_CLIENT_ID!,env.USD_CDEK_SANDBOX_CLIENT_SECRET!,noNetwork);cdekOffline=true}catch{/* never print credentials */}
 }
 return {mode:'OFFLINE_CONFIGURATION_ONLY',isolated,providers:{yookassa:{formatReady:ykOffline,missing:ykMissing},cdek:{formatReady:cdekOffline,missing:cdekMissing}},eligibleForExternalRehearsal:isolated&&ykOffline&&cdekOffline,externalVerified:false,commercialReady:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const result=inspectProviderOnboarding(process.env);console.log(JSON.stringify(result,null,2));if(!result.eligibleForExternalRehearsal)process.exitCode=1;
}
