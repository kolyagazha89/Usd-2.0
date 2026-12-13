import {BadRequestException} from '@nestjs/common';

export const variantCsvHeader='SKU;Вариант;Штрихкод;Цена_коп;Активен';
const maxRows=200;
export const variantCsvMaxBytes=128_000;
export type VariantCsvRow={code:string;variant:string;barcode:string|null;priceMinor:number;isActive:boolean};
export type ExistingVariant=VariantCsvRow&{id:string;productId:string};

function split(line:string,n:number){
 const fields:string[]=[];
 let value='',quoted=false,finished=false;
 for(let i=0;i<line.length;i++){
  const char=line[i];
  if(quoted){
   if(char==='"'){
    if(line[i+1]==='"'){value+='"';i++;}
    else{quoted=false;finished=true;}
   }else value+=char;
  }else if(char===';'){fields.push(value);value='';finished=false;}
  else if(char==='"'&&!value&&!finished)quoted=true;
  else if(char==='"'||finished)throw new BadRequestException('Строка '+n+': неверные кавычки.');
  else value+=char;
 }
 if(quoted)throw new BadRequestException('Строка '+n+': незакрытые кавычки.');
 fields.push(value);
 return fields;
}
const codeFormat=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const barcodeFormat=/^[0-9]{6,40}$/;
const formula=/^[=+@-]/;
const protectedText=(value:string)=>formula.test(value)? "'"+value:value;
function sheetCell(value:string){return '"'+protectedText(value).replace(/"/g,'""')+'"';}
export function marketVariantCsv(rows:VariantCsvRow[]){
 return [variantCsvHeader,...rows.map(row=>[row.code,sheetCell(row.variant),row.barcode??'',row.priceMinor,row.isActive?1:0].join(';'))].join('\r\n')+'\r\n';
}
export function parseMarketVariantCsv(raw:string):VariantCsvRow[]{
 if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>variantCsvMaxBytes)throw new BadRequestException('CSV не больше 128 КБ.');
 const lines=raw.replace(/^\ufeff/,'').split(/\r?\n/);
 if(lines.shift()!==variantCsvHeader)throw new BadRequestException('Заголовок не совпадает. Скачайте шаблон вариантов.');
 const rows:VariantCsvRow[]=[],codes=new Set<string>(),barcodes=new Set<string>();
 for(const [index,line] of lines.entries()){
  const n=index+2;
  if(!line.trim())continue;
  if(rows.length>=maxRows)throw new BadRequestException('До 200 вариантов в одном CSV.');
  const fields=split(line,n);
  if(fields.length!==5)throw new BadRequestException('Строка '+n+': нужно пять полей.');
  const [code,value,barcodeRaw,priceRaw,active]=fields.map(field=>field.trim());
  let variant=value.replace(/ +/g,' ');
  if(variant.startsWith("'")&&formula.test(variant.slice(1)))variant=variant.slice(1);
  if(!codeFormat.test(code))throw new BadRequestException('Строка '+n+': проверьте SKU.');
  if(!variant||variant.length>100||/[\x00-\x1f\x7f]/.test(variant))throw new BadRequestException('Строка '+n+': вариант не длиннее 100 символов.');
  const barcode=barcodeRaw||null;
  if(barcode&&!barcodeFormat.test(barcode))throw new BadRequestException('Строка '+n+': неверный штрихкод.');
  if(!/^\d{1,8}$/.test(priceRaw)||Number(priceRaw)<1||Number(priceRaw)>10_000_000){
   throw new BadRequestException('Строка '+n+': цена в целых копейках, от 1 до 10 000 000.');
  }
  if(active!=='0'&&active!=='1')throw new BadRequestException('Строка '+n+': «Активен» укажите 1 или 0.');
  if(codes.has(code)||barcode&&barcodes.has(barcode))throw new BadRequestException('Строка '+n+': повтор SKU или штрихкода.');
  codes.add(code);if(barcode)barcodes.add(barcode);
  rows.push({code,variant,barcode,priceMinor:Number(priceRaw),isActive:active==='1'});
 }
 if(!rows.length)throw new BadRequestException('В CSV нет вариантов.');
 return rows;
}
export function planVariantCsv(productId:string,rows:VariantCsvRow[],existing:ExistingVariant[]){
 const codes=new Map(existing.map(row=>[row.code,row]));
 const barcodes=new Map(existing.flatMap(row=>row.barcode?[[row.barcode,row] as const]:[]));
 return rows.map(row=>{
  const before=codes.get(row.code),collision=row.barcode?barcodes.get(row.barcode):null;
  if(before&&before.productId!==productId)return {action:'conflict' as const,row,before:null,reason:'Этот SKU принадлежит другому товару.'};
  if(collision&&collision.id!==before?.id)return {action:'conflict' as const,row,before:null,reason:'Этот штрихкод уже используется другим вариантом.'};
  if(!before)return {action:'create' as const,row,before:null};
  const changed=before.variant!==row.variant||before.barcode!==row.barcode||before.priceMinor!==row.priceMinor||before.isActive!==row.isActive;
  return {action:changed?'update' as const:'same' as const,row,before};
 });
}
