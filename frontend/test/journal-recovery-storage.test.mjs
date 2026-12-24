import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const storage=()=>{
 const items=new Map();
 return {
  get length(){return items.size},
  key:index=>[...items.keys()][index]??null,
  setItem:(key,value)=>items.set(key,value),
  getItem:key=>items.get(key)??null,
  removeItem:key=>items.delete(key),
 };
};

test('separate tab copies on a trusted device never overwrite or clear each other',async t=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window');
 t.after(()=>previous?Object.defineProperty(globalThis,'window',previous):delete globalThis.window);
 const bundle=await build({entryPoints:[fileURLToPath(new URL('../src/garage-journal/journal-recovery.ts',import.meta.url))],
  bundle:true,format:'esm',platform:'node',write:false});
 const {journalRecoveryKey,readJournalRecovery,writeJournalRecovery,clearJournalRecovery}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
 const localStorage=storage(),left=storage(),right=storage();
 const scope=journalRecoveryKey('owner','car');
 const tab=(sessionStorage)=>{globalThis.window={localStorage,sessionStorage}};
 const snapshot={requestKey:'same-server-request',article:{id:'article',version:2},blocks:[],reselectPhotos:false,savedAt:Date.now()};
 tab(left);
 assert.equal(writeJournalRecovery(scope,{...snapshot,recoveryId:'left',title:'Текст A'},true),true);
 tab(right);
 assert.equal(readJournalRecovery(scope).snapshot.title,'Текст A');
 assert.equal(writeJournalRecovery(scope,{...snapshot,recoveryId:'right',title:'Текст B',savedAt:snapshot.savedAt+1},true),true);
 assert.equal(localStorage.length,2);
 assert.equal(readJournalRecovery(scope).snapshot.title,'Текст B');
 assert.equal(readJournalRecovery(journalRecoveryKey('another-owner','car')),null);
 clearJournalRecovery(scope,'right');
 assert.equal(readJournalRecovery(scope).snapshot.title,'Текст A');
 tab(left);
 assert.equal(left.length,1);
 assert.equal(readJournalRecovery(scope).snapshot.title,'Текст A');
 // An invalid-to-publish but editable manuscript still survives F5.
 const longBlocks=Array.from({length:31},()=>({kind:'paragraph',text:'"'.repeat(2500)}));
 assert.equal(writeJournalRecovery(scope,{...snapshot,recoveryId:'left',title:'Длинный черновик',blocks:longBlocks},true),true);
 assert.deepEqual(readJournalRecovery(scope).snapshot.blocks,longBlocks);
 const tooLarge=Array.from({length:40},()=>({kind:'paragraph',text:'"'.repeat(12_000)}));
 assert.equal(writeJournalRecovery(scope,{...snapshot,recoveryId:'left',title:'Нет места',blocks:tooLarge},true),false);
 assert.equal(readJournalRecovery(scope).snapshot.title,'Длинный черновик');
});
