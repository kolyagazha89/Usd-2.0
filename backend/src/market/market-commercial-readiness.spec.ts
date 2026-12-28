import {jest} from '@jest/globals';
import {MarketCommercialReadinessController} from './market-commercial-readiness.controller';

test('setup is redacted, verified admin-only and never opens sales from static configuration',async()=>{
 const old={...process.env};
 try{
  Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_YK_LIVE_SECRET:'live_PRIVATE_fixture',USD_CDEK_LIVE_CLIENT_SECRET:'fixture-private-secret'});
  delete process.env.USD_MARKET_COMMERCIAL_ENABLED;
  const db={user:{findFirst:jest.fn<any>().mockResolvedValue(null)}},catalog={status:jest.fn<any>().mockResolvedValue({storefrontOpen:false})};
  const controller=new MarketCommercialReadinessController(db as any,catalog as any);
  await expect(controller.status({user:{role:'PARTICIPANT',sub:'buyer'}} as any)).rejects.toMatchObject({status:403});
  await expect(controller.status({user:{role:'ADMIN',sub:'inactive'}} as any)).rejects.toMatchObject({status:403});
  expect(catalog.status).not.toHaveBeenCalled();
  db.user.findFirst.mockResolvedValueOnce({id:'admin'});
  const result=await controller.status({user:{role:'ADMIN',sub:'admin'}} as any);
  expect(result).toMatchObject({acceptedContract:false,storefrontOpen:false,externalRefundLedgerState:'HISTORY_UNAVAILABLE',externalVerified:false});
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE_fixture|fixture-private-secret/);
 }finally{for(const key of Object.keys(process.env))if(!(key in old))delete process.env[key];Object.assign(process.env,old);}
});

test('readiness explains exactly which full refund configuration gate is closed without exposing provider or evidence data',async()=>{
 const old={...process.env};
 try{
  for(const name of ['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED','USD_CDEK_ORDER_PREVIEW','USD_YK_LIVE_BASE_URL','USD_YK_LIVE_RETURN_ORIGIN'])delete process.env[name];
  const base={NODE_ENV:'production',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_YK_LIVE_SECRET:'live_PRIVATE_fixture',USD_YK_LIVE_SHOP_ID:'123456789',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',USD_YK_LIVE_TAX_SYSTEM_CODE:'2',USD_YK_LIVE_POLICY_VERSION:'secret-policy-version',
   USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'PRIVATE_rehearsal_evidence',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'PRIVATE_rehearsal_ledger',USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'secret-policy-version'};
  const db={user:{findFirst:jest.fn<any>().mockResolvedValue({id:'admin'})}},catalog={status:jest.fn<any>().mockResolvedValue({storefrontOpen:false})};
  const controller=new MarketCommercialReadinessController(db as any,catalog as any);
  for(const [patch,expected] of [
   [{USD_MARKET_COMMERCIAL_REFUND_ENABLED:'false'},'HISTORY_UNAVAILABLE'],
   [{USD_YK_LIVE_SECRET:''},'MERCHANT_UNCONFIGURED'],
   [{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:''},'EVIDENCE_NOT_ACCEPTED'],
   [{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'https://remote'},'EVIDENCE_NOT_ACCEPTED'],
   [{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:''},'LEDGER_NOT_ACCEPTED'],
   [{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'https://remote'},'LEDGER_NOT_ACCEPTED'],
   [{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:base.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF},'REFERENCES_IDENTICAL'],
   [{USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:''},'POLICY_MISMATCH'],
   [{USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'obsolete'},'POLICY_MISMATCH'],
   [{},'CONFIGURED'],
  ] as const){
   Object.assign(process.env,base,patch);
   const report=await controller.status({user:{role:'ADMIN',sub:'admin'}} as any);
   expect(report).toMatchObject({externalRefundLedgerState:expected,externalVerified:false,storefrontOpen:false});
   expect(JSON.stringify(report)).not.toMatch(/PRIVATE_fixture|123456789|PRIVATE_rehearsal|secret-policy-version/);
  }
 }finally{for(const key of Object.keys(process.env))if(!(key in old))delete process.env[key];Object.assign(process.env,old);}
});
