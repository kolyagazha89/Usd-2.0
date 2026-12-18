import test from 'node:test';
import assert from 'node:assert/strict';
import {editListOnKey} from '../src/garage-journal/journal-editing.ts';

test('Enter splits a list line at the caret and keeps the remaining items',()=>{
 assert.deepEqual(editListOnKey(['Питание / масса','Корпус'],0,7,10,'Enter',0),{
  blocks:[{kind:'list',items:['Питание','масса','Корпус']}],rowOffset:0,item:1,caret:0,
 });
});

test('Enter on an empty list item exits to a paragraph without dropping the remaining list',()=>{
 assert.deepEqual(editListOnKey(['Питание','','Корпус'],1,0,0,'Enter',2),{
  blocks:[{kind:'list',items:['Питание']},{kind:'paragraph',text:''},{kind:'list',items:['Корпус']}],
  rowOffset:1,caret:0,
 });
 assert.equal(editListOnKey(['Питание','','Корпус'],1,0,0,'Enter',0),null);
 assert.deepEqual(editListOnKey([''],0,0,0,'Enter',0),{blocks:[{kind:'paragraph',text:''}],rowOffset:0,caret:0});
});

test('Backspace on a blank list item returns to the previous item; non-empty text stays native',()=>{
 assert.deepEqual(editListOnKey(['Питание',''],1,0,0,'Backspace',0),{
  blocks:[{kind:'list',items:['Питание']}],rowOffset:0,item:0,caret:7,
 });
 assert.deepEqual(editListOnKey(['','Корпус'],0,0,0,'Backspace',0),{
  blocks:[{kind:'list',items:['Корпус']}],rowOffset:0,item:0,caret:0,
 });
 assert.deepEqual(editListOnKey([''],0,0,0,'Backspace',0),{blocks:[{kind:'paragraph',text:''}],rowOffset:0,caret:0});
 assert.equal(editListOnKey(['Питание','Масса'],1,0,0,'Backspace',0),null);
 assert.equal(editListOnKey(['x',...Array(11).fill('y')],0,1,1,'Enter',2),null);
});
