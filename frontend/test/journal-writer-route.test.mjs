import test from 'node:test';
import assert from 'node:assert/strict';
import {journalWriterPath,parseJournalWriter,journalWriterReturn} from '../src/garage-journal/journal-writer-route.ts';

test('writer deep links are distinct from public stories and require one valid car/entry identifier',()=>{
 const path=journalWriterPath('car-1','story_2','stage-3');
 assert.equal(path,'/participant/journal/write?carId=car-1&entryId=story_2&stageId=stage-3');
 assert.deepEqual(parseJournalWriter(path),{carId:'car-1',entryId:'story_2',stageId:'stage-3',valid:true});
 assert.equal(parseJournalWriter('/cars/car-1?journal=story_2'),null);
 for(const suffix of ['', '?carId=', '?carId=car-1&carId=another','?carId=%2Fcar-1','?carId=car-1&entryId=', '?carId=car-1&entryId=foo%5Cbar'])
  assert.equal(parseJournalWriter('/participant/journal/write'+suffix)?.valid,false);
});

test('writer Back returns to the same garage tab; direct links never navigate to an unrelated history entry',()=>{
 const path=journalWriterPath('car-1','story_2','stage-3');
 const fallback='/participant/car?carId=car-1&stageId=stage-3&section=journal',source=fallback+'&journalPage=2';
 assert.deepEqual(journalWriterReturn(path,source),{target:source,useHistory:true});
 for(const other of [undefined,'https://example.invalid/participant/car?carId=car-1&section=journal',
   '/participant/car?carId=other&stageId=stage-3&section=journal',fallback+'&carId=another',fallback+'&journalPage=500',
   fallback+'&next=https://example.invalid',fallback.replace('stage-3','stage-4')])
  assert.deepEqual(journalWriterReturn(path,other),{target:fallback,useHistory:false});
 assert.deepEqual(journalWriterReturn('/participant/journal/write?carId=bad%2Fid'),{target:'/participant?tab=cars',useHistory:false});
});
