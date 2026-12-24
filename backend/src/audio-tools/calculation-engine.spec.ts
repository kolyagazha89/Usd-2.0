import {BadRequestException} from '@nestjs/common';
import {calculateAudioTool} from './calculation-engine';

test('combines coils within each speaker and then combines speaker groups',()=>{
 const result=calculateAudioTool('impedance',{wiring:'parallel',groups:[
  {wiring:'series',coils:[2,2]},{wiring:'series',coils:[4]},
 ]});
 expect(result.values).toEqual({ohms:2,groupOhms:[4,4]});
 expect(result.assumption).toBe('nominal-load');
});

test('rejects short-circuits, empty groups and unrecognized topology',()=>{
 for(const data of [
  {wiring:'series',groups:[]},{wiring:'parallel',groups:[{wiring:'series',coils:[0]}]},
  {wiring:'invalid',groups:[{wiring:'parallel',coils:[4]}]},
 ])expect(()=>calculateAudioTool('impedance',data)).toThrow(BadRequestException);
});

test('accounts for two walls per dimension and explicit displacements',()=>{
 const result=calculateAudioTool('box-volume',{widthCm:50,heightCm:40,depthCm:30,panelMm:10,
  driverLitres:2,portLitres:3,bracingLitres:1});
 expect(result.values).toEqual({widthInsideCm:48,heightInsideCm:38,depthInsideCm:28,grossLitres:51.072,displacedLitres:6,netLitres:45.072});
 expect(()=>calculateAudioTool('box-volume',{widthCm:50,heightCm:40,depthCm:1,panelMm:10})).toThrow(BadRequestException);
 expect(()=>calculateAudioTool('box-volume',{widthCm:50,heightCm:40,depthCm:30,panelMm:10,driverLitres:52})).toThrow(BadRequestException);
});

test('uses net volume, f and area with a round port end correction',()=>{
 const result=calculateAudioTool('port',{netLitres:70,diameterCm:10,frequencyHz:35});
 expect(result.values.physicalLengthCm).toBeCloseTo(20,0);
 expect(result.values.endCorrectionCm).toBe(7.3);
 expect(result.values.portAreaCm2).toBeCloseTo(78.54,2);
 expect(result.assumption).toBe('one-flanged-round-port');
 expect(()=>calculateAudioTool('port',{netLitres:500,diameterCm:5,frequencyHz:150})).toThrow(BadRequestException);
});

test('locates real DC input to a rated output/efficiency rather than treating amplifier output as supply current',()=>{
 const result=calculateAudioTool('energy',{outputWatts:1000,voltage:12.5,efficiencyPct:80,runHours:0.5});
 expect(result.values).toEqual({inputWatts:1250,currentAmps:100,energyWh:625,chargeAh:50});
 expect(()=>calculateAudioTool('energy',{outputWatts:1000,voltage:12.5,efficiencyPct:101,runHours:1})).toThrow(BadRequestException);
 expect(()=>calculateAudioTool('energy',{outputWatts:'1000',voltage:12.5,efficiencyPct:80,runHours:1})).toThrow(BadRequestException);
});
