import {eventPickupProofEnabled,eventPickupProofPattern,generatePickupProof,pickupProofDigest} from './market-event-pickup.policy';

const enabled={USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',
 USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'true',USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID:'fixture'};
test('pickup proof pilot requires explicit isolated environment and never runs on a LAN terminal',()=>{
 expect(eventPickupProofEnabled(enabled)).toBe(true);
 for(const key of Object.keys(enabled))expect(eventPickupProofEnabled({...enabled,[key]:undefined})).toBe(false);
 expect(eventPickupProofEnabled({...enabled,USD_VENUE_LAN_MODE:'true'})).toBe(false);
});
test('uses only opaque event proof, not a public USD ID, order PIN or URI',()=>{
 const first=generatePickupProof(),second=generatePickupProof();
 expect(first).toMatch(eventPickupProofPattern);expect(second).not.toBe(first);
 expect(pickupProofDigest(first)).toMatch(/^[a-f0-9]{64}$/);expect(pickupProofDigest(first)).not.toBe(first);
 for(const bad of ['0123456789','https://app.usd-russia.ru/usd-id/sample','USD-MARKET-SKU:T-SHIRT',''])expect(()=>pickupProofDigest(bad)).toThrow();
});
