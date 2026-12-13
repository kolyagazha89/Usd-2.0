import {marketVariantCsv,parseMarketVariantCsv,planVariantCsv} from './market-variant-csv';

const h='SKU;Вариант;Штрихкод;Цена_коп;Активен\r\n';
describe('Market variant CSV',()=>{
 it('parses quoted CSV, frees neither stock nor account data, and preserves exact minor amounts',()=>{
  expect(parseMarketVariantCsv('\ufeff'+h+'USD-M;"Чёрный; размер ""M""";4006381333931;149999;1\r\n'))
   .toEqual([{code:'USD-M',variant:'Чёрный; размер "M"',barcode:'4006381333931',priceMinor:149999,isActive:true}]);
  expect(()=>parseMarketVariantCsv(h+'USD-M;One;;1499.99;1')).toThrow('цен');
  expect(()=>parseMarketVariantCsv(h+'USD-M;One;;10000;1\r\nUSD-M;Two;;10000;1')).toThrow('повтор');
  expect(()=>parseMarketVariantCsv(h+'USD-M;"Незакрытая;форма;;10000;1')).toThrow('кавыч');
 });
 it('rejects rows owned by another product rather than reassigning them',()=>{
  const rows=parseMarketVariantCsv(h+'NEW-M;New;4006381333931;10000;1\r\nOWN-M;Own;;10000;1');
  const existing=[{id:'one',productId:'another',code:'EXIST-M',barcode:'4006381333931',variant:'Old',priceMinor:10000,isActive:true},
   {id:'two',productId:'ours',code:'OWN-M',barcode:null,variant:'Old own',priceMinor:10000,isActive:true}];
  const result=planVariantCsv('ours',rows,existing);
  expect(result.map(item=>item.action)).toEqual(['conflict','update']);
  expect(result[0].reason).toContain('штрихкод');
 });
 it('exports safe spreadsheet text and exact columns',()=>{
  const csv=marketVariantCsv([{code:'ONE',barcode:null,variant:'=not a formula',priceMinor:10000,isActive:false}]);
  expect(csv).toContain(h);
  expect(csv).toContain("'=not a formula");
  expect(parseMarketVariantCsv(csv)[0]).toMatchObject({code:'ONE',priceMinor:10000,isActive:false});
 });
});
