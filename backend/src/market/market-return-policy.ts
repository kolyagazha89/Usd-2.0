import {ConflictException} from '@nestjs/common';

export function returnCredit(issued:number,claimed:number,quantity:number,unitPriceMinor:number){
 if(![issued,claimed,quantity,unitPriceMinor].every(Number.isSafeInteger)||claimed<0||quantity<1||quantity>25||
  issued-claimed<quantity||unitPriceMinor<1||quantity*unitPriceMinor>100_000_000){
  throw new ConflictException('Количество для возврата превышает выданный остаток или цена недоступна.');
 }
 return quantity*unitPriceMinor;
}
export function returnTransition(state:string,action:string){
 if(state==='REQUESTED'&&action==='RECEIVE')return {state:'QUARANTINED',disposition:null,onHandDelta:0,movement:'QUARANTINE'} as const;
 if(state==='REQUESTED'&&action==='REJECT')return {state:'REJECTED',disposition:null,onHandDelta:0,movement:null} as const;
 if(state==='QUARANTINED'&&action==='RESTOCK')return {state:'TEST_REFUNDED',disposition:'RESTOCK',onHandDelta:1,movement:'RETURN_RESTOCK'} as const;
 if(state==='QUARANTINED'&&action==='SCRAP')return {state:'TEST_REFUNDED',disposition:'SCRAP',onHandDelta:0,movement:'RETURN_SCRAP'} as const;
 throw new ConflictException('Действие недоступно для текущего статуса возврата.');
}
