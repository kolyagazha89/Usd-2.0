import { BadRequestException } from '@nestjs/common';

// ISO 3166-1 alpha-2 registry snapshot from Debian iso-codes, 249 entries.
// Review against the official registry when upgrading the dataset; never infer
// country membership from Intl.DisplayNames alone (it accepts non-country codes).
const ISO_COUNTRIES = new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
/** Exact ISO country snapshot for scoped relation predicates; return a fresh copy. */
export const registeredIsoCountryCodes=():string[]=>[...ISO_COUNTRIES];
const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
// The catalog is not monetary/legal activation. Still exclude the no-currency,
// testing and reserve-accounting units; they are not participation currencies.
const NON_TENDER = new Set(['XXX','XTS','XDR','XSU']);
// These foundation identifiers are already reserved by migration, not an
// enumeration of supported future countries or their national series codes.
const FOUNDATION_SERIES = new Set(['RU','KZ','INT']);
const CREATE_KEYS = ['countryCode','countryName','currencyCode','seriesCode','seriesName','locales'] as const;
const EDIT_KEYS = ['countryName','seriesName','locales'] as const;

export type CountryDraftInput = {
 countryCode:string;countryName:string;currencyCode:string;seriesCode:string;seriesName:string;locales:string[];
};
export type CountryDraftEdit = Partial<Pick<CountryDraftInput,typeof EDIT_KEYS[number]>> & {expectedEditVersion:string};

function invalid(message:string):never {throw new BadRequestException(message);}
function objectInput(value:unknown,keys:readonly string[],requireAll:boolean):Record<string,unknown>{
 if(typeof value!=='object'||value===null||Array.isArray(value)||
    (Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null))return invalid('Некорректные данные черновика');
 const row=value as Record<string,unknown>,actual=Object.keys(row);
 if(!actual.length||actual.some(key=>!keys.includes(key))||
    (requireAll&&keys.some(key=>!Object.prototype.hasOwnProperty.call(row,key))))return invalid('Недопустимые или отсутствующие поля черновика');
 return row;
}
export function draftCountryCode(value:unknown):string{
 if(typeof value!=='string'||!/^[A-Z]{2}$/.test(value)||!ISO_COUNTRIES.has(value))return invalid('Укажите действительный код страны ISO 3166-1');
 return value;
}
function currencyCode(value:unknown):string{
 if(typeof value!=='string'||!/^[A-Z]{3}$/.test(value)||!CURRENCIES.has(value)||NON_TENDER.has(value))return invalid('Укажите действительный код валюты ISO 4217');
 return value;
}
function seriesCode(value:unknown):string{
 if(typeof value!=='string'||value.trim()!==value||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(value)||FOUNDATION_SERIES.has(value))return invalid('Недопустимый или зарезервированный код серии');
 return value;
}
function label(value:unknown,max:number):string{
 if(typeof value!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(value))return invalid('Некорректное название');
 const name=value.trim().normalize('NFC');
 if(!name||name.length>max)return invalid('Некорректная длина названия');
 return name;
}
function locales(value:unknown):string[]{
 if(!Array.isArray(value)||!value.length||value.length>8)return invalid('Укажите от одного до восьми языковых тегов');
 const result:string[]=[];
 for(const raw of value){
  if(typeof raw!=='string'||raw.length>35||raw.trim()!==raw||!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(raw))return invalid('Некорректный языковой тег');
  let canonical:string;
  try{
   [canonical]=Intl.getCanonicalLocales(raw);
   if(!canonical||!Intl.DateTimeFormat.supportedLocalesOf([canonical]).length)return invalid('Языковой тег не поддерживается');
  }catch{return invalid('Некорректный языковой тег');}
  if(result.includes(canonical))return invalid('Языковые теги не должны повторяться');
  result.push(canonical);
 }
 return result;
}
export function readCountryDraft(value:unknown):CountryDraftInput{
 const row=objectInput(value,CREATE_KEYS,true);
 return {
  countryCode:draftCountryCode(row.countryCode),countryName:label(row.countryName,120),
  currencyCode:currencyCode(row.currencyCode),seriesCode:seriesCode(row.seriesCode),
  seriesName:label(row.seriesName,160),locales:locales(row.locales),
 };
}
export function readCountryDraftEdit(value:unknown):CountryDraftEdit{
 const row=objectInput(value,[...EDIT_KEYS,'expectedEditVersion'],false);
 if(typeof row.expectedEditVersion!=='string'||!/^[a-f0-9]{64}$/.test(row.expectedEditVersion)||!EDIT_KEYS.some(key=>Object.hasOwn(row,key)))return invalid('Укажите актуальную версию и данные черновика');
 const edit:CountryDraftEdit={expectedEditVersion:row.expectedEditVersion};
 if(Object.prototype.hasOwnProperty.call(row,'countryName'))edit.countryName=label(row.countryName,120);
 if(Object.prototype.hasOwnProperty.call(row,'seriesName'))edit.seriesName=label(row.seriesName,160);
 if(Object.prototype.hasOwnProperty.call(row,'locales'))edit.locales=locales(row.locales);
 return edit;
}
