import {jest} from '@jest/globals';
import {MarketCommercialPaymentService} from './market-commercial-payment.service';
import {MarketProviderPreviewService} from './market-provider-preview.service';

const now=new Date('2026-12-15T00:00:00Z');
const expiry=new Date('2099-12-16');
const actor={sub:'buyer',role:'PARTICIPANT'} as const;
const order={id:'order',warehouseId:'local',userId:'buyer',state:'HELD',totalMinor:170000,currency:'RUB',expiresAt:expiry,
 warehouse:{id:'local',name:'Точка',isActive:true},checkout:null,commercialPayments:[]};
const configured=[{stageId:'first',warehouseId:'local'},{stageId:'second',warehouseId:'local'},{stageId:'remote',warehouseId:'other'}];
const begin={buyerId:'buyer',orderId:'order',method:'EVENT',eventId:'second',expectedTotalMinor:170000,shopId:'42',test:true} as const;
const flags={USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_PROVIDER_PREVIEW:'true'};
let previousEnv:NodeJS.ProcessEnv;
beforeEach(()=>{previousEnv=process.env;process.env={...previousEnv,...flags,USD_VENUE_LAN_MODE:'false'}});
afterEach(()=>{process.env=previousEnv});

function fixture(){
 let eventPickups=configured;
 const tx={
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  $queryRaw:jest.fn<any>().mockResolvedValueOnce([{id:'order'}]).mockResolvedValueOnce([{now}]),
  siteSettings:{findUnique:jest.fn<any>().mockImplementation(async()=>({market:{eventPickups,paymentProvider:'YOOKASSA'}}))},
  stage:{findFirst:jest.fn<any>().mockImplementation(async ({where}:any)=>({id:where.id,name:where.id}))},
  marketOrder:{findFirst:jest.fn<any>().mockResolvedValue(order),findUniqueOrThrow:jest.fn<any>().mockResolvedValue(order)},
  marketCommercialPayment:{findFirst:jest.fn<any>().mockResolvedValue(null),create:jest.fn<any>().mockImplementation(async ({data}:any)=>(
   {...data,state:'OPEN',providerPaymentId:null}
  ))},
 };
 const db={...tx,$transaction:async (fn:any)=>fn(tx)} as any;
 const service=new MarketCommercialPaymentService(db);
 return {tx,service,preview:new MarketProviderPreviewService(db,service),use:(value:typeof configured)=>{eventPickups=value}};
}

test('provider preview offers only approved stages at the reserved warehouse',async()=>{
 const {preview,tx}=fixture();
 await expect(preview.view(actor,'order')).resolves.toMatchObject({options:[
  {method:'PICKUP',eventId:null},{method:'EVENT',eventId:'first'},{method:'EVENT',eventId:'second'},
 ]});
 expect(tx.stage.findFirst).not.toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({id:'remote'})}));
});

test('commercial preview snapshots the selected second stage, not the first one',async()=>{
 const {service,tx}=fixture();
 await expect(service.begin(begin)).resolves.toMatchObject({attempt:{eventId:'second',locationLabel:'second',warehouseId:'local'},action:'CREATE'});
 expect(tx.stage.findFirst).toHaveBeenCalledTimes(1);
});

test.each(['remote','unknown'])('commercial preview rejects %s without creating a payment',async eventId=>{
 const {service,tx}=fixture();
 await expect(service.begin({...begin,eventId})).rejects.toThrow('Выдача на выбранном этапе недоступна');
 expect(tx.marketCommercialPayment.create).not.toHaveBeenCalled();
});

test.each([null,'provider-attempt'])('removed stage stops payment creation, preserves already initiated checkout (%s)',async providerPaymentId=>{
 const {service,tx,use}=fixture();
 use([configured[0]]);
 tx.marketCommercialPayment.findFirst.mockResolvedValue({method:'EVENT',eventId:'second',totalMinor:170000,shopId:'42',test:true,
  state:providerPaymentId?'PENDING':'OPEN',providerPaymentId,createdAt:now,checkoutExpiresAt:expiry});
 await expect(service.begin(begin)).resolves.toMatchObject({action:providerPaymentId?'READ':'REVIEW',attempt:{eventId:'second'}});
 expect(tx.marketCommercialPayment.create).not.toHaveBeenCalled();
});
