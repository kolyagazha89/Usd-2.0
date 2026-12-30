import test from 'node:test';
import assert from 'node:assert/strict';
import {withVenueStageSessionLock,assertVenueV1ReplayAllowed,assertTrustedVenueStage} from './venue-fee-stage-guard.mjs';

test('session lock is obtained before SERIALIZABLE BEGIN and released once after failure',async()=>{
 const order=[];
 let count=0;
 const client={async query(sql,params){order.push([sql,params]);if(sql.includes('pg_try_advisory_lock_shared'))return {rows:[{locked:true}]};if(sql.includes('pg_try_advisory_lock'))return {rows:[{locked:++count>1}]};if(sql.includes('pg_advisory_unlock'))return {rows:[{unlocked:true}]};return {rows:[]};},async end(){throw Error('must not close healthy client');}};
 await assert.rejects(withVenueStageSessionLock(client,'trusted',async()=>{await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');throw Error('fixture begin failure');},{}),/fixture begin failure/);
 assert.ok(order[0][0].includes("pg_try_advisory_lock_shared(hashtext('usd-entry-fee-identity-v1'),1)"));
 assert.equal(order[1][1][0],'trusted');
 assert.ok(order[1][0].includes('pg_try_advisory_lock'));assert.ok(order[2][0].includes('pg_try_advisory_lock'));
 assert.equal(order[3][0],'BEGIN ISOLATION LEVEL SERIALIZABLE');
 assert.ok(order[4][0].includes('pg_advisory_unlock(hashtext($1))'));
 assert.ok(order[5][0].includes("pg_advisory_unlock_shared(hashtext('usd-entry-fee-identity-v1'),1)"));assert.equal(order.length,6);
});
test('failed unlock closes dedicated client; mismatch and LAN refuse before query',async()=>{
 let closed=0,queries=0;
 const client={async query(sql){queries++;return {rows:[sql.includes('pg_try_advisory_lock')?{locked:true}:{unlocked:false}]};},async end(){closed++;}};
 await assert.rejects(withVenueStageSessionLock(client,'trusted',async()=>true,{}),/not released/);
 assert.equal(closed,1);assert.equal(queries,4);
 assert.throws(()=>assertTrustedVenueStage('trusted','other',{}),{code:'STAGE_UNAVAILABLE'});
 await assert.rejects(withVenueStageSessionLock(client,'trusted',async()=>true,{USD_VENUE_LAN_MODE:'true'}),/forbidden/);
 assert.equal(queries,4);
});
test('ambiguous lock acquisition closes the connection and cannot leak shared identity/stage locks',async()=>{
 const order=[];
 const client={async query(sql){order.push(sql);if(sql.includes('pg_try_advisory_lock_shared'))return {rows:[{locked:true}]};throw Error('lost connection after lock request');},async end(){order.push('closed');}};
 await assert.rejects(withVenueStageSessionLock(client,'trusted',async()=>true,{}),/lost connection/);
 assert.equal(order.length,3);assert.equal(order.at(-1),'closed');
});
test('all frozen cycles block central v1 replay, even after feature disabled; old no-fee stage preserved',async()=>{
 const calls=[];let blocked=true;
 const client={async query(sql,args){calls.push([sql,args]);return {rows:[{blocked}]};}};
 await assert.rejects(assertVenueV1ReplayAllowed(client,'stage-a',{}),{code:'VENUE_V1_FEE_STAGE'});
 blocked=false;await assertVenueV1ReplayAllowed(client,'stage-b',{USD_ENTRY_FEES_ENABLED:'1'});
 assert.deepEqual(calls.map(x=>x[1]),[['stage-a'],['stage-b']]);
 assert.equal(calls.some(x=>x[0].includes('EntryFeeReceipt')),false);
 await assert.rejects(assertVenueV1ReplayAllowed(client,'stage-a',{USD_VENUE_LAN_MODE:'true'}),/forbidden/);
 assert.equal(calls.length,2);
});

test('owner-changing verified Car journal requires exclusive mutex; ordinary edits remain shared',async()=>{
 const {venueIdentityModeForSignedJournal,assertVenueV1CarOwnerChangeAllowed}=await import('./venue-fee-stage-guard.mjs');
 const event=(old,newOwner)=>({payload:{table:'Car',operation:'UPDATE',before:{participantId:old},after:{participantId:newOwner}}});
 assert.equal(venueIdentityModeForSignedJournal({events:[event('a','a')]}),'shared');
 assert.equal(venueIdentityModeForSignedJournal({events:[event('a','b')]}),'exclusive');
 let queries=0;let blocked=true;
 const seen=[];
 const client={async query(sql,params){queries++;seen.push(params);return {rows:[{blocked}]};}};
 await assertVenueV1CarOwnerChangeAllowed(client,'shared','car','a','a',{});
 await assert.rejects(assertVenueV1CarOwnerChangeAllowed(client,'shared','car','a','b',{}),{code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
 await assert.rejects(assertVenueV1CarOwnerChangeAllowed(client,'exclusive','car','a','b',{USD_ENTRY_FEES_ENABLED:'1'}),{code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
 assert.equal(queries,0);
 await assert.rejects(assertVenueV1CarOwnerChangeAllowed(client,'exclusive','car','a','b',{}),{code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
 blocked=false;await assertVenueV1CarOwnerChangeAllowed(client,'exclusive','car','a','b',{});
 assert.deepEqual(seen,[['car','a','b'],['car','a','b']]);
});
