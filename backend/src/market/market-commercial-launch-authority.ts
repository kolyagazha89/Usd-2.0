import {ServiceUnavailableException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';
import {marketPilotEnabled} from './market-reservation.service';
import {readMarketStorefront,requireMarketStorefrontOpen} from './market-storefront-policy';
import {commercialAdmissionAllowed,commercialConfigurationReport,readLiveMerchantConfig,readLiveDeliveryVatCode} from './market-commercial-config';
import type {CommercialLaunchAuthority} from './market-commercial-checkout.service';

// A protocol-version pin, separate from the signed exact SHA release gate. Change when
// payment/fiscal/delivery/marking acceptance semantics change, not on unrelated UI releases.
export const commercialAcceptanceContract='usd-commercial-v1';
type Env=Readonly<Record<string,string|undefined>>;
const paused=()=>new ServiceUnavailableException('Коммерческий магазин пока закрыт.');
/** The operator-provisioned acceptance values can be installed only after real merchant,
 * carrier/fiscal/marking/returns and deployment checks are approved. Static checks do not
 * attest an external merchant. All per-order quote, marking and receipt proof remains mandatory. */
export function hasCommercialOperatorAcceptance(env:Env){
 const config=readLiveMerchantConfig(env),report=commercialConfigurationReport(env);
 return !!config&&report.admissionFlags&&report.merchantConfigured&&report.paymentSnapshotKeyConfigured&&report.deliveryConfigured&&report.deliveryEnabled&&readLiveDeliveryVatCode(env)!==null&&
  env.USD_MARKET_ACCEPTED_CONTRACT===commercialAcceptanceContract&&env.USD_MARKET_ACCEPTED_MERCHANT_POLICY===config.policyVersion;
}
export class MarketCommercialLaunchAuthority implements CommercialLaunchAuthority {
 constructor(private readonly db:PrismaService,private readonly env:Env=process.env){}
 async assertAcceptedForNewSales(){
  if(!commercialAdmissionAllowed(this.env)||!hasCommercialOperatorAcceptance(this.env))throw paused();
  await this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
   if(!await marketPilotEnabled(tx))throw paused();
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{market:true}});
   // Read the approved raw CMS pause. Legacy preparation-only storefront API remains closed.
   const storefront=readMarketStorefront(settings?.market);requireMarketStorefrontOpen(storefront);
   if(storefront.paymentProvider!=='YOOKASSA')throw paused();
  });
 }
}
