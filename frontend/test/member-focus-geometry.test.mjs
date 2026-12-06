import test from 'node:test';
import assert from 'node:assert/strict';
import {memberFocusScrollDelta} from '../src/participant/member-focus-geometry.ts';
test('focus correction reserves both cabinet bars and centers covered fields',()=>{
 assert.equal(memberFocusScrollDelta({top:967,bottom:1015},{top:0,bottom:1000},72,920),495);
 assert.equal(memberFocusScrollDelta({top:200,bottom:248},{top:0,bottom:1000},72,920),0);
 assert.equal(memberFocusScrollDelta({top:30,bottom:78},{top:0,bottom:1000},72,920),-442);
});
test('keyboard viewport offsets and short viewports use only available space',()=>{
 assert.equal(memberFocusScrollDelta({top:530,bottom:578},{top:200,bottom:600},72,920),0);
 assert.equal(memberFocusScrollDelta({top:590,bottom:638},{top:200,bottom:600},72,920),214);
 assert.equal(memberFocusScrollDelta({top:0,bottom:50},{top:0,bottom:100},72,20),0);
});
