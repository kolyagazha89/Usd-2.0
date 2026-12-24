import test from 'node:test';
import assert from 'node:assert/strict';
import {countJournalCharacters,journalLengthError,journalContentError} from '../src/garage-journal/journal-editing.ts';

test('journal counts the serialized blocks, including the final URL and image description',()=>{
 const link='https://example.test/звук',url=new URL(link).href;
 assert.equal(countJournalCharacters([
  {kind:'paragraph',text:'  Привет\r\nмир  '},{kind:'list',items:[' один ','','два']},
  {kind:'link',text:' адрес ',href:link},{kind:'image',assetId:'photo',alt:' фото ',caption:' авто '},
 ]),'Привет\nмир'.length+'один два'.length+'адрес'.length+url.length+'фотоавто'.length);
});

test('12,000 signs allowed, 12,001 is diagnosed without truncating the draft',()=>{
 const blocks=Array.from({length:6},()=>({kind:'paragraph',text:'Я'.repeat(2000)}));
 assert.equal(journalLengthError(blocks),'');
 blocks[5].text+='Я';
 assert.match(journalContentError(blocks),/12 000 знаков/);
 assert.equal(blocks[5].text.length,2001);
});
