import {canDispatch,transferClose} from './market-transfer-policy';
test('sending stock does not take inventory already held for orders',()=>{
 expect(canDispatch({onHand:5,reserved:3},2)).toBe(true);
 expect(canDispatch({onHand:5,reserved:3},3)).toBe(false);
 expect(canDispatch({onHand:5,reserved:3},0)).toBe(false);
});
test('receive and return route transit stock to different points',()=>{
 expect(transferClose('IN_TRANSIT','RECEIVE','source','destination')).toEqual({kind:'TRANSFER_IN',state:'RECEIVED',warehouseId:'destination'});
 expect(transferClose('IN_TRANSIT','RETURN','source','destination')).toEqual({kind:'TRANSFER_RETURN',state:'RETURNED',warehouseId:'source'});
 expect(()=>transferClose('RECEIVED','RETURN','source','destination')).toThrow();
});
