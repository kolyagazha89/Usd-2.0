import {parseLightIndustryMark,validMarkGtin,encryptMarkCode,decryptMarkCode,markingFacts,currentMarkingDecision} from './market-marking-policy';
// Unissued synthetic digits used only in validation fixtures; not an approved GTIN or externally usable marking.
const gtin='00000000000017',gs='\x1d';
const code='01'+gtin+'21'+'FIXTURE000001'+gs+'91'+'TEST'+gs+'92'+'x'.repeat(44);
test('exact GS1 structure and stable unit identity ignore only authorized symbology prefix, not changed data',()=>{
 expect(validMarkGtin(gtin)).toBe(true);
 expect(validMarkGtin('00000000000018')).toBe(false);
 expect(parseLightIndustryMark(code)).toEqual(parseLightIndustryMark(']d2'+code));
 expect(parseLightIndustryMark(code).identityHash).toBe(parseLightIndustryMark(code.slice(0,-1)+'y').identityHash);
 expect(parseLightIndustryMark(code).codeHash).not.toBe(parseLightIndustryMark(code.slice(0,-1)+'y').codeHash);
 for(const input of [gtin,'USD-TSHIRT-XL',code.replaceAll(gs,''),' '+code,code+'\n',code+'\r',code.replace(gtin,'00000000000018')])
  expect(()=>parseLightIndustryMark(input)).toThrow('полный код маркировки');
});
test('authenticated encryption does not expose raw code or allow swapping destination association',()=>{
 const key=Buffer.alloc(32,7),aad='warehouse-1/unit-1';
 const encrypted=encryptMarkCode(code,key,aad);
 expect(encrypted).not.toContain('FIXTURE');expect(encrypted).not.toBe(encryptMarkCode(code,key,aad));
 expect(decryptMarkCode(encrypted,key,aad)).toBe(code);
 expect(()=>decryptMarkCode(encrypted,key,'other/unit-1')).toThrow('защищённой сверки');
 expect(()=>decryptMarkCode(encrypted,Buffer.alloc(32,1),aad)).toThrow('защищённой сверки');
 expect(()=>encryptMarkCode(code,undefined,aad)).toThrow('не настроено');
});
test('classification is explicit and bound to the current SKU identity',()=>{
 const sku={id:'sku',code:'USD',variant:'M',color:'Black',size:'M',productId:'product',product:{title:'Merch',category:'CLOTHING'},markingApprovals:[]};
 expect(currentMarkingDecision(sku)).toBeNull();
 const approved={...sku,markingApprovals:[{id:'approval',decision:'NOT_REQUIRED',gtin:null,revision:1,factsHash:markingFacts(sku)}]};
 expect(currentMarkingDecision(approved)?.decision).toBe('NOT_REQUIRED');
 expect(currentMarkingDecision({...approved,size:'L'})).toBeNull();
 expect(currentMarkingDecision({...approved,product:{...sku.product,title:'Changed'}})).toBeNull();
});
