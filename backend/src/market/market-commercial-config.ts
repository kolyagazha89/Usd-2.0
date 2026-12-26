import {LIVE_MARKET_RETURN_ORIGIN,type LiveMerchantConfig} from './provider-live/yookassa-live';

type Env=Readonly<Record<string,string|undefined>>;
const syntheticFlags=['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED',
 'USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED','USD_CDEK_ORDER_PREVIEW'];
const off=(value:string|undefined)=>value===undefined||value===''||value==='false';
const origin=LIVE_MARKET_RETURN_ORIGIN;
const nonempty=(value:string|undefined,max:number):value is string=>typeof value==='string'&&value.length>0&&value.length<=max&&value.trim()===value&&!/[\u0000-\u0020\u007f]/u.test(value);
/** Existing real orders remain readable during maintenance, but never on synthetic/LAN. */
export function commercialHistoryAllowed(env:Env=process.env){
 return env.NODE_ENV==='production'&&syntheticFlags.every(name=>off(env[name]));
}
/** A commercial deployment is still commercial when sales have been paused. */
export function commercialModeConfigured(env:Env=process.env){
 return commercialHistoryAllowed(env)&&(env.USD_MARKET_COMMERCIAL_ENABLED==='true'||!!env.USD_MARKET_ACCEPTED_CONTRACT||
  env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED==='true'||env.USD_MARKET_COMMERCIAL_REFUND_ENABLED==='true');
}
/** Only an admission prerequisite. Legal/warehouse/marking/provider acceptance and the
 * current CMS storefront pause are independent gates in the eventual controller. */
export function commercialAdmissionAllowed(env:Env=process.env){
 return commercialHistoryAllowed(env)&&env.USD_MARKET_PILOT_ENABLED==='true'&&env.USD_MARKET_STOCK_OPERATIONS_ENABLED==='true'&&
  env.USD_MARKET_COMMERCIAL_ENABLED==='true'&&env.USD_YK_LIVE_ENABLED==='true';
}
/** Server-only merchant credentials. Historic reconciliation may use the same live
 * merchant after new admission flags are turned off. No test-key/URL fallback. */
export function readLiveMerchantConfig(env:Env=process.env):LiveMerchantConfig|null{
 const shopId=env.USD_YK_LIVE_SHOP_ID,secret=env.USD_YK_LIVE_SECRET,fiscalProvider=env.USD_YK_LIVE_FISCAL_PROVIDER,
  tax=env.USD_YK_LIVE_TAX_SYSTEM_CODE,policyVersion=env.USD_YK_LIVE_POLICY_VERSION;
 if(env.USD_YK_LIVE_BASE_URL!==undefined||env.USD_YK_LIVE_RETURN_ORIGIN!==undefined&&env.USD_YK_LIVE_RETURN_ORIGIN!==origin||
  !shopId||!/^[0-9]{1,20}$/.test(shopId)||!secret||!/^live_[A-Za-z0-9_-]{8,256}$/.test(secret)||
  fiscalProvider!=='avanpost'&&fiscalProvider!=='yoo_receipt'||!tax||!/^([1-6])$/.test(tax)||
  !policyVersion||!/^[A-Za-z0-9_-]{1,128}$/.test(policyVersion))return null;
 return {shopId,secret,fiscalProvider,taxSystemCode:Number(tax),policyVersion,returnOrigin:origin};
}
/** Explicit merchant-approved rate for the delivery service; no default. */
export function readLiveDeliveryVatCode(env:Env=process.env){
 const raw=env.USD_YK_LIVE_DELIVERY_VAT_CODE;return raw&&/^(?:[1-9]|1[0-2])$/.test(raw)?Number(raw):null;
}
function snapshotKey(value:string|undefined){
 if(!value||!/^[A-Za-z0-9_-]{43}$/.test(value))return false;
 const key=Buffer.from(value,'base64url');return key.length===32&&key.toString('base64url')===value;
}
/** Redacted static configuration checklist; does not contact providers or claim
 * account access, fiscal law compliance, contract acceptance, or launch readiness. */
export function commercialConfigurationReport(env:Env=process.env){
 return {admissionFlags:commercialAdmissionAllowed(env),merchantConfigured:readLiveMerchantConfig(env)!==null,
  paymentSnapshotKeyConfigured:snapshotKey(env.USD_MARKET_PAYMENT_SNAPSHOT_KEY),deliveryVatConfigured:readLiveDeliveryVatCode(env)!==null,
  deliveryConfigured:nonempty(env.USD_CDEK_LIVE_CLIENT_ID,256)&&nonempty(env.USD_CDEK_LIVE_CLIENT_SECRET,1024)&&env.USD_CDEK_LIVE_BASE_URL===undefined&&env.USD_CDEK_LIVE_TOKEN===undefined,
  deliveryEnabled:env.USD_CDEK_LIVE_ENABLED==='true'&&env.USD_CDEK_LIVE_SHIPMENTS_ENABLED==='true',externalVerified:false as const};
}
