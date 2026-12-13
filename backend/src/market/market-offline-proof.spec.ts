import {generateKeyPairSync} from 'node:crypto';
import {acceptOfflineClaim,createOfflineClaim,createOfflineManifest,openOfflineManifest,reviewOfflineJournal,planOfflineImport} from './market-offline-proof';

const centre=generateKeyPairSync('ed25519'),station=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const start=new Date('2026-12-13T10:00:00.000Z'),end=new Date('2026-12-13T19:00:00.000Z'),now=new Date('2026-12-13T12:00:00.000Z');
function fixture(){
 const leaseId='lease-1',first=createOfflineClaim(leaseId,'order-1'),second=createOfflineClaim(leaseId,'order-2');
 const stationPem=station.publicKey.export({type:'spki',format:'pem'}).toString();
 const scope={leaseId,stageId:'stage-1',terminalId:'terminal-1',warehouseId:'shop-stage-1',stationPem,startsAt:start.toISOString(),expiresAt:end.toISOString()};
 const orders=[
  {id:'order-1',digest:first.digest,lines:[{id:'line-1',label:'Футболка · M',quantity:1}]},
  {id:'order-2',digest:second.digest,lines:[{id:'line-2',label:'Кепка',quantity:2}]},
 ];
 return {scope,orders,first,second};
}
describe('Synthetic offline Market handover contract',()=>{
 it('serializes only a signed minimal stage/terminal order list and refuses a mismatched stage, wrong key and expired manifest',()=>{
  const {scope,orders,first}=fixture();
  const signed=createOfflineManifest(scope,orders,centre.privateKey);
  const local=openOfflineManifest(signed,centre.publicKey,{stageId:scope.stageId,terminalId:scope.terminalId},now);
  expect(local.manifest.orders[0].digest).toBe(first.digest);
  expect(JSON.stringify(signed)).not.toContain(first.qr);
  expect(()=>openOfflineManifest(signed,other.publicKey,{stageId:scope.stageId,terminalId:scope.terminalId},now)).toThrow('подпись');
  expect(()=>openOfflineManifest(signed,centre.publicKey,{stageId:'other-stage',terminalId:scope.terminalId},now)).toThrow('точке');
  expect(()=>openOfflineManifest(signed,centre.publicKey,{stageId:scope.stageId,terminalId:scope.terminalId},end)).toThrow('смена');
  expect(()=>createOfflineManifest(scope,[{...orders[0],name:'Accidental personal detail'},orders[1]],centre.privateKey)).toThrow('поля');
 });
 it('signs the exact claimed handover and refuses a duplicate, wrong terminal key, or modified journal receipt',()=>{
  const {scope,orders,first,second}=fixture();
  const signed=createOfflineManifest(scope,orders,centre.privateKey);
  const local=openOfflineManifest(signed,centre.publicKey,{stageId:scope.stageId,terminalId:scope.terminalId},now);
  const entry=acceptOfflineClaim(local,[],first.qr,station.privateKey,now);
  expect(entry.receipt.orderId).toBe('order-1');
  expect(entry.receipt.sequence).toBe(1);
  expect(JSON.stringify(entry)).not.toContain(first.qr);
  expect(()=>acceptOfflineClaim(local,[entry],first.qr,station.privateKey,now)).toThrow('выдан');
  expect(()=>acceptOfflineClaim(local,[entry],second.qr,other.privateKey,now)).toThrow('ключ');
  const next=acceptOfflineClaim(local,[entry],second.qr,station.privateKey,now);
  expect(next.receipt.sequence).toBe(2);
  expect(reviewOfflineJournal(local,[entry,next])).toEqual(['order-1','order-2']);
  expect(reviewOfflineJournal(local,[entry,next])).toEqual(['order-1','order-2']);
  expect(()=>reviewOfflineJournal(local,[next,entry])).toThrow('порядок');
  expect(()=>reviewOfflineJournal(local,[{...entry,receipt:{...entry.receipt,orderId:'order-2'}}])).toThrow('подпись');
 });
 it('plans idempotent imports and rejects a separately signed fork of the already received prefix',()=>{
  const {scope,orders,first,second}=fixture();
  const local=openOfflineManifest(createOfflineManifest(scope,orders,centre.privateKey),centre.publicKey,scope,now);
  const a=acceptOfflineClaim(local,[],first.qr,station.privateKey,now);
  const b=acceptOfflineClaim(local,[a],second.qr,station.privateKey,now);
  const blank={leaseId:scope.leaseId,count:0,lastDigest:''};
  const started=planOfflineImport(local,blank,[a]);
  expect(started.add).toEqual(['order-1']);
  expect(planOfflineImport(local,started.next,[a]).add).toEqual([]);
  const continued=planOfflineImport(local,started.next,[a,b]);
  expect(continued.add).toEqual(['order-2']);
  expect(continued.next.count).toBe(2);
  expect(()=>planOfflineImport(local,continued.next,[a])).toThrow('не совпадает');
  const fork=acceptOfflineClaim(local,[],second.qr,station.privateKey,now);
  expect(()=>planOfflineImport(local,started.next,[fork])).toThrow('не совпадает');
 });

});
