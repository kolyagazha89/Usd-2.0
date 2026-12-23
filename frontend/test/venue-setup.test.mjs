import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {trustedVenueKey,validateVenueDownload,validateVenueStaffExport,venueExportOptions} from '../src/admin/venue-setup-model.ts';
const now=Date.now();
const setup={signing:{ready:true,publicKeyPem:'-----BEGIN PUBLIC KEY-----\nexample\n-----END PUBLIC KEY-----',fingerprint:'a'.repeat(64)},centralSyncReady:false,fieldAcceptanceComplete:false};
const data={snapshot:{stageId:'selected',generatedAt:new Date(now).toISOString(),expiresAt:new Date(now+10000).toISOString(),syncAuthorization:{token:'A'.repeat(43),expiresAt:new Date(now+3600000).toISOString()}},integrity:{algorithm:'Ed25519',signature:'b'.repeat(86),sha256:'c'.repeat(64),publicKeyFingerprint:setup.signing.fingerprint}};
test('stage download validates independently loaded trust identity and freshness',()=>{
 const result=validateVenueDownload(data,'selected',setup,now);
 assert.deepEqual(JSON.parse(result.text),data);
 assert.throws(()=>trustedVenueKey({...setup,signing:{...setup.signing,ready:false}}),/не настроен/);
});
test('refuses a different stage, expired file, changed signing key and wrong algorithm',()=>{
 for(const changed of [null,{},
  {...data,snapshot:{...data.snapshot,stageId:'other'}},
  {...data,snapshot:{...data.snapshot,expiresAt:new Date(now-1).toISOString()}},
  {...data,snapshot:{...data.snapshot,expiresAt:new Date(now+73*3600000).toISOString()}},
  {...data,integrity:{...data.integrity,publicKeyFingerprint:'d'.repeat(64)}},
  {...data,integrity:{...data.integrity,algorithm:'none'}},
  {...data,snapshot:{...data.snapshot,syncAuthorization:undefined}},
  {...data,snapshot:{...data.snapshot,syncAuthorization:{token:'invalid',expiresAt:new Date(now+3600000).toISOString()}}},
 ])assert.throws(()=>validateVenueDownload(changed,'selected',setup,now),/не прошёл/);
});

test('real event download includes signed ENCRYPTED roster and separate 256-bit key',()=>{
 const envelope={format:1,algorithm:'AES-256-GCM',nonce:'A'.repeat(16),
  tag:'B'.repeat(22),ciphertext:'C'.repeat(130)};
 const packageData={...data,snapshot:{...data.snapshot,staffAccess:envelope}};
 const response={signed:packageData,staffKey:'D'.repeat(43),staffCount:3};
 const result=validateVenueStaffExport(response,'selected',setup,now);
 assert.deepEqual(JSON.parse(result.text),packageData);
 assert.equal(result.staffKey,response.staffKey);
 assert.equal(result.staffCount,3);
 assert.ok(!result.text.includes(result.staffKey));
 for(const bad of [
  {...response,staffKey:'bad'},{...response,staffCount:0},
  {...response,signed:data},
  {...response,signed:{...packageData,snapshot:{...data.snapshot,staffAccess:{...envelope,algorithm:'none'}}}},
 ])assert.throws(()=>validateVenueStaffExport(bad,'selected',setup,now),/суд|пакет|ключ/i);
});

test('offline USD ID export is an explicit opt-in on a capable server',()=>{
 const capable={...setup,venueUsdIdIndex:true};
 assert.deepEqual(venueExportOptions(setup,true),{includeCancelled:true});
 assert.deepEqual(venueExportOptions(capable,false),{includeCancelled:true});
 assert.deepEqual(venueExportOptions(capable,true),{includeCancelled:true,includeVenueUsdIds:true});
 const base={...data.snapshot,staffAccess:{format:1,algorithm:'AES-256-GCM',nonce:'A'.repeat(16),
   tag:'B'.repeat(22),ciphertext:'C'.repeat(130)}};
 const candidate={signed:{...data,snapshot:{...base,venueUsdIds:[]}},staffKey:'D'.repeat(43),staffCount:1};
 assert.throws(()=>validateVenueStaffExport(candidate,'selected',capable,now),/формата/);
 assert.throws(()=>validateVenueStaffExport({...candidate,signed:{...data,snapshot:base}},'selected',capable,now,true),/формата/);
 assert.deepEqual(JSON.parse(validateVenueStaffExport(candidate,'selected',capable,now,true).text).snapshot.venueUsdIds,[]);
});

test('online admin offers real laptop CA import and public phone downloads with trusted fingerprint',async()=>{
 const [page,api]=await Promise.all([
  readFile(new URL('../src/admin/VenueServerPage.tsx',import.meta.url),'utf8'),
  readFile(new URL('../src/api.ts',import.meta.url),'utf8'),
 ]);
 assert.match(page,/USD-Venue-CA\.crt/);
 assert.match(page,/venue\/certificate/);
 assert.match(page,/Скачать для iPhone/);
 assert.match(page,/Скачать для Android/);
 assert.match(page,/QRCodeSVG/);
 assert.match(page,/sha256/);
 assert.match(page,/не загружен|не загружен|не опубликован|не подготовлен/i);
 assert.match(api,/venueCertificateDownloadUrl/);
 assert.doesNotMatch(page,/BEGIN PRIVATE KEY/);
});
