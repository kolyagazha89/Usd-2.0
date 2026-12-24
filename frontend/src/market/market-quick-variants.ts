type DraftInput={prefix:string;choices:string;caption:string;price:string};
type QuickRow={code:string;variant:string;priceMinor:number;color?:string;size?:string};
const header='SKU;Вариант;Штрихкод;Цена_коп;Активен';

export function marketRoubles(value:string){
 const text=value.trim();
 if(!/^\d+(?:[.,]\d{1,2})?$/.test(text))throw new Error('Введите цену в рублях, не больше двух знаков после запятой.');
 const [whole,decimals='']=text.replace(',','.').split('.');
 const minor=Number(whole)*100+Number(decimals.padEnd(2,'0'));
 if(!Number.isSafeInteger(minor)||minor<1||minor>10_000_000)throw new Error('Укажите цену от 0,01 до 100 000 рублей.');
 return minor;
}
function draftFields({prefix,choices,caption,price}:DraftInput,structured:boolean){
 const skuPrefix=prefix.trim().toUpperCase(),label=caption.trim().replace(/ +/g,' ');
 if((skuPrefix||!structured)&&!/^[A-Z0-9][A-Z0-9_-]{0,47}$/.test(skuPrefix))throw new Error('Префикс артикула: до 48 знаков, латинские буквы, цифры, дефис или подчёркивание.');
 if(structured&&(!label||label.length>54||/[\p{Cc}\p{Cf}]/u.test(label)))throw new Error('Укажите цвет до 54 символов в одну строку.');
 if(!structured&&(label.length>80||/[\x00-\x1f\x7f]/.test(label)))throw new Error('Серия: до 80 символов в одну строку.');
 const sizes=choices.trim().toUpperCase().split(/[\s,;]+/).filter(Boolean);
 if(sizes.length<(structured?1:2)||sizes.length>12||sizes.some(size=>!/^[A-Z0-9][A-Z0-9_-]{0,11}$/.test(size))){
  throw new Error(structured?'Укажите от 1 до 12 размеров через запятую, например S, M, L.':'Введите от 2 до 12 коротких обозначений.');
 }
 if(new Set(sizes).size!==sizes.length)throw new Error('Каждое обозначение должно встречаться один раз.');
 return {prefix:skuPrefix,color:label,sizes,priceMinor:marketRoubles(price)};
}
export function quickSizeRunDraft(fields:DraftInput){
 const run=draftFields(fields,true);
 const {prefix,color,sizes,priceMinor}=run;
 const rows=sizes.map(size=>({code:prefix?prefix+'-'+size:'',variant:color+' · '+size,color,size,priceMinor}));
 return {run:{...run,prefix:prefix||undefined},rows};
}
export function quickVariantDraft(fields:DraftInput){
 const {prefix:skuPrefix,color:label,sizes,priceMinor}=draftFields(fields,false);
 const rows:QuickRow[]=sizes.map(size=>({code:skuPrefix+'-'+size,variant:label?label+' · '+size:size,priceMinor}));
 const protect=(value:string)=>/^[-=+@]/.test(value)?"'"+value:value;
 const csv=[header,...rows.map(row=>row.code+';"'+protect(row.variant).replace(/"/g,'""')+'";;'+row.priceMinor+';1')].join('\r\n')+'\r\n';
 return {rows,csv};
}
type CheckedRow={row:QuickRow;action:string;reason?:string};
export function quickVariantConfirmation(items:CheckedRow[],rows:QuickRow[]){
 return items.length===rows.length&&new Set(items.map(item=>item.row.code)).size===items.length&&items.some(item=>item.action==='create')&&items.every((item,i)=>
  ['create','same'].includes(item.action)&&(rows[i].code?item.row.code===rows[i].code:Boolean(rows[i].color)&&/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(item.row.code))&&item.row.variant===rows[i].variant&&item.row.priceMinor===rows[i].priceMinor&&
  (!rows[i].color||(item.row.color===rows[i].color&&item.row.size===rows[i].size)));
}
