import {randomUUID} from 'node:crypto';
import {jest} from '@jest/globals';
import {Reflector} from '@nestjs/core';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {ROLES_KEY} from '../auth/roles.decorator';
import {MarketCommercialCourierController,type MarketCommercialCourierOperatorPort} from './market-commercial-courier.controller';

const actor={sub:'courier-operator',role:'ADMIN'} as const;
const orderId=randomUUID(),key=randomUUID();
const fixture=()=>{
 const operation=jest.fn<(...args:unknown[])=>Promise<null>>().mockResolvedValue(null);
 const pdf=Buffer.from('%PDF-1.6\nsynthetic only');
 const courier={
  operatorView:jest.fn().mockResolvedValue({shipment:null,actions:{assemble:true}}),
  dispatchReadback:jest.fn().mockResolvedValue({result:'NOT_OBSERVED'}),
  assemble:operation,submit:operation,reconcile:operation,cancel:operation,confirmDispatch:operation,requestDocument:operation,
  requestRefusal:jest.fn().mockResolvedValue(null),requestFullCustomerReturn:jest.fn().mockResolvedValue(null),
  document:jest.fn().mockResolvedValue(pdf),
 } as unknown as MarketCommercialCourierOperatorPort;
 const receipt=jest.fn<(...args:unknown[])=>Promise<null>>().mockResolvedValue(null);
 const original={NODE_ENV:process.env.NODE_ENV,USD_CDEK_ORDER_PREVIEW:process.env.USD_CDEK_ORDER_PREVIEW};
 process.env.NODE_ENV='production';delete process.env.USD_CDEK_ORDER_PREVIEW;
 const restore=()=>{
  for(const [k,v] of Object.entries(original))if(v===undefined)delete process.env[k];else process.env[k]=v;
 };
 return {courier,operation,pdf,receipt,restore,controller:new MarketCommercialCourierController(courier,receipt)};
};
const req={user:actor} as AuthenticatedRequest;
test('mounted controller is permanent ADMIN-only and forwards no client identity or provider locator',async()=>{
 const {controller,courier,operation,restore}=fixture();
 try{
  expect(new Reflector().get(ROLES_KEY,MarketCommercialCourierController)).toEqual(['ADMIN']);
  await expect(controller.view(req,orderId)).resolves.toMatchObject({shipment:null});
  expect(courier.operatorView).toHaveBeenCalledWith(actor,orderId);
  expect(()=>controller.submit(req,orderId,{carrierId:'foreign'})).toThrow();
  expect(operation).not.toHaveBeenCalled();
  await controller.submit(req,orderId,{});
  expect(operation).toHaveBeenLastCalledWith(actor,orderId);
  await controller.readback(req,orderId,key);
  expect(courier.dispatchReadback).toHaveBeenCalledWith(actor,orderId,key);
  process.env.USD_CDEK_ORDER_PREVIEW='true';
  expect(()=>controller.view(req,orderId)).toThrow();
  expect(courier.operatorView).toHaveBeenCalledTimes(1);
 }finally{restore();}
});
test('document is served using fixed binary attachment names; unbound document kind is rejected',async()=>{
 const {controller,courier,pdf,restore}=fixture();
 try{
  await expect(controller.download(req,orderId,'invoice')).rejects.toMatchObject({status:400});
  expect(courier.document).not.toHaveBeenCalled();
  const file=await controller.download(req,orderId,'waybill');
  expect(file.getHeaders()).toMatchObject({type:'application/pdf',disposition:'attachment; filename="usd-cdek-waybill.pdf"',length:pdf.length});
  expect(courier.document).toHaveBeenCalledWith(actor,orderId,'waybill');
 }finally{restore();}
});

test('courier intake requires physical confirmation, exact requested units and a reverse tracking string', async () => {
 const {controller,receipt,restore}=fixture();
 const input={requestKey:key,warehouseId:'warehouse-a',reverseTracking:'123456789',reason:'REFUSAL',physicalReceived:true,
   lines:[{lineId:randomUUID(),quantity:2}]};
 try{
  expect(()=>controller.receiveReturn(req,orderId,{...input,physicalReceived:false})).toThrow();
  expect(()=>controller.receiveReturn(req,orderId,{...input,reverseTracking:123456789})).toThrow();
  expect(()=>controller.receiveReturn(req,orderId,{...input,directProviderId:'forged'})).toThrow();
  expect(receipt).not.toHaveBeenCalled();
  await controller.receiveReturn(req,orderId,input);
  expect(receipt).toHaveBeenCalledWith(actor,orderId,input);
 }finally{restore();}
});

test('refusal and full client-return requests are separate account-scoped commands, never arbitrary partial shipment mutations',async()=>{
 const {controller,courier,restore}=fixture();
 try{
  expect(()=>controller.requestCustomerReturn(req,orderId,{lines:[{lineId:randomUUID(),quantity:1}]})).toThrow();
  expect(()=>controller.requestRefusal(req,orderId,{reverseTracking:'123456789'})).toThrow();
  expect(courier.requestFullCustomerReturn).not.toHaveBeenCalled();expect(courier.requestRefusal).not.toHaveBeenCalled();
  await controller.requestCustomerReturn(req,orderId,{});
  await controller.requestRefusal(req,orderId,{});
  expect(courier.requestFullCustomerReturn).toHaveBeenCalledWith(actor,orderId);
  expect(courier.requestRefusal).toHaveBeenCalledWith(actor,orderId);
 }finally{restore();}
});
