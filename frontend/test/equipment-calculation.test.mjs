import test from 'node:test';
import assert from 'node:assert/strict';
import {equipmentCalculation,calculationGuideTopic} from '../src/audio-tools/equipment-calculation.ts';

test('equipment only suggests tools that apply, and guides open an existing topic',()=>{
 for(const category of ['SUBWOOFER','AUDIO_COMPONENT'])assert.equal(equipmentCalculation(category)?.kind,'impedance');
 for(const category of ['GENERATOR','BATTERY','AMPLIFIER'])assert.equal(equipmentCalculation(category)?.kind,'energy');
 for(const category of ['HEAD_UNIT','DSP','WIRING','ACCESSORY','toString','unknown'])assert.equal(equipmentCalculation(category),null);
 assert.equal(calculationGuideTopic.impedance,'COMPONENTS');
 assert.equal(calculationGuideTopic.energy,'INSTALLATION');
});
