export type ReceiptLineInput={skuId:string;quantity:string;price:string};
export type ReceiptLine={skuId:string;quantity:number;unitCostMinor:number};
export const maxReceiptLines=30;

export function receiptUnitCost(value:string):number|null{
 const match=/^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(value.trim());
 if(!match)return null;
 const n=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
 return n<=10_000_000?n:null;
}

export function receiptLines(input:readonly ReceiptLineInput[],allowedSkus:ReadonlySet<string>){
 const lines:ReceiptLine[]=[];
 let totalQuantity=0,totalMinor=0;
 const seen=new Set<string>();
 if(!input.length||input.length>maxReceiptLines)return {error:'Добавьте от 1 до '+maxReceiptLines+' позиций.',lines,totalQuantity,totalMinor};
 for(const [index,row] of input.entries()){
  const issue=(text:string)=>({error:'Строка '+(index+1)+': '+text,lines,totalQuantity,totalMinor});
  if(!allowedSkus.has(row.skuId))return issue('выберите товар.');
  if(seen.has(row.skuId))return issue('товар уже есть в накладной.');
  const quantity=/^\d{1,7}$/.test(row.quantity)?Number(row.quantity):0;
  if(quantity<1||quantity>1_000_000)return issue('укажите целое количество от 1 до 1 000 000.');
  const unitCostMinor=receiptUnitCost(row.price);
  if(unitCostMinor===null)return issue('укажите закупочную цену за штуку.');
  seen.add(row.skuId);lines.push({skuId:row.skuId,quantity,unitCostMinor});
  totalQuantity+=quantity;totalMinor+=quantity*unitCostMinor;
 }
 return {error:'',lines,totalQuantity,totalMinor};
}
