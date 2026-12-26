import {ValidationPipe} from '@nestjs/common';
import {markingFacts} from './market-marking-policy';
import {classificationView} from './market-admin-classification.service';
import {AdminMarkingApprovalDto,AdminSkuFiscalApprovalDto} from './market-admin-classification.controller';

const base={id:'fixture-sku',code:'FIXTURE152',variant:'S',color:'Чёрный',size:'S',productId:'example',
 product:{title:'Fixture',category:'CLOTHING' as const}};
const facts=markingFacts(base),createdAt=new Date('2026-12-26T06:00:00Z');
const approval={id:'appr-0',revision:1,decision:'NOT_REQUIRED',tnVed:'6912000000',okpd2:null,gtin:null,evidenceRef:'УПД № 25',createdAt,factsHash:facts};
const fiscal={id:'fisc-0',revision:1,vatCode:1,policyVersion:'approved-v1',markingApprovalId:approval.id,evidenceRef:'Учётная политика № 8',createdAt,factsHash:facts};
const read={...base,markingApprovals:[approval],fiscalApprovals:[fiscal]};
const active='approved-v1';

test('private classification UI differentiates missing docs, unavailable policy and sale still disabled',()=>{
 expect(classificationView({...base,markingApprovals:[],fiscalApprovals:[]},null,false)).toMatchObject({
  policyAvailable:false,marking:{state:'MISSING',latest:null},fiscal:{state:'POLICY_UNAVAILABLE',latest:null},commercialState:'DOCUMENTS_MISSING'});
 expect(classificationView(read,active,false)).toMatchObject({skuId:base.id,policyAvailable:true,marking:{state:'NOT_REQUIRED'},
  fiscal:{state:'APPROVED'},commercialState:'DOCUMENTS_READY'});
 expect(classificationView({...read,markingApprovals:[{...approval,decision:'REQUIRED',gtin:'00000000000017'}]},active,true)).toMatchObject({
  marking:{state:'REQUIRED'},fiscal:{state:'APPROVED'},commercialState:'MARKED_SALE_UNAVAILABLE'});
 const view=JSON.stringify(classificationView(read,active,false));
 expect(view).not.toContain('policyVersion');expect(view).not.toContain(facts);
});
test('changed SKU facts, different classifications and revised merchant policy invalidate fiscal readiness',()=>{
 expect(classificationView({...read,variant:'XL'},active,false)).toMatchObject({marking:{state:'STALE'},fiscal:{state:'STALE'},commercialState:'DOCUMENTS_MISSING'});
 expect(classificationView({...read,markingApprovals:[{...approval,id:'new-id'}]},active,false)).toMatchObject({fiscal:{state:'STALE'},commercialState:'DOCUMENTS_MISSING'});
 expect(classificationView(read,'remote-policy-rotated',false)).toMatchObject({fiscal:{state:'STALE'},commercialState:'DOCUMENTS_MISSING'});
});
test('cannot post unexpected policy/client account fields, null optionals or coercible numeric strings',async()=>{
 const pipe=new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true});
 const requestKey='a1b23456-000f-4000-9000-abcdef012345';
 const yes={requestKey,expectedRevision:0,expectedMarkingApprovalId:'appr-0',vatCode:1,evidenceRef:'POL-1'};
 for(const v of [{...yes,policyVersion:'another'},{...yes,skuId:'other'},{...yes,vatCode:'1'},{...yes,expectedRevision:'0'},{...yes,vatCode:13}])
  await expect(pipe.transform(v,{type:'body',metatype:AdminSkuFiscalApprovalDto})).rejects.toMatchObject({status:400});
 expect(await pipe.transform(yes,{type:'body',metatype:AdminSkuFiscalApprovalDto})).toBeInstanceOf(AdminSkuFiscalApprovalDto);
 const mark={requestKey,expectedRevision:0,decision:'REQUIRED',tnVed:'6109100000',gtin:'00000000000017',evidenceRef:'УПД 1'};
 expect(await pipe.transform(mark,{type:'body',metatype:AdminMarkingApprovalDto})).toBeInstanceOf(AdminMarkingApprovalDto);
 for(const v of [{...mark,okpd2:null},{...mark,tnVed:null},{...mark,gtin:null},{...mark,decision:'UNKNOWN'},{...mark,evidenceRef:'before\nafter'}])
  await expect(pipe.transform(v,{type:'body',metatype:AdminMarkingApprovalDto})).rejects.toMatchObject({status:400});
});
