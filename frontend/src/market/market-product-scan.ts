import {ean13Pattern} from './market-label-model.ts';

export type MarketScanFormat='code_128'|'ean_13'|'qr_code'|'manual';
export type MarketSkuLookup={kind:'sku'|'barcode'|'manual';value:string};
const sku=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const labelFormats=[['USD:','code_128'],['USD-SKU:','code_128'],['USD-MARKET-SKU:','qr_code']] as const;
export function parseMarketScan(raw:string,format:MarketScanFormat):MarketSkuLookup|null{
 if(raw.length>128)return null;
 const value=format==='manual'?raw.trim():raw;
 const label=labelFormats.find(([prefix])=>value.startsWith(prefix));
 if(label){
  const [prefix,labelFormat]=label;
  if(format!=='manual'&&format!==labelFormat)return null;
  const code=value.slice(prefix.length);
  return sku.test(code)?{kind:'sku',value:code}:null;
 }
 if(format==='ean_13')return ean13Pattern(value)?{kind:'barcode',value}:null;
 if(format==='manual'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value))return {kind:'manual',value:value.toUpperCase()};
 return null;
}
