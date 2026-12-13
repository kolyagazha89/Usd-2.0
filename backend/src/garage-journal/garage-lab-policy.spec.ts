import {labMeasurement,laboratorySource} from './garage-lab-policy';

test('Lab checks a complete saved reading, never promotes arbitrary values from the request',()=>{
 expect(labMeasurement({unit:'DB',value:150,frequency:42,device:'Synthetic meter',conditions:'Same enclosure'},
  'Система · версия 3')).toMatchObject({reading:{value:150,unit:'DB'},systemLabel:'Система · версия 3'});
 expect(()=>labMeasurement({unit:'DB',value:150,frequency:null,device:'Synthetic meter',conditions:'Same enclosure'},'v1')).toThrow();
 expect(()=>labMeasurement({unit:'MPS',value:20,device:'Synthetic meter',conditions:''},'v1')).toThrow();
});
test('Lab keeps ordinary HTTPS evidence links and refuses embedded credentials, local paths and active markup',()=>{
 expect(laboratorySource('https://example.invalid/evidence')).toBe('https://example.invalid/evidence');
 for(const url of ['javascript:evil','http://example.invalid','/file','https://user:pass@example.invalid','https://localhost/a','https://10.2.3.4/a']){
  expect(()=>laboratorySource(url)).toThrow();
 }
});
