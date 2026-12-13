import {canSimulateShipment,shipmentTransition,syntheticTracking} from './market-shipment-policy';

describe('Market synthetic courier',()=>{
 it('starts on a fixed paid courier plan only, never on a pickup or sport record',()=>{
  expect(canSimulateShipment('TEST_PAID','COURIER','point','point','DEMO_CITY')).toBe(true);
  expect(canSimulateShipment('TEST_PAID','COURIER','point','point','DEMO_REGION')).toBe(true);
  for(const [state,method,point,destination] of [['HELD','COURIER','point','DEMO_CITY'],['TEST_PAID','EVENT','point','DEMO_CITY'],['TEST_PAID','COURIER','other','DEMO_CITY'],['TEST_PAID','COURIER','point','Actual address']]){
   expect(canSimulateShipment(state,method,'point',point,destination)).toBe(false);
  }
 });
 it('books stock only on dispatch; received units can be returned only after delivery',()=>{
  expect(shipmentTransition(null,'PACK')).toEqual({next:'PACKED',removeStock:false,allowReturn:false});
  expect(shipmentTransition('PACKED','SEND')).toEqual({next:'SENT',removeStock:true,allowReturn:false});
  expect(shipmentTransition('SENT','DELIVER')).toEqual({next:'DELIVERED',removeStock:false,allowReturn:true});
  expect(()=>shipmentTransition(null,'SEND')).toThrow('статус');
  expect(()=>shipmentTransition('SENT','SEND')).toThrow('статус');
  expect(()=>shipmentTransition('DELIVERED','PACK')).toThrow('статус');
 });
 it('produces a plainly synthetic tracking number, not a provider string',()=>{
  expect(syntheticTracking('4bae-a791-4a0f')).toMatch(/^USD-TST-[A-Z0-9]{12}$/);
  expect(syntheticTracking('0001')).not.toBe(syntheticTracking('0002'));
 });
});
