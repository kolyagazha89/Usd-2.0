import {batchReference,supplierLabel} from './market-receiving-policy';
test('receiving keeps stable supplier and exact batch identity with a valid receipt date',()=>{
 const now=Date.parse('2026-12-13T21:00:00Z');
 expect(supplierLabel('  Тест   Поставка  ')).toEqual({name:'Тест Поставка',nameKey:'тест поставка'});
 expect(batchReference(' test-42/a ','2026-12-13',now)).toEqual({batchCode:'TEST-42/A',receivedOn:'2026-12-13'});
 expect(()=>batchReference('test','2026-02-31',now)).toThrow();
 expect(()=>batchReference('test','2026-12-14',now)).toThrow();
});
