import { isolatedOnboarding } from '../market-sandbox-policy';
import { providerTestEnabled, testReturnOrigin } from './provider-test.policy';
import { testShop } from './sandbox-provider.mjs';
import { previewConfig } from '../delivery/preview-settings';
import { frozenParcel } from '../delivery/order-preview';
import { sandboxTokenSource } from '../delivery/cdek-sandbox-http';
import { clean, integer } from '../delivery/delivery-contract';

type Env = Record<string, string | undefined>;
type Status = 'MISSING' | 'INVALID' | 'DISABLED' | 'READY';
const noNetwork: typeof fetch = async () => { throw Error('Offline preflight'); };
const present = (env: Env, key: string) => !!env[key]?.trim();
const missing = (env: Env, names: string[]) => names.filter(k => !present(env,k));
const yk = ['USD_YK_TEST_SHOP_ID','USD_YK_TEST_SECRET','USD_YK_TEST_TAX_SYSTEM','USD_YK_TEST_VAT','USD_YK_TEST_RECEIPT_EMAIL'];
const origin = ['USD_YK_TEST_RETURN_ORIGIN','CORS_ORIGINS'];
const carrier = ['USD_CDEK_SANDBOX_CLIENT_ID','USD_CDEK_SANDBOX_CLIENT_SECRET'];
const parcel = ['USD_CDEK_ORDER_PREVIEW_CONFIG'];
const check = (enabled:boolean, absent:string[], validate:()=>boolean):Status => {
  if (!enabled) return 'DISABLED';
  if (absent.length) return 'MISSING';
  try { return validate() ? 'READY' : 'INVALID'; } catch { return 'INVALID'; }
};


/** Static shape only. Never contacts providers, writes storage, or attests an account. */
export function inspectProviderOnboarding(env:Env) {
  const isolated=isolatedOnboarding(env);
  const paymentEnabled=isolated && providerTestEnabled(env);
  const deliveryEnabled=isolated && env.USD_CDEK_ORDER_PREVIEW==='true';
  const checks={
    shop:check(paymentEnabled,missing(env,yk),()=>{
      testShop({shopId:env.USD_YK_TEST_SHOP_ID!,key:env.USD_YK_TEST_SECRET!,tax:Number(env.USD_YK_TEST_TAX_SYSTEM),vat:Number(env.USD_YK_TEST_VAT),email:env.USD_YK_TEST_RECEIPT_EMAIL!},noNetwork);
      return true;
    }),
    redirect:check(paymentEnabled,missing(env,origin),()=>!!testReturnOrigin(env)),
    carrier:check(deliveryEnabled,missing(env,carrier),()=>{
      if(present(env,'USD_CDEK_SANDBOX_TOKEN') || !clean(env[carrier[0]],256) || !clean(env[carrier[1]],1024)) return false;
      sandboxTokenSource(env[carrier[0]]!,env[carrier[1]]!,noNetwork); return true;
    }),
    parcels:check(deliveryEnabled,missing(env,parcel),()=>{
      const cfg=previewConfig(env);
      if(!cfg) return false;
      // Use the checkout validator. Syntactically valid JSON with an empty map or wrong weight unit cannot quote an order.
      const origins=Object.entries(cfg.originCities), packages=Object.entries(cfg.packagesBySku);
      const id=(v:string)=>/^[a-zA-Z0-9_-]{1,128}$/.test(v);
      return !!origins.length && !!packages.length && origins.every(([k,v])=>id(k) && integer(v,1,2147483647))
        && packages.every(([k,v])=>id(k) && !!frozenParcel(v));
    }),
  };
  const providers={yookassa:{formatReady:checks.shop==='READY'&&checks.redirect==='READY',missing:missing(env,[...yk,...origin])},
    cdek:{formatReady:checks.carrier==='READY'&&checks.parcels==='READY',missing:missing(env,[...parcel,...carrier])}};
  return {mode:'OFFLINE_CONFIGURATION_ONLY' as const,isolated,checks,providers,
    eligibleForExternalRehearsal:isolated&&providers.yookassa.formatReady&&providers.cdek.formatReady,externalVerified:false as const,commercialReady:false as const};
}
// Strict projection: not even paths, account IDs, street, token names, or internal exception text go to the browser.
export function operatorOnboarding(env:Env) {
  const {mode,checks,eligibleForExternalRehearsal,externalVerified,commercialReady}=inspectProviderOnboarding(env);
  return {mode,checks,eligibleForExternalRehearsal,externalVerified,commercialReady};
}
