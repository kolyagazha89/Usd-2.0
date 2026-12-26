import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectProviderOnboarding} from './check-market-provider-onboarding';
import {operatorOnboarding} from '../src/market/provider-sandbox/provider-onboarding';
const cfg={orderIds:['synthetic-one'],originCities:{warehouse:44},packagesBySku:{sku:{mode:'SEALED_UNIT',grams:500,lengthCm:30,widthCm:20,heightCm:10}},tariffs:{COURIER:136,PICKUP_POINT:137},destinationCity:45,syntheticStreet:'Synthetic street'};
const env={USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_MARKET_YOOKASSA_TEST_ENABLED:'true',USD_YK_TEST_SHOP_ID:'123456',USD_YK_TEST_SECRET:'test_synthetic_secret',USD_YK_TEST_TAX_SYSTEM:'1',USD_YK_TEST_VAT:'1',USD_YK_TEST_RECEIPT_EMAIL:'test@example.invalid',USD_YK_TEST_RETURN_ORIGIN:'https://staging.example.invalid',CORS_ORIGINS:'https://staging.example.invalid',USD_CDEK_ORDER_PREVIEW:'true',USD_CDEK_ORDER_PREVIEW_CONFIG:JSON.stringify(cfg),USD_CDEK_SANDBOX_CLIENT_ID:'synthetic-cdek-id',USD_CDEK_SANDBOX_CLIENT_SECRET:'synthetic-cdek-secret'};
test('safe local format check accepts synthetic settings without asserting external or commercial readiness',()=>{
 const report=inspectProviderOnboarding(env);assert.equal(report.eligibleForExternalRehearsal,true);assert.equal(report.externalVerified,false);assert.equal(report.commercialReady,false);const text=JSON.stringify(report);for(const v of [env.USD_YK_TEST_SECRET,env.USD_CDEK_SANDBOX_CLIENT_SECRET,env.USD_YK_TEST_RECEIPT_EMAIL,env.USD_CDEK_ORDER_PREVIEW_CONFIG])assert.ok(!text.includes(v));
});
test('production, real stock and LAN cannot be accepted by the onboarding gate',()=>{
 for(const patch of [{NODE_ENV:'production'},{USD_MARKET_STOCK_OPERATIONS_ENABLED:'true'},{USD_VENUE_LAN_MODE:'true'},{USD_SYNTHETIC_CANDIDATE:'false'}])assert.equal(inspectProviderOnboarding({...env,...patch}).eligibleForExternalRehearsal,false);
});
test('missing, live-shaped or non-allowlisted checkout credentials and bad carrier config fail locally',()=>{
 for(const patch of [{USD_YK_TEST_SECRET:'live_bogus_key'},{USD_YK_TEST_RETURN_ORIGIN:'https://usd-russia.ru',CORS_ORIGINS:'https://usd-russia.ru'},{USD_YK_TEST_VAT:'NaN'},{USD_CDEK_ORDER_PREVIEW_CONFIG:'{}'},{USD_CDEK_SANDBOX_CLIENT_SECRET:''},{USD_CDEK_SANDBOX_TOKEN:'another-secret'}])assert.equal(inspectProviderOnboarding({...env,...patch}).eligibleForExternalRehearsal,false);
 const empty=inspectProviderOnboarding({});assert.equal(empty.isolated,false);assert.ok(empty.providers.yookassa.missing.includes('USD_YK_TEST_SECRET'));assert.ok(empty.providers.cdek.missing.includes('USD_CDEK_SANDBOX_CLIENT_SECRET'));
});

test('carrier preflight rejects fixtures that cannot yield a quote, including the former false green',()=>{
 for (const config of [{...cfg,originCities:{}},{...cfg,originCities:{warehouse:0}},{...cfg,packagesBySku:{}},
   {...cfg,packagesBySku:{sku:{weightGrams:500,lengthCm:30,widthCm:20,heightCm:10}}},
   {...cfg,packagesBySku:{sku:{...cfg.packagesBySku.sku,widthCm:3001}}}]) {
   const r=inspectProviderOnboarding({...env,USD_CDEK_ORDER_PREVIEW_CONFIG:JSON.stringify(config)});
   assert.equal(r.checks.parcels,'INVALID');assert.equal(r.eligibleForExternalRehearsal,false);assert.equal(r.providers.yookassa.formatReady,true);
 }
});
test('operator receives fixed enums only, can distinguish missing from invalid, and cannot see credentials',()=>{
 const r=operatorOnboarding({...env,USD_YK_TEST_SECRET:'live_PRIVATE_STRING',USD_YK_TEST_RETURN_ORIGIN:'',USD_CDEK_SANDBOX_CLIENT_SECRET:''});
 assert.deepEqual(r,{mode:'OFFLINE_CONFIGURATION_ONLY',checks:{shop:'INVALID',redirect:'MISSING',carrier:'MISSING',parcels:'READY'},eligibleForExternalRehearsal:false,externalVerified:false,commercialReady:false});
 assert.ok(!JSON.stringify(r).includes('USD_'));
});
