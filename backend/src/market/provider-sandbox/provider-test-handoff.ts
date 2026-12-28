import {providerTestEnabled} from './provider-test.policy';
import type {Prisma} from '../../generated/prisma/client';

// A read projection only: no additional credentials, recovery request or provider transaction.
export const handoffEvidence = {userId:true,providerTestAttempt:{select:{
 refund:{select:{id:true}},id:true,ownerId:true,checkoutId:true,quoteVersion:true,state:true,fiscalState:true,providerId:true,
 fulfillment:{select:{event:{select:{checkoutId:true,outcome:true,currency:true,totalMinor:true,requestKey:true}}}},
}}} as const satisfies Prisma.MarketOrderSelect;
export const handoffPlan = {id:true,version:true,totalMinor:true,currency:true} as const;
type ScopedOrder=Prisma.MarketOrderGetPayload<{select:typeof handoffEvidence & {checkout:{select:typeof handoffPlan}}}>;

/** Call writes after acquiring MarketOrder FOR UPDATE, shared with the provider reconciler. */
export function providerHandoffAllowed(order:ScopedOrder) {
 const a=order.providerTestAttempt;
 if(!a)return true; // pre-existing simulation uses its independent checks
 const p=order.checkout,e=a.fulfillment?.event;
 return providerTestEnabled() && process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED==='true' &&
  !a.refund && !!a.providerId && a.state==='SUCCEEDED' && a.fiscalState==='REGISTERED' && a.ownerId===order.userId &&
  !!p && p.id===a.checkoutId && p.version===a.quoteVersion && !!e && e.requestKey===a.id &&
  e.checkoutId===p.id && e.outcome==='APPROVED' && e.currency==='RUB' && e.currency===p.currency && e.totalMinor===p.totalMinor;
}
