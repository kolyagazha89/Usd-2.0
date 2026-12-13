import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import {makeSandboxQuote,marketSandboxEnabled,sandboxPaymentDecision} from './market-sandbox-policy';

const source={goodsMinor:170000,warehouse:{id:'point',name:'Тестовая точка'},event:{id:'event-fixture',name:'Тестовый этап'}};
test('three synthetic receipt modes freeze the correct price without accepting addresses',()=>{
 expect(makeSandboxQuote(source,'PICKUP')).toMatchObject({method:'PICKUP',locationLabel:'Тестовая точка',feeMinor:0,totalMinor:170000});
 expect(makeSandboxQuote(source,'EVENT')).toMatchObject({method:'EVENT',eventId:'event-fixture',locationLabel:'Тестовый этап',totalMinor:170000});
 expect(makeSandboxQuote(source,'COURIER','DEMO_CITY')).toMatchObject({method:'COURIER',destination:'DEMO_CITY',feeMinor:29000,totalMinor:199000});
 expect(()=>makeSandboxQuote(source,'COURIER','реальный адрес')).toThrow(BadRequestException);
 expect(()=>makeSandboxQuote({...source,event:null},'EVENT')).toThrow(NotFoundException);
});
test('simulator requires the isolated runtime, market feature and dedicated enablement',()=>{
 const flags={USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true'};
 expect(marketSandboxEnabled(flags)).toBe(true);
 expect(marketSandboxEnabled({...flags,USD_SYNTHETIC_CANDIDATE:'false'})).toBe(false);
 expect(marketSandboxEnabled({...flags,USD_MARKET_PILOT_ENABLED:'false'})).toBe(false);
 expect(marketSandboxEnabled({...flags,USD_VENUE_LAN_MODE:'true'})).toBe(false);
 expect(marketSandboxEnabled({...flags,USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false'})).toBe(false);
});
test('test payment respects expiry, exact amount and explicit confirmation; decline never pays',()=>{
 const now=new Date('2026-12-13T21:00Z'),expiresAt=new Date('2026-12-13T21:15Z');
 const held={state:'HELD',currency:'RUB',expiresAt,totalMinor:199000};
 const approved={status:'APPROVE',confirmed:true,totalMinor:199000,currency:'RUB'};
 expect(sandboxPaymentDecision(held,approved,now)).toBe('APPROVED');
 expect(sandboxPaymentDecision(held,{...approved,status:'DECLINE'},now)).toBe('DECLINED');
 expect(()=>sandboxPaymentDecision(held,approved,expiresAt)).toThrow(ConflictException);
 expect(()=>sandboxPaymentDecision({...held,state:'CANCELLED'},approved,now)).toThrow(ConflictException);
 expect(()=>sandboxPaymentDecision(held,{...approved,totalMinor:1},now)).toThrow(ConflictException);
 expect(()=>sandboxPaymentDecision(held,{...approved,confirmed:false},now)).toThrow(BadRequestException);
});
