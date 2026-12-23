import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

test('registration-day and later equipment are rendered separately, without presenting a technical draft as hardware', async () => {
 const base=path.dirname(fileURLToPath(import.meta.url)), dir=await mkdtemp(path.join(base,'.entry-equipment-'));
 try {
  const outfile=path.join(dir,'component.mjs');
  await build({entryPoints:[path.resolve(base,'../src/admin/ParticipationEquipmentHistory.tsx')],bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external'});
  const {ConfigurationSnapshot,entryEquipmentMissing}=await import(pathToFileURL(outfile).href);
  const render=snapshot=>renderToStaticMarkup(React.createElement(ConfigurationSnapshot,{snapshot}));
  const later={versionId:'v2',configurationName:'Вторая конфигурация',version:2,headUnits:[{brand:'Alpine',model:'Later'}]};
  for(const marker of [{additionalDescription:'USD_ON_SITE_DRAFT_PENDING',configurationName:'Технический черновик'},{entryEquipmentNotProvided:true}]){
   const snapshot={configurationPending:true,...marker,postStageCompletion:later};
   assert.equal(entryEquipmentMissing(snapshot),true);
   const html=render(snapshot);
   assert.match(html,/При регистрации оборудование не указано/);
   assert.doesNotMatch(html,/USD_ON_SITE_DRAFT_PENDING|Технический черновик/);
   assert.match(html,/Указано после регистрации[\s\S]+Alpine Later/);
  }
  const real={configurationPending:true,deferredEquipmentZones:['FRONT'],configurationName:'Система SPL',version:2,amplifiers:[{brand:'Entry',model:'Amp'}]};
  assert.equal(entryEquipmentMissing(real),false);
  assert.match(render(real),/Система SPL[\s\S]+Entry Amp/);
  assert.doesNotMatch(render({...real,postStageCompletion:{}}),/Указано после регистрации/);
  assert.match(render(null),/не сохранена в архивных данных/);
 } finally {await rm(dir,{recursive:true,force:true})}
});
