import test from 'node:test';
import assert from 'node:assert/strict';
import {stageActionLinks} from '../src/public/stage-action-links.ts';
const input={stageId:'s/п',phase:'upcoming',canRegister:true,stream:null,published:false};
const labels=overrides=>stageActionLinks({...input,...overrides}).map(a=>a.label);
const reg='Зарегистрироваться на этап',watch='Смотреть трансляцию',results='Результаты этапа';
test('registration, broadcast and protocol have one contextual priority without hiding alternatives',()=>{
 assert.deepEqual(labels({}),[reg]);
 assert.deepEqual(labels({phase:'live',published:true,stream:'https://example.test/stream'}),[watch,results,reg]);
 assert.deepEqual(labels({phase:'live',published:true}),[results,reg]);
 assert.deepEqual(labels({phase:'published',published:true}),[results,reg]);
 assert.deepEqual(labels({phase:'completed',published:true}),[results]);
 assert.deepEqual(labels({phase:'completed'}),[]);
 assert.deepEqual(labels({phase:'waiting',canRegister:false}),[]);
 assert.deepEqual(labels({phase:'upcoming',stream:'https://example.test/stream'}),[reg]);
});
test('stage identity and query context survive navigation',()=>{
 const [enter,protocol]=stageActionLinks({...input,published:true});
 assert.equal(new URL(enter.to,'https://usd.test').searchParams.get('next'),'/participant/register?stageId='+encodeURIComponent(input.stageId));
 assert.equal(new URL(protocol.to,'https://usd.test').searchParams.get('stageId'),input.stageId);
});
