import {minorToInput,validExponent,type TariffTarget} from '../admin/country-tariff-model.ts';
import type {CountryDetail,FeeHistory,PriceCountry,PriceStage,StageDetail,StageList,Tariff} from '../admin/tariff-editor-types.ts';
export const partnerTariffPath='/participant/partner-tariffs';
export const partnerTariffBase='/entry-fees/partner';
export type PartnerTariffScope={countryCode:string;seriesCode:string};
export const partnerTariffUiEnabled=(gate:unknown,venue:boolean)=>gate==='partner-country-tariff-admin-v1'&&!venue;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=250&&!/[\p{Cc}\p{Bidi_Control}]/u.test(x);
const stamp=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
export const validPartnerTariffScope=(x:unknown):x is PartnerTariffScope=>obj(x)&&typeof x.countryCode==='string'&&/^[A-Z]{2}$/.test(x.countryCode)&&x.countryCode!=='RU'&&typeof x.seriesCode==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(x.seriesCode)&&!['RU','INT'].includes(x.seriesCode);
function parseVersion(raw:unknown,country:Pick<PriceCountry,'code'|'currencyCode'|'currencyExponent'>,stageId?:string):Tariff|null|undefined{
 if(raw===null)return null;
 if(!obj(raw)||!id(raw.id)||!integer(raw.revision,1,2147483647)||raw.countryCode!==country.code||raw.currencyCode!==country.currencyCode||raw.currencyExponent!==country.currencyExponent||!validExponent(raw.currencyExponent)||typeof raw.enabled!=='boolean'||typeof raw.baseMinor!=='string'||typeof raw.additionalClassMinor!=='string'||minorToInput(raw.baseMinor,raw.currencyExponent)===null||minorToInput(raw.additionalClassMinor,raw.currencyExponent)===null||!stamp(raw.createdAt)||(stageId?raw.stageId!==stageId:Object.hasOwn(raw,'stageId')))return undefined;
 return {id:raw.id,revision:raw.revision,currencyCode:country.currencyCode,currencyExponent:raw.currencyExponent,enabled:raw.enabled,baseMinor:raw.baseMinor,additionalClassMinor:raw.additionalClassMinor,createdAt:raw.createdAt};
}
const sameVersion=(a:Tariff|null|undefined,b:Tariff|null|undefined)=>a!==undefined&&b!==undefined&&JSON.stringify(a)===JSON.stringify(b);
function parseCountry(raw:unknown,scope:PartnerTariffScope):PriceCountry|null{
 if(!obj(raw)||!validPartnerTariffScope(scope)||raw.code!==scope.countryCode||!label(raw.name)||raw.isEnabled!==true||typeof raw.currencyCode!=='string'||!/^[A-Z]{3}$/.test(raw.currencyCode)||(raw.currencyExponent!==null&&!validExponent(raw.currencyExponent))||(raw.expectedCurrencyExponent!==null&&!validExponent(raw.expectedCurrencyExponent)))return null;
 const country={code:scope.countryCode,name:raw.name,isEnabled:true,currencyCode:raw.currencyCode,currencyExponent:raw.currencyExponent as number|null,expectedCurrencyExponent:raw.expectedCurrencyExponent as number|null};
 const current=parseVersion(raw.current,country);if(current===undefined)return null;
 return {...country,current};
}
export function parsePartnerTariffCountries(raw:unknown,scope:PartnerTariffScope):PriceCountry|null{
 return obj(raw)&&Array.isArray(raw.items)&&raw.items.length===1?parseCountry(raw.items[0],scope):null;
}
function parseHistory(raw:unknown,country:PriceCountry,stageId?:string,before?:number):FeeHistory|null{
 if(!obj(raw)||!Array.isArray(raw.items)||raw.items.length>50||(raw.nextBeforeRevision!==null&&!integer(raw.nextBeforeRevision,1,2147483647)))return null;
 const items:Tariff[]=[];let prior=before??2147483648;const ids=new Set<string>();
 for(const row of raw.items){const v=parseVersion(row,country,stageId);if(!v||v.revision>=prior||ids.has(v.id))return null;items.push(v);prior=v.revision;ids.add(v.id);}
 if(raw.nextBeforeRevision!==null&&(items.length!==50||raw.nextBeforeRevision!==prior))return null;
 return {items,nextBeforeRevision:raw.nextBeforeRevision as number|null};
}
export function parsePartnerCountryDetail(raw:unknown,scope:PartnerTariffScope,before?:number):CountryDetail|null{
 if(!obj(raw))return null;
 const country=parseCountry(raw.country,scope);if(!country)return null;
 const current=parseVersion(raw.current,country),history=parseHistory(raw.history,country,undefined,before);
 return sameVersion(current,country.current)&&history?{country,current:country.current,history}:null;
}
function parseStage(raw:unknown,scope:PartnerTariffScope):PriceStage|null{
 if(!obj(raw)||!validPartnerTariffScope(scope)||!id(raw.id)||!label(raw.name)||!integer(raw.stageNumber,1,2147483647)||typeof raw.status!=='string'||!['DRAFT','PUBLISHED','COMPLETED','CANCELLED'].includes(raw.status)||raw.isDeleted!==false||raw.hostCountryCode!==scope.countryCode||!obj(raw.season)||!id(raw.season.id)||!label(raw.season.name)||!integer(raw.season.year,2000,3000)||raw.season.seriesCode!==scope.seriesCode)return null;
 const country=parseCountry(raw.country,scope);if(!country)return null;
 const override=parseVersion(raw.override,country,raw.id),inherited=parseVersion(raw.inheritedCountryTariff,country),effective=parseVersion(raw.effective,country,override?raw.id:undefined);
 if(override===undefined||!sameVersion(inherited,country.current)||!sameVersion(effective,override??country.current))return null;
 return {id:raw.id,name:raw.name,stageNumber:raw.stageNumber,status:raw.status,isDeleted:false,season:{id:raw.season.id,name:raw.season.name,year:raw.season.year,seriesCode:scope.seriesCode},hostCountryCode:scope.countryCode,country,override,inheritedCountryTariff:country.current,effective:override??country.current};
}
export function parsePartnerStages(raw:unknown,scope:PartnerTariffScope,page:number):StageList|null{
 if(!obj(raw)||!Array.isArray(raw.items)||!obj(raw.pagination)||raw.pagination.page!==page||!integer(page,1,100000)||raw.pagination.limit!==50||!integer(raw.pagination.total,0,Number.MAX_SAFE_INTEGER)||raw.pagination.pages!==Math.ceil(raw.pagination.total/50)||raw.items.length!==Math.min(50,Math.max(0,raw.pagination.total-(page-1)*50)))return null;
 const items:PriceStage[]=[];const ids=new Set<string>();
 for(const row of raw.items){const stage=parseStage(row,scope);if(!stage||ids.has(stage.id))return null;items.push(stage);ids.add(stage.id);}
 return {items,pagination:{page,limit:50,total:raw.pagination.total,pages:raw.pagination.pages}};
}
export function parsePartnerStageDetail(raw:unknown,scope:PartnerTariffScope,stageId:string,before?:number):StageDetail|null{
 if(!obj(raw))return null;
 const stage=parseStage(raw.stage,scope);if(!stage||stage.id!==stageId||!stage.country)return null;
 const history=parseHistory(raw.history,stage.country,stageId,before);
 return history?{stage,history}:null;
}
export function partnerCountryTarget(country:PriceCountry):TariffTarget{return {kind:'country',id:country.code,currencyCode:country.currencyCode,currencyExponent:country.currencyExponent,currentId:country.current?.id??null}}
export function partnerStageTarget(stage:PriceStage):TariffTarget{return {kind:'stage',id:stage.id,currentId:stage.override?.id??null,currencyCode:stage.country?.currencyCode??null,currencyExponent:stage.country?.currencyExponent??null,hostCountryCode:!stage.isDeleted&&['DRAFT','PUBLISHED'].includes(stage.status)?stage.hostCountryCode:null,seasonId:stage.season.id,seriesCode:stage.season.seriesCode}}
export function confirmsPartnerReceipt(raw:unknown,body:Record<string,unknown>,target:TariffTarget,scope:PartnerTariffScope){
 if(!validPartnerTariffScope(scope)||!obj(raw)||raw.operationId!==body.operationId||raw.mode!==body.mode||raw.originalVersionId!==body.expectedCurrentVersionId||!stamp(raw.createdAt)||!target.currencyCode)return false;
 if(body.mode==='INHERIT')return target.kind==='stage'&&raw.resultVersionId===null&&raw.version===null;
 if(body.mode!=='SET'||!id(raw.resultVersionId))return false;
 const v=parseVersion(raw.version,{code:scope.countryCode,currencyCode:target.currencyCode,currencyExponent:target.currencyExponent},target.kind==='stage'?target.id:undefined);
 return !!v&&v.id===raw.resultVersionId&&v.enabled===body.enabled&&v.baseMinor===body.baseMinor&&v.additionalClassMinor===body.additionalClassMinor;
}
