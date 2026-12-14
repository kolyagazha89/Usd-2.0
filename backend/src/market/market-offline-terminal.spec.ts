import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createOfflineClaim,createOfflineManifest,checkOfflineClosure,openOfflineManifest} from './market-offline-proof';
import {createMarketTerminal,MarketOfflineTerminal} from './market-offline-terminal';

const now=new Date('2026-12-13T10:00:00.000Z'),end=new Date('2026-12-13T10:30:00.000Z');
const centre=generateKeyPairSync('ed25519'),wrong=generateKeyPairSync('ed25519');
const stageId='stage-one',terminalId='shift-one',leaseId='lease-one';

describe('Persistent isolated Market terminal',()=>{
 let temp:string;
 beforeEach(()=>{temp=mkdtempSync(join(tmpdir(),'usd-market-terminal-'));});
 afterEach(()=>{rmSync(temp,{recursive:true,force:true});});
 function setup(){
  const folder=join(temp,'desk');
  const publicPem=centre.publicKey.export({format:'pem',type:'spki'}).toString();
  const stationPem=createMarketTerminal(folder,{stageId,terminalId,centrePem:publicPem});
  const first=createOfflineClaim(leaseId,'order-one'),second=createOfflineClaim(leaseId,'order-two');
  const scope={leaseId,stageId,terminalId,warehouseId:'point-one',stationPem,startsAt:now.toISOString(),expiresAt:end.toISOString()};
  const orders=[{id:'order-one',digest:first.digest,lines:[{id:'line-one',label:'Футболка',quantity:1}]},
   {id:'order-two',digest:second.digest,lines:[{id:'line-two',label:'Кепка',quantity:2}]}];
  const signed=createOfflineManifest(scope,orders,centre.privateKey);
  return {folder,first,second,signed,scope,orders};
 }
 it('remembers a processed QR across service restart, saves a sealed journal, and never saves the presented QR',()=>{
  const domain=setup(),local=new MarketOfflineTerminal(domain.folder);
  local.load(domain.signed,now);
  expect(local.claim(domain.first.qr,now).orderId).toBe('order-one');
  const restarted=new MarketOfflineTerminal(domain.folder);
  expect(()=>restarted.claim(domain.first.qr,now)).toThrow('выдан');
  expect(restarted.claim(domain.second.qr,now).sequence).toBe(2);
  expect(()=>restarted.seal(now)).toThrow('окончания');
  const close=restarted.seal(end);
  expect(restarted.seal(end)).toEqual(close);
  expect(close.journal.length).toBe(2);
  expect(readFileSync(join(domain.folder,'state.json'),'utf8')).not.toContain(domain.first.qr);
  const localManifest=openOfflineManifest(domain.signed,centre.publicKey,domain.scope,now);
  expect(checkOfflineClosure(localManifest,close.journal,close.seal,end)).toEqual(['order-one','order-two']);
  expect(()=>new MarketOfflineTerminal(domain.folder).claim(domain.first.qr,now)).toThrow('закрыт');
 });
 it('pins the trusted centre and terminal, will not replace an active batch, and fails closed if the writer lock was interrupted',()=>{
  const {folder,signed,scope,orders,first}=setup(),local=new MarketOfflineTerminal(folder);
  expect(()=>local.load(createOfflineManifest(scope,orders,wrong.privateKey),now)).toThrow('подпись');
  local.load(signed,now);
  expect(()=>local.load(signed,now)).toThrow('уже установлен');
  const lock=join(folder,'state.lock');
  writeFileSync(lock,'interrupted process',{flag:'wx'});
  expect(()=>new MarketOfflineTerminal(folder).claim(first.qr,now)).toThrow('занят');
  expect(readFileSync(lock,'utf8')).toBe('interrupted process');
 });
});
