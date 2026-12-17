import type {CartLine,DeliveryQuote,ReceivingOption} from './market-model';
type DeliveryPreview={warehouseId:string;currency:'RUB';goodsMinor:number;lines:{skuId:string;priceMinor:number}[];choices:DeliveryQuote[]};
export type MarketReceivingOptions={options:ReceivingOption[];delivery?:DeliveryPreview};
const positiveMoney=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;

export function basketReceiving(data:MarketReceivingOptions,lines:CartLine[]){
 const options=Array.isArray(data.options)?data.options:[];
 const basic=options.filter(option=>option.method!=='COURIER');
 const warehouse=options.find(option=>option.method==='COURIER');
 if(data.delivery===undefined)return {options:warehouse?[...basic,{...warehouse,label:''}]:basic};
 const v=data.delivery;
 if(!v||v.currency!=='RUB'||!positiveMoney(v.goodsMinor)||v.goodsMinor>100_000_000||!Array.isArray(v.lines)||v.lines.length!==lines.length||
  !Array.isArray(v.choices)||!v.choices.length||!options.some(option=>option.method==='COURIER'&&option.warehouseId===v.warehouseId))return {options:basic};
 const priceBySku=new Map(v.lines.map(row=>[row?.skuId,row?.priceMinor]));
 let total=0;
 for(const {skuId,quantity} of lines){
  const price=priceBySku.get(skuId);
  if(!positiveMoney(price))return {options:basic};
  total+=price*quantity;
 }
 if(total!==v.goodsMinor)return {options:basic};
 const quotes=v.choices.filter(row=>row&&typeof row.destination==='string'&&/^[A-Z_]{1,24}$/.test(row.destination)&&
  typeof row.label==='string'&&row.label.trim()&&positiveMoney(row.feeMinor)&&positiveMoney(row.totalMinor)&&
  row.totalMinor<=100_100_000&&row.totalMinor===v.goodsMinor+row.feeMinor);
 if(quotes.length!==v.choices.length||new Set(quotes.map(row=>row.destination)).size!==quotes.length)return {options:basic};
 return {options:[...basic,...quotes.map((quote):ReceivingOption=>({
  method:'COURIER',warehouseId:v.warehouseId,label:quote.label,delivery:quote,
 }))],priceBySku};
}
