import {ConflictException} from '@nestjs/common';
export function canDispatch({onHand,reserved}:{onHand:number;reserved:number},quantity:number){
 return Number.isInteger(quantity)&&quantity>0&&quantity<=1_000_000&&onHand-reserved>=quantity;
}
export function transferClose(state:string,action:string,fromId:string,toId:string){
 if(state==='IN_TRANSIT'&&action==='RECEIVE')return {kind:'TRANSFER_IN',state:'RECEIVED',warehouseId:toId} as const;
 if(state==='IN_TRANSIT'&&action==='RETURN')return {kind:'TRANSFER_RETURN',state:'RETURNED',warehouseId:fromId} as const;
 throw new ConflictException('Тестовое перемещение уже закрыто или операция недоступна.');
}
