import {jest} from '@jest/globals';
import {METHOD_METADATA,PATH_METADATA,HEADERS_METADATA} from '@nestjs/common/constants';
import {RequestMethod} from '@nestjs/common';
import {MarketExternalFullRefundAdjudicationController} from './market-external-full-refund-adjudication.controller';
import {externalFullRefundEvidenceConfigured,MarketExternalFullRefundAdjudicationService} from './market-external-full-refund-adjudication.service';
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
test('controller exposes one GET-only no-store action and forwards only identity references',async()=>{
 const expected={state:'PENDING',reason:'MONEY_NOT_OBSERVED',canDispatch:false,canRestock:false},actor={sub:'admin',role:'ADMIN'};
 const service={observeConfigured:jest.fn(async (_actor:unknown,_order:string,_refund:string)=>expected)};
 const controller=new MarketExternalFullRefundAdjudicationController(service as unknown as MarketExternalFullRefundAdjudicationService);
 expect(Reflect.getMetadata(PATH_METADATA,MarketExternalFullRefundAdjudicationController)).toBe('market/admin/commercial/orders/:orderRef/refunds/:refundRef/external-evidence');
 expect(Reflect.getMetadata(METHOD_METADATA,controller.detail)).toBe(RequestMethod.GET);
 expect(Reflect.getMetadata(HEADERS_METADATA,controller.detail)).toEqual([{name:'Cache-Control',value:'private, no-store'}]);
 expect(await controller.detail({user:actor} as AuthenticatedRequest,'order-ref','refund-ref')).toEqual(expected);
 expect(service.observeConfigured).toHaveBeenCalledWith(actor,'order-ref','refund-ref');
});
