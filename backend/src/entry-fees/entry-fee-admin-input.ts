import { BadRequestException } from '@nestjs/common';
import { isoCurrencyExponent } from './iso-currency-exponent';
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const valid = (value: unknown, pattern: RegExp): value is string =>
  typeof value === 'string' && value === value.trim() && pattern.test(value);
export const validRef = (value:unknown):value is string => valid(value,/^[A-Za-z0-9_-]{1,128}$/);
export const validCountry = (value:unknown):value is string => valid(value,/^[A-Z]{2}$/);
export const validSeries = (value:unknown):value is string => valid(value,/^[A-Z][A-Z0-9_-]{1,31}$/);
export type ScopeKind = 'COUNTRY'|'STAGE';
type Common = {operationId:string; expectedCurrentVersionId:string|null; currencyCode:string; currencyExponent:number};
type StageExpectation = {expectedHostCountryCode:string;expectedSeasonId:string;expectedSeriesCode:string};
type SetFields = {mode:'SET';enabled:boolean;baseMinor:string;additionalClassMinor:string};
export type CountryTariffEdit = Common & SetFields;
export type StageTariffEdit = Common & StageExpectation & (SetFields|{mode:'INHERIT'});
export type TariffEdit = CountryTariffEdit|StageTariffEdit;
const invalid = ():never=>{throw new BadRequestException('ENTRY_FEE_INPUT_INVALID');};
function minor(value:unknown):value is string {
  return valid(value,/^(0|[1-9][0-9]{0,15})$/) && BigInt(value)<=BigInt(Number.MAX_SAFE_INTEGER);
}
export function parseTariffEdit(kind:ScopeKind, raw:unknown):TariffEdit {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.getPrototypeOf(raw)!==Object.prototype) return invalid();
  const body=raw as Record<string,unknown>;
  const common=['operationId','expectedCurrentVersionId','mode','currencyCode','currencyExponent'];
  const stage=kind==='STAGE'?['expectedHostCountryCode','expectedSeasonId','expectedSeriesCode']:[];
  if(body.mode!=='SET'&&(kind!=='STAGE'||body.mode!=='INHERIT')) return invalid();
  const set=body.mode==='SET'?['enabled','baseMinor','additionalClassMinor']:[];
  const keys=[...common,...stage,...set];
  if(Object.keys(body).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(body,k))) return invalid();
  if(!valid(body.operationId,uuidPattern)||(body.expectedCurrentVersionId!==null&&!validRef(body.expectedCurrentVersionId))||
    !valid(body.currencyCode,/^[A-Z]{3}$/)||typeof body.currencyExponent!=='number'||
    !Number.isInteger(body.currencyExponent)||Object.is(body.currencyExponent,-0)||
    isoCurrencyExponent(body.currencyCode)!==body.currencyExponent) return invalid();
  if(kind==='STAGE'&&(!validCountry(body.expectedHostCountryCode)||!validRef(body.expectedSeasonId)||!validSeries(body.expectedSeriesCode))) return invalid();
  if(body.mode==='SET'&&(typeof body.enabled!=='boolean'||!minor(body.baseMinor)||!minor(body.additionalClassMinor))) return invalid();
  return body as TariffEdit;
}
export function parsePage(value:unknown, defaultValue:number, maximum:number):number {
  if(value===undefined) return defaultValue;
  if(!valid(value,/^[1-9][0-9]{0,9}$/)||Number(value)>maximum) return invalid();
  return Number(value);
}
