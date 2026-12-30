import {BadRequestException} from '@nestjs/common';
import {validRef,uuidPattern} from './entry-fee-admin-input';
import type {EntryFeeReceiptKind,EntryFeeTender} from '../generated/prisma/client';

type Common={operationId:string;cycleId:string;assessmentId:string;revision:number;currencyCode:string;currencyExponent:number;amountMinor:string;evidenceRef:string;confirmed:true};
type Tender={tender:EntryFeeTender;occurredAt:string};
type Adjustment={originalCollectionId:string;reason:string};
export type ReceiptInput=Common & (Tender|Adjustment|(Tender&Adjustment));
const invalid=():never=>{throw new BadRequestException('ENTRY_FEE_RECEIPT_INPUT_INVALID');};
const check=(value:unknown,pattern:RegExp):value is string=>typeof value==='string'&&value===value.trim()&&pattern.test(value);
export function parseReceiptInput(kind:EntryFeeReceiptKind,raw:unknown):ReceiptInput {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.getPrototypeOf(raw)!==Object.prototype)return invalid();
  const body=raw as Record<string,unknown>;
  const common=['operationId','cycleId','assessmentId','revision','currencyCode','currencyExponent','amountMinor','evidenceRef','confirmed'];
  const tender=kind==='CORRECTION_REVERSAL'?[]:['tender','occurredAt'];
  const adjust=kind==='COLLECTION'?[]:['originalCollectionId','reason'];
  const keys=[...common,...tender,...adjust];
  if(Object.keys(body).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(body,k)))return invalid();
  if(!check(body.operationId,uuidPattern)||!validRef(body.cycleId)||!validRef(body.assessmentId)||
    typeof body.revision!=='number'||!Number.isInteger(body.revision)||body.revision<1||body.revision>2147483647||
    !check(body.currencyCode,/^[A-Z]{3}$/)||typeof body.currencyExponent!=='number'||!Number.isInteger(body.currencyExponent)||
    body.currencyExponent<0||body.currencyExponent>4||Object.is(body.currencyExponent,-0)||
    !check(body.amountMinor,/^[1-9][0-9]{0,15}$/)||BigInt(body.amountMinor)>BigInt(Number.MAX_SAFE_INTEGER)||
    !check(body.evidenceRef,/^[\p{L}\p{N}][\p{L}\p{N}._:/-]{0,127}$/u)||body.confirmed!==true)return invalid();
  if(kind!=='CORRECTION_REVERSAL'){
    if(typeof body.tender!=='string'||!['CASH','CARD','BANK_TRANSFER','OTHER'].includes(body.tender)||
      !check(body.occurredAt,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/))return invalid();
    const at=new Date(body.occurredAt);
    if(!Number.isFinite(at.getTime())||at.toISOString()!==body.occurredAt||at.getTime()>Date.now()+60_000)return invalid();
  }
  if(kind!=='COLLECTION'&&(!validRef(body.originalCollectionId)||typeof body.reason!=='string'||body.reason!==body.reason.trim()||
    body.reason.length<1||body.reason.length>500||/[\x00-\x1f\x7f]/u.test(body.reason)))return invalid();
  return body as ReceiptInput;
}
