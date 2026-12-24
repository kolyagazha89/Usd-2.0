import test from 'node:test';
import assert from 'node:assert/strict';
import {audioKey,orderedToolValues,readAudioSnapshot,savedToolLink,savedToolPath} from '../src/audio-tools/audio-tool-model.ts';
import {accountLanding} from '../src/navigation/accountAccess.ts';
import {routeScrollKey} from '../src/navigation/route-scroll-model.ts';

test('a saved calculation restores the actual values for all four tools without filling gaps with defaults',()=>{
 const energy=readAudioSnapshot('energy',{outputWatts:1000,voltage:12.5,efficiencyPct:80,runHours:0});
 assert.deepEqual(energy.values,{outputWatts:'1000',voltage:'12,5',efficiencyPct:'80',runHours:'0'});
 assert.equal(readAudioSnapshot('energy',{outputWatts:1000,voltage:12.5,efficiencyPct:80}),null);
 const volume={widthCm:50,heightCm:40,depthCm:30,panelMm:18,driverLitres:1e-8,portLitres:0,bracingLitres:0};
 assert.equal(readAudioSnapshot('box-volume',volume).values.driverLitres,'0,00000001');
 assert.equal(readAudioSnapshot('box-volume',{...volume,driverLitres:1e-100}),null);
 assert.equal(readAudioSnapshot('port',{netLitres:56,diameterCm:10,frequencyHz:38.5}).values.frequencyHz,'38,5');
 const impedance=readAudioSnapshot('impedance',{wiring:'parallel',groups:[
  {wiring:'series',coils:[2,4.2]},{wiring:'parallel',coils:[8,8,2]},
 ]});
 assert.equal(impedance.wiring,'parallel');
 assert.deepEqual(impedance.groups,[{wiring:'series',coils:['2','4,2']},{wiring:'parallel',coils:['8','8','2']}]);
 assert.equal(readAudioSnapshot('impedance',{wiring:'parallel',groups:[{wiring:'parallel',coils:[]}]}),null);
 assert.deepEqual(orderedToolValues('energy',null),[]);
 assert.deepEqual(orderedToolValues('energy',{currentAmps:'unknown'}),[]);
});

test('the login return and scroll identities preserve the saved id and vehicle, including older links',()=>{
 const user={role:'PARTICIPANT'};
 const exact=savedToolLink('energy','a','calculation-id');
 assert.equal(accountLanding(user,exact),exact);
 assert.equal(accountLanding(user,'/tools?tool=energy&car=a'),'/tools?tool=energy&car=a');
 assert.equal(accountLanding(user,'/tools?tool=energy&calculation=calculation-id'),'/participant');
 assert.equal(accountLanding(user,'/tools?tool=energy&car=a&calculation=../private'),'/participant');
 assert.equal(audioKey('../private'),undefined);
 assert.equal(savedToolPath('a','calculation-id'),'/audio-tools/cars/a/saved/calculation-id');
 assert.notEqual(routeScrollKey(exact),routeScrollKey(savedToolLink('energy','b','calculation-id')));
 assert.notEqual(routeScrollKey(exact),routeScrollKey(savedToolLink('energy','a','another-calculation')));
});

test('secondary result rows stay in place across a fresh calculation and a JSONB reload',()=>{
 const client={inputWatts:1250,currentAmps:100,energyWh:625,chargeAh:50};
 const saved={chargeAh:50,energyWh:625,inputWatts:1250,currentAmps:100};
 assert.deepEqual(orderedToolValues('energy',saved),orderedToolValues('energy',client));
 assert.equal(orderedToolValues('energy',saved)[0].key,'currentAmps');
});
