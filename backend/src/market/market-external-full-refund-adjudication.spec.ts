import {jest} from '@jest/globals';
import {METHOD_METADATA,PATH_METADATA,HEADERS_METADATA} from '@nestjs/common/constants';
import {RequestMethod} from '@nestjs/common';
import {MarketExternalFullRefundAdjudicationController} from './market-external-full-refund-adjudication.controller';
import {externalFullRefundEvidenceConfigured,externalFullRefundLedgerConfigured,MarketExternalFullRefundAdjudicationService} from './market-external-full-refund-adjudication.service';
import type {AuthenticatedRequest} from '../auth/authenticated-request';

const env={NODE_ENV:'production',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',
 USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'approved-order-evidence-v1',USD_YK_LIVE_SHOP_ID:'123456',
 USD_YK_LIVE_SECRET:'live_fixture_not_real',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',USD_YK_LIVE_TAX_SYSTEM_CODE:'2',
 USD_YK_LIVE_POLICY_VERSION:'fixture-v1'};

test('eligibility is unavailable in synthetic mode or without specifically accepted server configuration, independent of new checkout pause',()=>{
 expect(externalFullRefundEvidenceConfigured({...env,USD_MARKET_COMMERCIAL_ENABLED:'false',USD_YK_LIVE_ENABLED:'false'})).toBe(true);
 for(const override of [{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:undefined},{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'https://remote'},
  {USD_MARKET_COMMERCIAL_REFUND_ENABLED:'false'},{USD_MARKET_STOCK_OPERATIONS_ENABLED:'false'},{NODE_ENV:'test'},
  {USD_YK_LIVE_SECRET:'test_secret'},{USD_SYNTHETIC_CANDIDATE:'true'},{USD_VENUE_LAN_MODE:'true'},{USD_YK_LIVE_BASE_URL:'https://another.invalid'}])
  expect(externalFullRefundEvidenceConfigured({...env,...override})).toBe(false);
});
test('controller exposes observation plus separate adjudication and exact readback, forwarding only identity references',async()=>{
 const expected={state:'PENDING',reason:'MONEY_NOT_OBSERVED',canDispatch:false,canRestock:false},actor={sub:'admin',role:'ADMIN'};
 const service={observeConfigured:jest.fn(async (_actor:unknown,_order:string,_refund:string)=>expected),adjudicateConfigured:jest.fn(async()=>expected),readback:jest.fn(async()=>expected)};
 const controller=new MarketExternalFullRefundAdjudicationController(service as unknown as MarketExternalFullRefundAdjudicationService);
 expect(Reflect.getMetadata(PATH_METADATA,MarketExternalFullRefundAdjudicationController)).toBe('market/admin/commercial/orders/:orderRef/refunds/:refundRef/external-evidence');
 expect(Reflect.getMetadata(METHOD_METADATA,controller.detail)).toBe(RequestMethod.GET);
 expect(Reflect.getMetadata(HEADERS_METADATA,controller.detail)).toEqual([{name:'Cache-Control',value:'private, no-store'}]);
 expect(await controller.detail({user:actor} as AuthenticatedRequest,'order-ref','refund-ref')).toEqual(expected);
 expect(service.observeConfigured).toHaveBeenCalledWith(actor,'order-ref','refund-ref');
 const key='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 expect(Reflect.getMetadata(METHOD_METADATA,controller.adjudicate)).toBe(RequestMethod.POST);
 expect(Reflect.getMetadata(METHOD_METADATA,controller.submitted)).toBe(RequestMethod.GET);
 expect(await controller.adjudicate({user:actor} as AuthenticatedRequest,'order-ref','refund-ref',{requestKey:key})).toEqual(expected);
 expect(service.adjudicateConfigured).toHaveBeenCalledWith(actor,'order-ref','refund-ref',key);
 for(const body of [undefined,{},[],{requestKey:key,amountMinor:20},{requestKey:key,providerId:'injected'},{requestKey:'bad'}])expect(()=>controller.adjudicate({user:actor} as AuthenticatedRequest,'order-ref','refund-ref',body)).toThrow();
 expect(service.adjudicateConfigured).toHaveBeenCalledTimes(1);
 expect(await controller.submitted({user:actor} as AuthenticatedRequest,'order-ref','refund-ref',key)).toEqual(expected);
 expect(service.readback).toHaveBeenCalledWith(actor,'order-ref','refund-ref',key);
});

test('ledger permission requires distinct, version-bound policy and independent evidence permission',()=>{
 const enabled={...env,USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'ledger-approved',USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'fixture-v1'};
 expect(externalFullRefundLedgerConfigured(env)).toBe(false);expect(externalFullRefundLedgerConfigured(enabled)).toBe(true);
 for(const override of [{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF},{USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'other'},
 {USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:undefined},{USD_MARKET_COMMERCIAL_REFUND_ENABLED:'false'},{USD_SYNTHETIC_CANDIDATE:'true'}])
 expect(externalFullRefundLedgerConfigured({...enabled,...override})).toBe(false);
});
