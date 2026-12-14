import {generateKeyPairSync} from 'node:crypto';
import {acceptOfflineClaim,createOfflineClaim,createOfflineManifest,openOfflineManifest,sealOfflineJournal,checkOfflineClosure} from './market-offline-proof';
import {custodyCanAllocate,custodyReleasePlan} from './market-custody-policy';

describe('Market exclusive offline custody',()=>{
 it('permits only full untouched prepaid orders at the exact synthetic stage and warehouse',()=>{
  const scope={stageId:'stage',warehouseId:'point'};
  const row={state:'TEST_PAID',warehouseId:'point',method:'EVENT',eventId:'stage',hasActiveLease:false,
   onlineIssued:false,lines:[{quantity:1,issuedQuantity:0}]};
  expect(custodyCanAllocate(row,scope)).toBe(true);
  for(const changed of [{state:'HELD'},{method:'COURIER'},{eventId:'other'},{warehouseId:'point-2'},{hasActiveLease:true},{onlineIssued:true},
    {lines:[{quantity:2,issuedQuantity:1}]},{lines:[]}]){
   expect(custodyCanAllocate({...row,...changed},scope)).toBe(false);
  }
 });
 it('never releases unanswered orders before terminal finalization or auto-expiry',()=>{
  expect(()=>custodyReleasePlan(['a','b','c'],['a'],false)).toThrow('закрытия');
  expect(custodyReleasePlan(['a','b','c'],['a'],true)).toEqual({issued:['a'],release:['b','c']});
  expect(()=>custodyReleasePlan(['a','b','c'],['a','x'],true)).toThrow('заказы');
 });
 it('only accepts a terminal-signed final head after expiry and rejects a truncated filed journal',()=>{
  const centre=generateKeyPairSync('ed25519'),station=generateKeyPairSync('ed25519');
  const start=new Date('2026-12-13T10:00:00.000Z'),end=new Date('2026-12-13T12:00:00.000Z');
  const scope={leaseId:'lease',stageId:'stage',terminalId:'terminal',warehouseId:'point',startsAt:start.toISOString(),
   expiresAt:end.toISOString(),stationPem:station.publicKey.export({format:'pem',type:'spki'}).toString()};
  const claim=createOfflineClaim(scope.leaseId,'a'),order={id:'a',digest:claim.digest,lines:[{id:'one',label:'Тестовый мерч',quantity:1}]};
  const local=openOfflineManifest(createOfflineManifest(scope,[order],centre.privateKey),centre.publicKey,scope,start);
  const event=acceptOfflineClaim(local,[],claim.qr,station.privateKey,start);
  expect(()=>sealOfflineJournal(local,[event],station.privateKey,start)).toThrow('окончания');
  const closure=sealOfflineJournal(local,[event],station.privateKey,end);
  expect(checkOfflineClosure(local,[event],closure,end)).toEqual(['a']);
  expect(()=>checkOfflineClosure(local,[],closure,end)).toThrow('не совпадает');
  expect(()=>checkOfflineClosure(local,[event],closure,start)).toThrow('окончания');
 });
});
