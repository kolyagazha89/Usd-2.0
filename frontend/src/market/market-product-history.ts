import type {marketVariantMatrix} from './market-model';

export type MarketProductChoice={productId:string;color:string;size:string;skuId:string};

// Keep only the explicit selection on this history entry. Re-resolve the
// photo, price and available quantity from the current product and cart.
export function restoreProductChoice(choice:MarketProductChoice|undefined,productId:string,matrix:ReturnType<typeof marketVariantMatrix>){
 const rows=choice?.productId===productId?matrix?.rows.get(choice.color):undefined;
 if(!choice||!rows)return {color:'',size:''};
 const sku=rows.get(choice.size);
 return {color:choice.color,size:sku&&sku.id===choice.skuId?choice.size:''};
}

export function rememberProductChoice(choice:MarketProductChoice,history:Pick<History,'state'|'replaceState'>=window.history){
 try{
  history.replaceState({...history.state,usdMarketChoice:choice},'');
 }catch{/* Selection still works in this view if the browser blocks history writes. */}
}
