import {createHash} from 'node:crypto';
import {ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {LiveMerchantPolicy} from './provider-live/yookassa-live';
import {commercialAdmissionAllowed,readLiveDeliveryVatCode,readLiveMerchantConfig} from './market-commercial-config';
import {assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {loadCommercialFiscalClassifications} from './market-sku-fiscal.service';

export type CommercialFiscalClassification={
 skuId:string;vatCode:number;marking:'NOT_REQUIRED'|'REQUIRED'|'UNCLASSIFIED';fiscalApprovalId:string;markingApprovalId:string;
};
export type CommercialFiscalAdmission={
 merchant:LiveMerchantPolicy;classifications:readonly CommercialFiscalClassification[];deliveryVatCode?:number;
};
export type CommercialFiscalAdmissionPort={
 // The transaction already holds ordered shares on the product and SKU rows.
 load(tx:Prisma.TransactionClient,skuIds:readonly string[],feeMinor:number):Promise<CommercialFiscalAdmission>;
};

const unavailable=()=>new ServiceUnavailableException('Коммерческие фискальные настройки не подтверждены.');
const missing=()=>new ConflictException('Для товара не подтверждены актуальные фискальные параметры и маркировка. Обратитесь к администратору.');
const ref=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const vat=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=12;

/** Binds the exact server-approved IDs (not just equal VAT values) to the prepared intent.
 * No guess from a category, no default tax rate, no marked/unclassified merchandise.
 */
export function commercialFiscalRevision(admission:CommercialFiscalAdmission,skuIds:readonly string[],feeMinor:number){
 const ids=[...new Set(skuIds)].sort(),rows=admission.classifications;
 if(!ids.length||!Array.isArray(rows)||rows.length!==ids.length||
  !Number.isSafeInteger(feeMinor)||feeMinor<0||
  (feeMinor>0?!vat(admission.deliveryVatCode):admission.deliveryVatCode!==undefined))throw missing();
 const bySku=new Map(rows.map(row=>[row.skuId,row]));
 const binding=ids.map(id=>{
  const row=bySku.get(id);
  if(!row||row.marking!=='NOT_REQUIRED'||!vat(row.vatCode)||!ref(row.fiscalApprovalId)||!ref(row.markingApprovalId))throw missing();
  return [row.skuId,row.fiscalApprovalId,row.markingApprovalId,row.vatCode,row.marking];
 });
 return createHash('sha256').update('usd-market-fiscal-revisions-v1\0').update(JSON.stringify([binding,admission.deliveryVatCode??null])).digest('hex');
}

/** Default production port; explicit construction/injection only. No fallback to a fixture,
 * buyer fields, synthetic mode or test credentials. Real provider I/O is outside this port.
 */
export function createCommercialFiscalAdmissionPort():CommercialFiscalAdmissionPort{
 return {async load(tx,skuIds,feeMinor){
  if(!commercialAdmissionAllowed())throw unavailable();
  const configured=readLiveMerchantConfig();
  if(!configured)throw unavailable();
  const merchant:LiveMerchantPolicy={shopId:configured.shopId,fiscalProvider:configured.fiscalProvider,taxSystemCode:configured.taxSystemCode,
   policyVersion:configured.policyVersion,returnOrigin:configured.returnOrigin};
  // Conservative: once physical stock may bear statutory marks, aggregate commerce
  // cannot use even a later non-required approval until a per-unit lifecycle exists.
  await assertOrdinaryStockHasNoMarkedUnits(tx,skuIds);
  const classifications=await loadCommercialFiscalClassifications(tx,skuIds,merchant.policyVersion);
  const deliveryVatCode=feeMinor>0?readLiveDeliveryVatCode():null;
  if(feeMinor>0&&!vat(deliveryVatCode))throw unavailable();
  const admission={merchant,classifications,...(deliveryVatCode!==null?{deliveryVatCode}:{})};
  commercialFiscalRevision(admission,skuIds,feeMinor);
  return admission;
 }};
}
