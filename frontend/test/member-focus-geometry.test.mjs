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

import {memberSoftKeyboardOpen} from '../src/participant/member-soft-keyboard.ts';
test('small hardware-keyboard viewports keep navigation; only a touch keyboard with real occlusion hides it',()=>{
 assert.equal(memberSoftKeyboardOpen(false,true,1000,640,1),false,'narrow hardware keyboard and devtools resizing');
 assert.equal(memberSoftKeyboardOpen(true,true,1000,1000,1),false,'iPhone hardware keyboard or focus alone');
 assert.equal(memberSoftKeyboardOpen(true,true,844,780,1),false,'Safari toolbar motion is not a keyboard');
 assert.equal(memberSoftKeyboardOpen(true,true,844,440,1.5),false,'pinch zoom is not a keyboard');
 assert.equal(memberSoftKeyboardOpen(true,true,844,550,1),true);
 assert.equal(memberSoftKeyboardOpen(true,false,844,550,1),false,'blur restores navigation');
});
