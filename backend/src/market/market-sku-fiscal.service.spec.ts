import {ConflictException} from '@nestjs/common';
import {markingFacts} from './market-marking-policy';
import {approvedFiscalClassifications} from './market-sku-fiscal.service';
const base={id:'shirt',code:'USD-001',variant:'Чёрный · M',color:'Чёрный',size:'M',productId:'product',product:{title:'Футболка USD',category:'CLOTHING'}};
const factsHash=markingFacts(base as any);
const sku={...base,markingApprovals:[{id:'approval',decision:'NOT_REQUIRED',gtin:null,factsHash,revision:1}],fiscalApprovals:[{id:'fiscal',policyVersion:'approved-2026',vatCode:11,markingApprovalId:'approval',factsHash,revision:1}]};
test('loads only current documentary SKU fiscal approval bound to merchant policy version and marking decision',()=>{
 expect(approvedFiscalClassifications(['shirt'],[sku] as any,'approved-2026')).toEqual([{skuId:'shirt',vatCode:11,marking:'NOT_REQUIRED',fiscalApprovalId:'fiscal',markingApprovalId:'approval'}]);
 for(const row of [{...sku,size:'L'},{...sku,fiscalApprovals:[]},{...sku,fiscalApprovals:[{...sku.fiscalApprovals[0],policyVersion:'older'}]},
 {...sku,markingApprovals:[{...sku.markingApprovals[0],id:'new-revision'}]},{...sku,fiscalApprovals:[{...sku.fiscalApprovals[0],vatCode:0}]}]){
  expect(()=>approvedFiscalClassifications(['shirt'],[row] as any,'approved-2026')).toThrow(ConflictException);
 }
 expect(()=>approvedFiscalClassifications(['shirt','other'],[sku] as any,'approved-2026')).toThrow(ConflictException);
});
test('required marking is not silently converted to non-marked fiscal classification',()=>{
 const required={...sku,markingApprovals:[{...sku.markingApprovals[0],decision:'REQUIRED',gtin:'fixture'}]};
 expect(approvedFiscalClassifications(['shirt'],[required] as any,'approved-2026')).toEqual([{skuId:'shirt',vatCode:11,marking:'REQUIRED',fiscalApprovalId:'fiscal',markingApprovalId:'approval'}]);
});
