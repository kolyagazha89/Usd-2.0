import {returnCredit,returnTransition} from './market-return-policy';
test('only issued unclaimed quantities and the frozen goods price determine synthetic return credit',()=>{
 expect(returnCredit(4,2,2,170000)).toBe(340000);
 expect(()=>returnCredit(4,2,3,170000)).toThrow();
 expect(()=>returnCredit(0,0,1,170000)).toThrow();
 expect(()=>returnCredit(30,0,26,170000)).toThrow();
 expect(()=>returnCredit(4,2,2,0)).toThrow();
});
test('quarantine comes before refund or restock; a rejected or simulated-refunded case is terminal',()=>{
 expect(returnTransition('REQUESTED','RECEIVE')).toEqual({state:'QUARANTINED',disposition:null,onHandDelta:0,movement:'QUARANTINE'});
 expect(returnTransition('QUARANTINED','RESTOCK')).toMatchObject({state:'TEST_REFUNDED',onHandDelta:1,movement:'RETURN_RESTOCK'});
 expect(returnTransition('QUARANTINED','SCRAP')).toMatchObject({state:'TEST_REFUNDED',onHandDelta:0,movement:'RETURN_SCRAP'});
 expect(()=>returnTransition('REQUESTED','RESTOCK')).toThrow();
 expect(()=>returnTransition('TEST_REFUNDED','RESTOCK')).toThrow();
 expect(()=>returnTransition('REJECTED','RECEIVE')).toThrow();
});
