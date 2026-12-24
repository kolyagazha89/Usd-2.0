import {useEffect,useRef,useState} from 'react';
import {apiGet} from '../api';
import MarketProductScanner from './MarketProductScanner';

type Lookup={product:{id:string;title:string;isActive:boolean};sku:{id:string;code:string;variant:string;isActive:boolean}};
export type FoundStockProduct={id:string;productId:string;productTitle:string;code:string;label:string};

export default function MarketStockProductScan({onPicked}:{onPicked:(item:FoundStockProduct)=>void}){
 const [found,setFound]=useState('');
 const live=useRef(false),pick=useRef(onPicked);
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 useEffect(()=>{pick.current=onPicked},[onPicked]);
 return <section aria-label="Сканирование товара">
  <MarketProductScanner onLookup={async ({kind,value})=>{
   setFound('');
   const query=new URLSearchParams({kind,value});
   const result=await apiGet<Lookup>('/market/admin/sku-lookup?'+query.toString());
   if(!live.current)return;
   if(!result.sku.isActive)throw Error('Вариант отключён. Выберите действующий вариант товара.');
   const {sku,product}=result;
   const label=[product.title,sku.variant,sku.code].filter(Boolean).join(' · ');
   pick.current({id:sku.id,productId:product.id,productTitle:product.title,code:sku.code,label});
   setFound('Выбран товар: '+label);
  }}/>
  {found&&<p role="status">{found}</p>}
 </section>;
}
