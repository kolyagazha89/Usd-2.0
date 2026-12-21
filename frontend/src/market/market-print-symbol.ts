import {marketLabelKind} from './market-label-model.ts';

export type PaperFormat='a4'|'roll'|'wide';
// Usable width after padding and quiet zones that are included in the symbol.
// Rolls use 0.254mm modules (~2 dots at 203 dpi); wider A4 uses 0.2794mm. Never shrink.
export const labelFormatWidth:Record<PaperFormat,number>={a4:86,roll:53,wide:75};
export const labelModuleMm:Record<PaperFormat,number>={a4:.2794,roll:.254,wide:.254};
const quiet='0000000000';
// ISO/IEC 15417 Code 128 bar/space widths, indexed by symbol value.
const widths=('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
export function code128Modules(value:string){
 if(!/^[\x20-\x7e]{1,72}$/.test(value))return null;
 const symbols=Array.from(value,c=>c.charCodeAt(0)-32);
 const check=symbols.reduce((sum,n,i)=>sum+(i+1)*n,104)%103;
 return quiet+[104,...symbols,check,106].map(n=>Array.from(widths[n],(v,i)=>(i%2?'0':'1').repeat(Number(v))).join('')).join('')+quiet;
}
export function marketPrintSymbol(code:string,barcode:string|null,format:PaperFormat){
 const existing=marketLabelKind(code,barcode);
 if(!existing||existing.format==='EAN13')return existing;
 const data='USD:'+code,modules=code128Modules(data);
 return modules&&modules.length*labelModuleMm[format]<=labelFormatWidth[format]?{format:'CODE128',data} as const:existing;
}
export type PrintLine={id:string;copies:number};
export function printRun(queued:PrintLine[],current?:PrintLine):PrintLine[]|null{
 const result=new Map<string,number>();let total=0;
 for(const {id,copies} of current?[...queued,current]:queued){
  if(!id||!Number.isInteger(copies)||copies<1||(total+=copies)>24)return null;
  result.set(id,(result.get(id)??0)+copies);
 }
 return total?Array.from(result,([id,copies])=>({id,copies})):null;
}
