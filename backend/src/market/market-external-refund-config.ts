import {commercialHistoryAllowed,readLiveMerchantConfig} from './market-commercial-config';
import {realStockEnabled} from './market-stock-access';

type Env=Readonly<Record<string,string|undefined>>;
const acceptedRef=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);

export function externalRefundHistoryAllowed(env:Env=process.env){
 return commercialHistoryAllowed(env)&&realStockEnabled(env)&&env.USD_MARKET_COMMERCIAL_REFUND_ENABLED==='true';
}
export function readExternalRefundEvidenceConfig(env:Env=process.env){
 const reference=env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF,merchant=readLiveMerchantConfig(env);
 if(!externalRefundHistoryAllowed(env)||!acceptedRef(reference)||!merchant)return null;
 return {reference,merchant};
}
// Static setup is not external merchant/fiscal proof. Only this state is
// exposed by readiness; the internal credentials and references stay server-only.
function inspectExternalRefundLedger(env:Env){
 if(!externalRefundHistoryAllowed(env))return {state:'HISTORY_UNAVAILABLE'} as const;
 if(!readLiveMerchantConfig(env))return {state:'MERCHANT_UNCONFIGURED'} as const;
 const evidence=readExternalRefundEvidenceConfig(env);
 if(!evidence)return {state:'EVIDENCE_NOT_ACCEPTED'} as const;
 const ledgerRef=env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF;
 if(!acceptedRef(ledgerRef))return {state:'LEDGER_NOT_ACCEPTED'} as const;
 if(ledgerRef===evidence.reference)return {state:'REFERENCES_IDENTICAL'} as const;
 if(env.USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION!==evidence.merchant.policyVersion)
  return {state:'POLICY_MISMATCH'} as const;
 return {state:'CONFIGURED',config:{...evidence,ledgerRef}} as const;
}
export function externalRefundLedgerState(env:Env=process.env){return inspectExternalRefundLedger(env).state;}
export function readExternalRefundLedgerConfig(env:Env=process.env){
 const inspected=inspectExternalRefundLedger(env);
 return inspected.state==='CONFIGURED'?inspected.config:null;
}
export function externalFullRefundEvidenceConfigured(env:Env=process.env){return readExternalRefundEvidenceConfig(env)!==null;}
export function externalFullRefundLedgerConfigured(env:Env=process.env){return externalRefundLedgerState(env)==='CONFIGURED';}
