import {hasCommercialOperatorAcceptance,commercialAcceptanceContract,commercialStorefrontNavigationOpen} from './market-commercial-launch-authority';
import {commercialHistoryAllowed,commercialModeConfigured,commercialAdmissionAllowed,readLiveMerchantConfig,readLiveDeliveryVatCode,commercialConfigurationReport} from './market-commercial-config';
const carrier={USD_CDEK_LIVE_DRAFT_ENCRYPTION_KEY:Buffer.alloc(32,42).toString('base64url'),USD_CDEK_LIVE_DROP_OFF_PVZ_TARIFF:'136',USD_CDEK_LIVE_DROP_OFF_COURIER_TARIFF:'137',USD_CDEK_LIVE_CONTRACT_REVISION:'fixture-approved',USD_CDEK_LIVE_SENDER_NAME:'Учебный Продавец',USD_CDEK_LIVE_SENDER_PHONE:'+79990112234',USD_CDEK_LIVE_DIVISOR_CM3_PER_KG:'5000',USD_CDEK_LIVE_MAX_CHARGEABLE_GRAMS:'30000',USD_MARKET_ACCEPTED_CDEK_CONTRACT:'fixture-approved'};
const env={...carrier,NODE_ENV:'production',USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_CDEK_LIVE_ENABLED:'true',USD_CDEK_LIVE_SHIPMENTS_ENABLED:'true',USD_YK_LIVE_SHOP_ID:'123456',USD_YK_LIVE_SECRET:'live_SYNTHETIC_merchant_only',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',USD_YK_LIVE_TAX_SYSTEM_CODE:'2',USD_YK_LIVE_POLICY_VERSION:'seller-policy-2026',USD_MARKET_PAYMENT_SNAPSHOT_KEY:Buffer.alloc(32,7).toString('base64url'),USD_CDEK_LIVE_CLIENT_ID:'synthetic-carrier',USD_CDEK_LIVE_CLIENT_SECRET:'fixture-carrier-secret'};
test('closed by default; live admission fails closed on mixed test, LAN, missing stock, and ambiguous flags',()=>{
 expect(commercialAdmissionAllowed({})).toBe(false);expect(commercialAdmissionAllowed(env)).toBe(true);
 for(const extra of [{NODE_ENV:'test'},{USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true'},{USD_SYNTHETIC_CANDIDATE:'true'},{USD_VENUE_LAN_MODE:'true'},{USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'yes'},{USD_MARKET_STOCK_OPERATIONS_ENABLED:'false'},{USD_MARKET_COMMERCIAL_ENABLED:'false'}])expect(commercialAdmissionAllowed({...env,...extra})).toBe(false);
});
test('real merchant config verifies shape and return origin; credentials are not placed in status',()=>{
 expect(readLiveMerchantConfig(env)).toMatchObject({shopId:'123456',fiscalProvider:'yoo_receipt',taxSystemCode:2,returnOrigin:'https://usd-russia.ru'});
 expect(readLiveMerchantConfig({...env,USD_YK_LIVE_RETURN_ORIGIN:'https://usd-russia.ru'})).toEqual(readLiveMerchantConfig(env));
 for(const legacy of ['https://app.usd-russia.ru','https://market.usd-russia.ru','https://usd-russia.ru/','https://usd-russia.ru.evil.invalid'])expect(readLiveMerchantConfig({...env,USD_YK_LIVE_RETURN_ORIGIN:legacy})).toBeNull();
 for(const extra of [{USD_YK_LIVE_SECRET:'test_foo'},{USD_YK_LIVE_FISCAL_PROVIDER:'fake'},{USD_YK_LIVE_TAX_SYSTEM_CODE:'0'},{USD_YK_LIVE_RETURN_ORIGIN:'https://another.example'},{USD_YK_LIVE_BASE_URL:'https://another.example'}])expect(readLiveMerchantConfig({...env,...extra})).toBeNull();
 const result=commercialConfigurationReport(env);expect(result).toMatchObject({admissionFlags:true,merchantConfigured:true,paymentSnapshotKeyConfigured:true,deliveryConfigured:true,externalVerified:false});
 expect(JSON.stringify(result)).not.toMatch(/SYNTHETIC_merchant_only|fixture-carrier-secret|123456|seller-policy-2026/);
});

test('delivery fee tax code has no implicit default',()=>{expect(readLiveDeliveryVatCode(env)).toBeNull();expect(readLiveDeliveryVatCode({...env,USD_YK_LIVE_DELIVERY_VAT_CODE:'11'})).toBe(11);expect(readLiveDeliveryVatCode({...env,USD_YK_LIVE_DELIVERY_VAT_CODE:'13'})).toBeNull()});

test('new sales require an explicit reviewed merchant policy and acceptance contract, not just credential shape',()=>{
 const approved={...env,USD_YK_LIVE_DELIVERY_VAT_CODE:'11',USD_MARKET_ACCEPTED_CONTRACT:commercialAcceptanceContract,USD_MARKET_ACCEPTED_MERCHANT_POLICY:env.USD_YK_LIVE_POLICY_VERSION,USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:'true',USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED:'true',USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_CDEK_LIVE_CLIENT_RETURN_TARIFF:'139',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'approved-reader',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'approved-ledger',USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION};
 expect(hasCommercialOperatorAcceptance(env)).toBe(false);expect(hasCommercialOperatorAcceptance(approved)).toBe(true);expect(hasCommercialOperatorAcceptance({...approved,USD_YK_LIVE_POLICY_VERSION:'new-policy'})).toBe(false);expect(hasCommercialOperatorAcceptance({...approved,USD_MARKET_ACCEPTED_CONTRACT:'other-version'})).toBe(false);
});

test('navigation reflects canonical sales prerequisites without lifting the real-stock legacy pause',()=>{
 const approved={...env,USD_YK_LIVE_DELIVERY_VAT_CODE:'11',USD_MARKET_ACCEPTED_CONTRACT:commercialAcceptanceContract,USD_MARKET_ACCEPTED_MERCHANT_POLICY:env.USD_YK_LIVE_POLICY_VERSION,USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:'true',USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED:'true',USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_CDEK_LIVE_CLIENT_RETURN_TARIFF:'139',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'approved-reader',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'approved-ledger',USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION};
 const settings={storefrontPaused:false,paymentProvider:'YOOKASSA' as const};
 expect(commercialStorefrontNavigationOpen(true,settings,approved)).toBe(true);
 expect(commercialStorefrontNavigationOpen(false,settings,approved)).toBe(false);
 expect(commercialStorefrontNavigationOpen(true,{...settings,storefrontPaused:true},approved)).toBe(false);
 expect(commercialStorefrontNavigationOpen(true,{...settings,paymentProvider:'NONE'},approved)).toBe(false);
 for(const flag of ['USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED','USD_MARKET_COMMERCIAL_REFUND_ENABLED','USD_MARKET_COMMERCIAL_RECOVERY_ENABLED','USD_CDEK_LIVE_SHIPMENTS_ENABLED','USD_CDEK_LIVE_DRAFT_ENCRYPTION_KEY','USD_CDEK_LIVE_DROP_OFF_PVZ_TARIFF','USD_MARKET_ACCEPTED_CDEK_CONTRACT','USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION','USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION','USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION','USD_CDEK_LIVE_CLIENT_RETURN_TARIFF','USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED','USD_MARKET_ACCEPTED_CONTRACT']){
  const missing={...approved,[flag]:undefined};expect(hasCommercialOperatorAcceptance(missing)).toBe(false);expect(commercialStorefrontNavigationOpen(true,settings,missing)).toBe(false);
 }
 expect(commercialStorefrontNavigationOpen(true,settings,{...approved,USD_SYNTHETIC_CANDIDATE:'true'})).toBe(false);
});

test('a configured merchant cannot open new sales without the full post-issue refund acceptance',()=>{
 const approved={...env,USD_YK_LIVE_DELIVERY_VAT_CODE:'11',USD_MARKET_ACCEPTED_CONTRACT:commercialAcceptanceContract,USD_MARKET_ACCEPTED_MERCHANT_POLICY:env.USD_YK_LIVE_POLICY_VERSION,USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:'true',USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED:'true',USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION,USD_CDEK_LIVE_CLIENT_RETURN_TARIFF:'139',
  USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'approved-reader',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'approved-ledger',USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:env.USD_YK_LIVE_POLICY_VERSION};
 const settings={storefrontPaused:false,paymentProvider:'YOOKASSA' as const};
 expect(hasCommercialOperatorAcceptance(approved)).toBe(true);
 for(const override of [
  {USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:undefined},{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'https://remote'},
  {USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:undefined},{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'https://remote'},
  {USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'approved-reader'},{USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:undefined},
  {USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'obsolete-policy'},{USD_MARKET_ACCEPTED_CONTRACT:'usd-commercial-v1'},
 ]){
  const missing={...approved,...override};
  // Blocking NEW sales does not disable history or existing order obligations.
  expect(commercialHistoryAllowed(missing)).toBe(true);expect(commercialModeConfigured(missing)).toBe(true);
  expect(hasCommercialOperatorAcceptance(missing)).toBe(false);expect(commercialStorefrontNavigationOpen(true,settings,missing)).toBe(false);
 }
});
