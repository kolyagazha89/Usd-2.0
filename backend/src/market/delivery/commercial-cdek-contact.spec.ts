import { commercialCdekContact, commercialCdekContract } from './commercial-cdek-contact';

describe('commercial CDEK identity and contract', () => {
 it('requires an exact buyer recipient; rejects control text, unsupported phones and surplus fields',()=>{
  expect(commercialCdekContact({name:'  Иван Иванов ',phone:'+7 (999) 100-20-30'})).toEqual({name:'Иван Иванов',phone:'+79991002030'});
  for(const input of [null,{name:'Иван',phone:'+79991002030',merchantId:'x'},{name:'<b>Иван',phone:'+79991002030'},
   {name:'Иван',phone:'8 999 100 20 30'},{name:'Иван',phone:'+7999\n1002030'},{name:'123',phone:'+79991002030'}]){
   expect(()=>commercialCdekContact(input)).toThrow('Проверьте');
  }
 });
 it('never assumes a packing divisor, seller contact or contract approval',()=>{
  const ready={USD_CDEK_LIVE_CONTRACT_REVISION:'ru-202612',USD_CDEK_LIVE_SENDER_NAME:'USD Москва',
   USD_CDEK_LIVE_SENDER_PHONE:'+79991002030',USD_CDEK_LIVE_DIVISOR_CM3_PER_KG:'5000',
   USD_CDEK_LIVE_MAX_CHARGEABLE_GRAMS:'30000'};
  expect(commercialCdekContract(ready)).toMatchObject({revision:'ru-202612',divisorCm3PerKg:5000,maxChargeableGrams:30000});
  expect(commercialCdekContract({...ready,USD_CDEK_LIVE_CONTRACT_REVISION:''})).toBeNull();
  expect(commercialCdekContract({...ready,USD_CDEK_LIVE_DIVISOR_CM3_PER_KG:'banana'})).toBeNull();
 });
});
