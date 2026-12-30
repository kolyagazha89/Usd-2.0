const maximum=9007199254740991n;
export const validExponent=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=4;
function validMinor(value:unknown):value is string{return typeof value==='string'&&/^(?:0|[1-9]\d{0,15})$/.test(value)&&BigInt(value)<=maximum;}
export function parseMinor(value:string,exponent:unknown):string|null{
 if(!validExponent(exponent)||typeof value!=='string'||value.length>60)return null;
 const normalized=value.trim().replace(/[\u00a0\u202f]/g,' ');
 if(!/^(?:\d+|\d{1,3}(?: \d{3})+)(?:[.,]\d+)?$/.test(normalized))return null;
 const [whole,fraction='']=normalized.replace(/ /g,'').split(/[.,]/);
 if(fraction.length>exponent)return null;
 const amount=BigInt(whole+fraction.padEnd(exponent,'0'));
 return amount<=maximum?String(amount):null;
}
export function minorToInput(value:unknown,exponent:unknown):string|null{
 if(!validExponent(exponent)||!validMinor(value))return null;
 if(!exponent)return value;
 const padded=value.padStart(exponent+1,'0');
 return padded.slice(0,-exponent)+'.'+padded.slice(-exponent);
}
export function formatMinor(value:unknown,exponent:unknown,currencyCode:unknown):string{
 const decimal=minorToInput(value,exponent);
 if(decimal===null||typeof currencyCode!=='string'||!/^[A-Z]{3}$/.test(currencyCode))return '—';
 const [whole,fraction]=decimal.split('.');
 return new Intl.NumberFormat('ru-RU').format(BigInt(whole))+(fraction===undefined?'':','+fraction)+' '+currencyCode;
}
export function quoteTotal(base:unknown,additional:unknown,count:number):string|null{
 if(!validMinor(base)||!validMinor(additional)||!Number.isInteger(count)||count<1||count>100)return null;
 const total=BigInt(base)+BigInt(additional)*BigInt(count-1);
 return total<=maximum?String(total):null;
}
export function canEditCountryTariffs(user:{role?:string;sportAuthorityMode?:string|null}|null|undefined,venue=false){return !venue&&user?.role==='ADMIN'&&(!user.sportAuthorityMode||user.sportAuthorityMode==='LEGACY_RU');}
export type TariffTarget={kind:'country'|'stage';id:string;currentId:string|null;currencyCode:string|null;currencyExponent:number|null;hostCountryCode?:string|null;seasonId?:string|null;seriesCode?:string|null};
export type TariffInput={mode:'SET';base:string;additional:string;enabled:boolean}|{mode:'INHERIT'};
export function tariffWriteBody(target:TariffTarget,operationId:string,input:TariffInput){
 if(!target.currencyCode||!/^[A-Z]{3}$/.test(target.currencyCode)||!validExponent(target.currencyExponent))return null;
 const common={operationId,expectedCurrentVersionId:target.currentId,mode:input.mode,currencyCode:target.currencyCode,currencyExponent:target.currencyExponent};
 if(target.kind==='country'&&input.mode==='INHERIT')return null;
 const context=target.kind==='stage'?{expectedHostCountryCode:target.hostCountryCode,expectedSeasonId:target.seasonId,expectedSeriesCode:target.seriesCode}:null;
 if(context&&(!context.expectedHostCountryCode||!context.expectedSeasonId||!context.expectedSeriesCode))return null;
 if(input.mode==='INHERIT')return {...common,...context};
 const baseMinor=parseMinor(input.base,target.currencyExponent),additionalClassMinor=parseMinor(input.additional,target.currencyExponent);
 if(baseMinor===null||additionalClassMinor===null)return null;
 return {...common,...context,enabled:input.enabled,baseMinor,additionalClassMinor};
}
