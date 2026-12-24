import {createHash} from 'node:crypto';
import {ConflictException} from '@nestjs/common';

export type ShipmentAction='PACK'|'SEND'|'DELIVER';
export type ShipmentState='PACKED'|'SENT'|'DELIVERED';

export function canSimulateShipment(state:string,method:string,warehouseId:string,checkoutPoint:string,destination:string|null){
 return state==='TEST_PAID'&&method==='COURIER'&&warehouseId===checkoutPoint&&
  (destination==='DEMO_CITY'||destination==='DEMO_REGION');
}

export function shipmentTransition(current:ShipmentState|null,action:ShipmentAction):{next:ShipmentState;removeStock:boolean;allowReturn:boolean}{
 if(!current&&action==='PACK')return {next:'PACKED',removeStock:false,allowReturn:false};
 if(current==='PACKED'&&action==='SEND')return {next:'SENT',removeStock:true,allowReturn:false};
 if(current==='SENT'&&action==='DELIVER')return {next:'DELIVERED',removeStock:false,allowReturn:true};
 throw new ConflictException('Тестовый статус доставки изменился. Обновите список.');
}

export function syntheticTracking(orderId:string){
 return 'USD-TST-'+createHash('sha256').update('market-courier-v1:'+orderId).digest('hex').slice(0,12).toUpperCase();
}
