// EAN/UPC symbol character sets and GS1 check digit (GS1 General Specifications, sections 5.2 and 7.9).
const odd=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const parity=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const inverse=(bits:string)=>bits.replace(/[01]/g,bit=>bit==='0'?'1':'0');

export function ean13Pattern(value:string|null):string|null{
 if(!value||!/^[0-9]{13}$/.test(value))return null;
 const digits=Array.from(value,Number);
 const check=(10-digits.slice(0,12).reduce((sum,digit,index)=>sum+digit*(index%2===0?1:3),0)%10)%10;
 if(check!==digits[12])return null;
 const left=digits.slice(1,7).map((digit,index)=>parity[digits[0]][index]==='L'?odd[digit]:Array.from(inverse(odd[digit])).reverse().join(''));
 return '101'+left.join('')+'01010'+digits.slice(7).map(digit=>inverse(odd[digit])).join('')+'101';
}

export function marketStockQr(code:string){
 if(!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(code))return null;
 return {format:'QR',data:'USD-MARKET-SKU:'+code} as const;
}

export function marketManufacturerLabel(barcode:string|null){
 return barcode&&ean13Pattern(barcode)?{format:'EAN13',data:barcode} as const:null;
}

export function labelQuantity(raw:string){
 if(!/^[1-9]\d?$/.test(raw))return null;
 const copies=Number(raw);
 return copies<=24?copies:null;
}
