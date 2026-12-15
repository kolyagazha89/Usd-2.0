import test from 'node:test';
import assert from 'node:assert/strict';
import {clampMobileDockScroll} from '../src/navigation/useCompactMobileDock.ts';

test('iOS rubber-band does not generate a false reversal at either edge',()=>{
 const position=y=>clampMobileDockScroll(y,1700,800);
 assert.deepEqual([900,928,920,900].map(position),[900,900,900,900]);
 assert.deepEqual([0,-19,-8,0].map(position),[0,0,0,0]);
 assert.deepEqual([900,880,820].map(position),[900,880,820]);
 assert.equal(clampMobileDockScroll(10,700,800),0);
});
