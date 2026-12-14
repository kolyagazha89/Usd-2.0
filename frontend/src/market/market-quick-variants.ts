type DraftInput={prefix:string;choices:string;caption:string;price:string};
type QuickRow={code:string;variant:string;priceMinor:number};
const header='SKU;Вариант;Штрихкод;Цена_коп;Активен';

export function marketRoubles(value:string){
 const text=value.trim();
 if(!/^\d+(?:[.,]\d{1,2})?$/.test(text))throw new Error('Введите цену в рублях, не больше двух знаков после запятой.');
 const [whole,decimals='']=text.replace(',','.').split('.');
 const minor=Number(whole)*100+Number(decimals.padEnd(2,'0'));
 if(!Number.isSafeInteger(minor)||minor<1||minor>10_000_000)throw new Error('Укажите цену от 0,01 до 100 000 рублей.');
 return minor;
}
export function quickVariantDraft({prefix,choices,caption,price}:DraftInput){
 const skuPrefix=prefix.trim().toUpperCase(),label=caption.trim().replace(/ +/g,' ');
 if(!/^[A-Z0-9][A-Z0-9_-]{0,47}$/.test(skuPrefix))throw new Error('Префикс артикула: до 48 знаков, латинские буквы, цифры, дефис или подчёркивание.');
 if(label.length>80||/[\x00-\x1f\x7f]/.test(label))throw new Error('Цвет или серия: до 80 символов в одну строку.');
 const sizes=choices.trim().toUpperCase().split(/[\s,;]+/).filter(Boolean);
 if(sizes.length<2||sizes.length>12||sizes.some(size=>!/^[A-Z0-9][A-Z0-9_-]{0,11}$/.test(size)))throw new Error('Введите от 2 до 12 коротких обозначений, например S, M, L.');
 if(new Set(sizes).size!==sizes.length)throw new Error('Каждое обозначение должно встречаться один раз.');
 const priceMinor=marketRoubles(price);
 const rows:QuickRow[]=sizes.map(size=>({code:skuPrefix+'-'+size,variant:label?label+' · '+size:size,priceMinor}));
 const protect=(value:string)=>/^[-=+@]/.test(value)?"'"+value:value;
 const csv=[header,...rows.map(row=>row.code+';"'+protect(row.variant).replace(/"/g,'""')+'";;'+row.priceMinor+';1')].join('\r\n')+'\r\n';
 return {rows,csv};
}
type CheckedRow={row:QuickRow;action:string;reason?:string};
export function quickVariantConfirmation(items:CheckedRow[],rows:QuickRow[]){
 return items.length===rows.length&&items.some(item=>item.action==='create')&&items.every((item,i)=>
  ['create','same'].includes(item.action)&&item.row.code===rows[i].code&&item.row.variant===rows[i].variant&&item.row.priceMinor===rows[i].priceMinor);
}
